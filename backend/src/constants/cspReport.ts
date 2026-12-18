// CSP violation reports are sent by browsers to POST /csp-report and mailed as
// an hourly digest. The endpoint is public, so everything is capped to keep it
// from becoming a memory or email-flooding vector.

export const CSP_REPORT_PATH = 'csp-report';
export const CSP_REPORT_CONTENT_TYPES = ['application/json', 'application/csp-report', 'application/reports+json'];

export const CSP_REPORT_LIMITS = {
    /** Max request body accepted by the JSON parser. */
    maxBodyBytes: 32 * 1024,
    /** Reports in one Reporting API batch beyond this are ignored. */
    maxReportsPerRequest: 20,
    /** Reports accepted per client IP per digest window. */
    perIpPerWindow: 30,
    /** Reports accepted from everyone per digest window. */
    globalPerWindow: 1000,
    /** Distinct violations kept per window; further distinct ones only bump the dropped counter. */
    maxDistinct: 100,
    /** Client IPs tracked per window (bounds the rate-limit map). */
    maxTrackedIps: 10_000,
    maxFieldLength: 200,
} as const;

/** Digest window: at most one email per hour. */
export const CSP_REPORT_DIGEST_INTERVAL_MS = 60 * 60 * 1000;

export const CSP_REPORT_DEFAULT_RECIPIENT = 'security@safeshare.live';
