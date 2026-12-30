import { MINUTE_MS, MINUTES_IN_HOUR, SECOND_MS } from './time';

// Everything analytics may ever report. Totals are built only from these fixed
// names and labels, so no client-supplied value can reach PostHog. Adding
// an entry means updating the client's /privacy page too.
export const ANALYTICS_EVENTS = [
    'connections',
    'rooms_created',
    'receivers_joined',
    'joins_rejected',
    'sends_started',
    'sends_completed',
    'sends_cancelled',
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

/**
 * Accepted client values and the label each is reported as; anything else becomes "unknown".
 * Encryption mirrors `EncryptionDuration` in client/src/enums/encryptionDuration.ts.
 */
export const ANALYTICS_LABELS = {
    encryption: new Map<unknown, string>([
        [1, 'fast'],
        [2, 'medium'],
        [3, 'high'],
        [4, 'ultra_high'],
    ]),
    content: new Map<unknown, string>([
        ['text', 'text'],
        ['file', 'file'],
    ]),
    route: new Map<unknown, string>([
        ['p2p', 'p2p'],
        ['relay', 'relay'],
    ]),
} as const;
export type AnalyticsLabel = keyof typeof ANALYTICS_LABELS;
export const UNKNOWN_LABEL = 'unknown';

/** The PostHog project is shared with other apps; both of these tell the events apart. */
export const ANALYTICS_APP = 'safeshare';
export const ANALYTICS_EVENT_PREFIX = 'safeshare_';
/** One constant id for the whole service: PostHog requires one, and there is no per-user id to give it. */
export const ANALYTICS_DISTINCT_ID = 'safeshare-hourly-totals';

export const ANALYTICS_FLUSH_INTERVAL_MS = MINUTES_IN_HOUR * MINUTE_MS;
/** Below Fly's default 5 s kill timeout, so the final flush on shutdown can finish. */
export const ANALYTICS_REQUEST_TIMEOUT_MS = 4 * SECOND_MS;
/** Unsent totals kept for retry while PostHog is unreachable (a day or more's worth); the oldest go first. */
export const ANALYTICS_MAX_QUEUED = 500;

export const POSTHOG_DEFAULT_HOST = 'https://eu.i.posthog.com';
export const POSTHOG_CAPTURE_PATH = '/i/v1/analytics/events';
