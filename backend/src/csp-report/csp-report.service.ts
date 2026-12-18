import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { clientIpOptionsFromEnv, resolveClientIp } from 'src/common/client-ip';
import { CSP_REPORT_DIGEST_INTERVAL_MS, CSP_REPORT_LIMITS } from 'src/constants/cspReport';
import { ALLOWED_ORIGINS } from 'src/constants/origins';
import { CspViolation, parseCspReports, violationKey } from './csp-report.parse';
import { CSP_DIGEST_SENDER, DigestSender } from './digest-sender';

interface Aggregate {
    violation: CspViolation;
    count: number;
}

type Headers = Record<string, string | string[] | undefined>;

export const CSP_TRUSTED_ORIGINS = Symbol('CSP_TRUSTED_ORIGINS');

/**
 * Collects CSP violation reports in memory and sends one digest per window.
 * Client IPs are used only as rate-limit keys for the current window and are
 * never logged or mailed.
 */
@Injectable()
export class CspReportService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger('CspReports');
    private readonly ipOptions = clientIpOptionsFromEnv();
    private readonly perIp = new Map<string, number>();
    private readonly aggregates = new Map<string, Aggregate>();
    private accepted = 0;
    private dropped = 0;
    private windowStart = Date.now();
    private timer: NodeJS.Timeout | undefined;

    constructor(
        @Optional() @Inject(CSP_DIGEST_SENDER) private readonly sender: DigestSender | null = null,
        @Optional() @Inject(CSP_TRUSTED_ORIGINS) private readonly trustedOrigins: string[] | '*' = ALLOWED_ORIGINS,
    ) {}

    onModuleInit(): void {
        this.timer = setInterval(() => void this.flush(), CSP_REPORT_DIGEST_INTERVAL_MS);
        this.timer.unref();
    }

    onModuleDestroy(): void {
        if (this.timer) clearInterval(this.timer);
    }

    receive(headers: Headers, address: string | undefined, body: unknown): void {
        const ip = resolveClientIp(headers, address, this.ipOptions);
        const used = this.perIp.get(ip);
        if (used === undefined && this.perIp.size >= CSP_REPORT_LIMITS.maxTrackedIps) {
            this.dropped += 1;
            return;
        }
        const violations = parseCspReports(body, headers['user-agent'], this.trustedOrigins);
        if (violations.length === 0) return;
        let budget = CSP_REPORT_LIMITS.perIpPerWindow - (used ?? 0);
        for (const violation of violations) {
            if (budget <= 0 || this.accepted >= CSP_REPORT_LIMITS.globalPerWindow) {
                this.dropped += 1;
                continue;
            }
            budget -= 1;
            this.record(violation);
        }
        this.perIp.set(ip, CSP_REPORT_LIMITS.perIpPerWindow - Math.max(budget, 0));
    }

    private record(violation: CspViolation): void {
        const key = violationKey(violation);
        const existing = this.aggregates.get(key);
        if (existing) {
            existing.count += 1;
        } else if (this.aggregates.size < CSP_REPORT_LIMITS.maxDistinct) {
            this.aggregates.set(key, { violation, count: 1 });
        } else {
            this.dropped += 1;
            return;
        }
        this.accepted += 1;
    }

    /** Builds the digest for the current window and resets it; returns null when nothing was reported. */
    takeDigest(now = Date.now()): { subject: string; text: string } | null {
        const entries = [...this.aggregates.values()].sort((a, b) => b.count - a.count);
        const { accepted, dropped, windowStart } = this;
        this.aggregates.clear();
        this.perIp.clear();
        this.accepted = 0;
        this.dropped = 0;
        this.windowStart = now;
        if (entries.length === 0 && dropped === 0) return null;

        const lines = [
            `CSP violation reports for safeshare, ${new Date(windowStart).toISOString()} to ${new Date(now).toISOString()}.`,
            `Accepted: ${accepted} (${entries.length} distinct). Dropped by rate limits or caps: ${dropped}.`,
            'Query strings and room ids are removed; foreign blocked URLs keep only their origin.',
            '',
        ];
        for (const { violation: v, count } of entries) {
            lines.push(`${count} x ${v.directive} blocked ${v.blocked}`);
            lines.push(`    page: ${v.document}`);
            if (v.source) lines.push(`    source: ${v.source}`);
            lines.push(`    browser: ${v.browser}, disposition: ${v.disposition}`);
        }
        return { subject: `[safeshare] ${accepted} CSP violation report(s)`, text: lines.join('\n') };
    }

    async flush(now = Date.now()): Promise<void> {
        const digest = this.takeDigest(now);
        if (!digest) return;
        if (this.sender) {
            try {
                await this.sender.send(digest.subject, digest.text);
                this.logger.log(digest.subject);
                return;
            } catch (err) {
                const code = (err as { code?: unknown })?.code;
                this.logger.warn(`Failed to email CSP digest (${typeof code === 'string' ? code : 'error'}); logging it instead`);
            }
        }
        this.logger.warn(`${digest.subject}\n${digest.text}`);
    }
}
