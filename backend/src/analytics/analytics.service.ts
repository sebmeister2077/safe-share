import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
    ANALYTICS_APP,
    ANALYTICS_DISTINCT_ID,
    ANALYTICS_EVENT_PREFIX,
    ANALYTICS_FLUSH_INTERVAL_MS,
    ANALYTICS_LABELS,
    ANALYTICS_MAX_QUEUED,
    ANALYTICS_REQUEST_TIMEOUT_MS,
    AnalyticsEvent,
    AnalyticsLabel,
    UNKNOWN_LABEL,
} from 'src/constants/analytics';
import { ANALYTICS_CONFIG, AnalyticsConfig } from './analytics.config';

type Labels = Partial<Record<AnalyticsLabel, string>>;

interface Total {
    event: AnalyticsEvent;
    labels: Labels;
    count: number;
}

interface PostHogEvent {
    event: string;
    uuid: string;
    distinct_id: string;
    timestamp: string;
    options: { process_person_profile: false };
    properties: Record<string, string | number | boolean>;
}

/**
 * Counts what the relay sees and sends hourly totals to PostHog. Values reported
 * by a client only select one of the fixed labels in ANALYTICS_LABELS, and there
 * is no way to pass a socket, room or IP, so nothing about a person or the
 * content of a transfer can end up in analytics.
 */
@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger('Analytics');
    private readonly totals = new Map<string, Total>();
    private queue: PostHogEvent[] = [];
    private windowStart = Date.now();
    private timer: NodeJS.Timeout | undefined;

    constructor(@Optional() @Inject(ANALYTICS_CONFIG) private readonly config: AnalyticsConfig | null = null) {}

    onModuleInit(): void {
        if (!this.config) return;
        this.timer = setInterval(() => void this.flush(), ANALYTICS_FLUSH_INTERVAL_MS);
        this.timer.unref();
    }

    async onModuleDestroy(): Promise<void> {
        if (this.timer) clearInterval(this.timer);
        await this.flush();
    }

    count(event: Exclude<AnalyticsEvent, 'sends_started' | 'sends_completed'>): void {
        this.add(event, {});
    }

    countSendStarted(untrusted: { encryption: unknown; content: unknown }): void {
        this.add('sends_started', {
            encryption: this.label('encryption', untrusted.encryption),
            content: this.label('content', untrusted.content),
        });
    }

    countSendCompleted(untrusted: { content: unknown; route: unknown }): void {
        this.add('sends_completed', {
            content: this.label('content', untrusted.content),
            route: this.label('route', untrusted.route),
        });
    }

    private label(name: AnalyticsLabel, value: unknown): string {
        return ANALYTICS_LABELS[name].get(value) ?? UNKNOWN_LABEL;
    }

    private add(event: AnalyticsEvent, labels: Labels): void {
        if (!this.config) return;
        const key = [event, ...Object.values(labels)].join('|');
        const total = this.totals.get(key);
        if (total) total.count += 1;
        else this.totals.set(key, { event, labels, count: 1 });
    }

    async flush(now = Date.now()): Promise<void> {
        if (!this.config) return;
        const batch = [...this.queue, ...this.takeTotals(now)];
        this.queue = [];
        if (batch.length === 0) return;
        const unsent = await this.send(this.config, batch);
        // Retried events keep their uuid, so PostHog can drop a copy it did store before a timeout.
        this.queue = [...unsent, ...this.queue].slice(-ANALYTICS_MAX_QUEUED);
    }

    private takeTotals(now: number): PostHogEvent[] {
        const timestamp = new Date(this.windowStart).toISOString();
        const events = [...this.totals.values()].map(
            ({ event, labels, count }): PostHogEvent => ({
                event: `${ANALYTICS_EVENT_PREFIX}${event}`,
                uuid: randomUUID(),
                distinct_id: ANALYTICS_DISTINCT_ID,
                timestamp,
                options: { process_person_profile: false },
                properties: {
                    app: ANALYTICS_APP,
                    count,
                    ...labels,
                    // Otherwise PostHog geolocates the address of this server.
                    $geoip_disable: true,
                },
            }),
        );
        this.totals.clear();
        this.windowStart = now;
        return events;
    }

    /** Returns the events worth retrying. Never throws: analytics must not affect the relay. */
    private async send(config: AnalyticsConfig, batch: PostHogEvent[]): Promise<PostHogEvent[]> {
        const sentAt = new Date().toISOString();
        try {
            const res = await fetch(config.captureUrl, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${config.token}`,
                    'Content-Type': 'application/json',
                    'User-Agent': 'safeshare-backend',
                    'PostHog-Sdk-Info': 'safeshare-backend/1',
                    'PostHog-Request-Id': randomUUID(),
                    'PostHog-Attempt': '1',
                    'PostHog-Request-Timestamp': sentAt,
                },
                body: JSON.stringify({ created_at: sentAt, batch }),
                signal: AbortSignal.timeout(ANALYTICS_REQUEST_TIMEOUT_MS),
            });
            if (!res.ok) {
                const retry = res.status >= 500 || [404, 408, 429].includes(res.status);
                this.logger.warn(`PostHog answered ${res.status}; ${retry ? 'will retry' : 'discarding'} ${batch.length} total(s)`);
                return retry ? batch : [];
            }
            const body = (await res.json().catch(() => null)) as { results?: Record<string, { result?: string }> } | null;
            const resultOf = (e: PostHogEvent) => body?.results?.[e.uuid]?.result;
            const dropped = batch.filter((e) => resultOf(e) === 'drop').length;
            if (dropped > 0) this.logger.warn(`PostHog dropped ${dropped} of ${batch.length} total(s)`);
            return batch.filter((e) => resultOf(e) === 'retry');
        } catch {
            this.logger.warn(`Could not reach PostHog; will retry ${batch.length} total(s)`);
            return batch;
        }
    }
}
