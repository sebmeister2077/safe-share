import { CSP_REPORT_LIMITS } from 'src/constants/cspReport';

export interface CspViolation {
    directive: string;
    blocked: string;
    document: string;
    source: string;
    disposition: string;
    browser: string;
}

type Json = Record<string, unknown>;

const KEYWORD = /^[a-z][a-z0-9-]*$/;

function isObject(value: unknown): value is Json {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function clip(value: string): string {
    return value.length > CSP_REPORT_LIMITS.maxFieldLength ? `${value.slice(0, CSP_REPORT_LIMITS.maxFieldLength)}...` : value;
}

function position(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 10_000_000 ? value : undefined;
}

// Room ids are join credentials, so they never reach the digest or logs.
function redactPath(pathname: string): string {
    return pathname.replace(/^\/(share|receive)\/[^/]+/, '/$1/:roomId');
}

/**
 * Reduces a report URL to origin + path; query strings (join codes) are always dropped.
 * Cross-origin blocked URLs keep only their origin: an injected script could
 * smuggle secrets into the path of the request the CSP blocked.
 */
export function sanitizeReportUrl(raw: unknown, trustedOrigins: string[] | '*', keepForeignPath = true): string | undefined {
    const value = str(raw);
    if (!value) return undefined;
    if (KEYWORD.test(value) && value.length <= 40) return value;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return 'other';
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return url.protocol.replace(/:$/, '');
    const trusted = trustedOrigins === '*' || trustedOrigins.includes(url.origin);
    if (!trusted && !keepForeignPath) return clip(url.origin);
    return clip(url.origin + redactPath(url.pathname));
}

function directiveOf(raw: unknown): string {
    // Legacy reports put the whole directive ("script-src 'self' ...") in violated-directive.
    const first = str(raw)?.trim().split(/\s+/)[0] ?? '';
    return KEYWORD.test(first) && first.length <= 40 ? first : 'unknown';
}

export function browserFamily(userAgent: unknown): string {
    const ua = str(userAgent) ?? '';
    if (/Edg\//.test(ua)) return 'Edge';
    if (/Firefox\//.test(ua)) return 'Firefox';
    if (/Chrome\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua)) return 'Safari';
    return 'Other';
}

interface RawFields {
    documentUrl: unknown;
    blockedUrl: unknown;
    directive: unknown;
    sourceFile: unknown;
    line: unknown;
    column: unknown;
    disposition: unknown;
}

function toViolation(fields: RawFields, userAgent: unknown, trustedOrigins: string[] | '*'): CspViolation | null {
    const document = sanitizeReportUrl(fields.documentUrl, trustedOrigins);
    // Reports must come from a page of ours; anything else is noise or spam.
    if (!document || (trustedOrigins !== '*' && !trustedOrigins.some((o) => document.startsWith(`${o}/`)))) return null;
    const sourceFile = sanitizeReportUrl(fields.sourceFile, trustedOrigins, false);
    const line = position(fields.line);
    const column = position(fields.column);
    const source = sourceFile ? [sourceFile, line, column].filter((p) => p !== undefined).join(':') : '';
    return {
        directive: directiveOf(fields.directive),
        blocked: sanitizeReportUrl(fields.blockedUrl, trustedOrigins, false) ?? 'unknown',
        document,
        source,
        disposition: fields.disposition === 'report' ? 'report' : 'enforce',
        browser: browserFamily(userAgent),
    };
}

/**
 * Accepts both report formats: the legacy `report-uri` body
 * (`application/csp-report`, `{ "csp-report": {...} }`) and Reporting API
 * batches (`application/reports+json`, `[{ type: "csp-violation", body }]`).
 * Unknown fields (including script samples) are never kept.
 */
export function parseCspReports(body: unknown, userAgent: unknown, trustedOrigins: string[] | '*'): CspViolation[] {
    const out: CspViolation[] = [];
    if (isObject(body) && isObject(body['csp-report'])) {
        const r = body['csp-report'];
        const v = toViolation(
            {
                documentUrl: r['document-uri'],
                blockedUrl: r['blocked-uri'],
                directive: r['effective-directive'] ?? r['violated-directive'],
                sourceFile: r['source-file'],
                line: r['line-number'],
                column: r['column-number'],
                disposition: r['disposition'],
            },
            userAgent,
            trustedOrigins,
        );
        if (v) out.push(v);
        return out;
    }
    if (!Array.isArray(body)) return out;
    for (const report of body.slice(0, CSP_REPORT_LIMITS.maxReportsPerRequest)) {
        if (!isObject(report) || report.type !== 'csp-violation' || !isObject(report.body)) continue;
        const b = report.body;
        const v = toViolation(
            {
                documentUrl: b.documentURL ?? report.url,
                blockedUrl: b.blockedURL,
                directive: b.effectiveDirective,
                sourceFile: b.sourceFile,
                line: b.lineNumber,
                column: b.columnNumber,
                disposition: b.disposition,
            },
            report.user_agent ?? userAgent,
            trustedOrigins,
        );
        if (v) out.push(v);
    }
    return out;
}

export function violationKey(v: CspViolation): string {
    return [v.directive, v.blocked, v.document, v.source, v.disposition, v.browser].join('|');
}
