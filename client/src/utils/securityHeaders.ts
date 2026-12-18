// Security headers for every server-rendered response.
//
// Scripts are restricted with a per-request nonce + 'strict-dynamic': Qwik
// stamps the nonce on its own inline loader/state scripts, and chunks that the
// loader imports inherit that trust. An injected inline script (the XSS case)
// has no nonce and is refused. 'self', https: and 'unsafe-inline' are ignored
// by browsers that understand nonces and only serve as fallbacks for very old
// ones.

const NONCE_BYTES = 16;

export function createNonce(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary);
}

// The socket.io client talks to PUBLIC_API_URL over HTTPS (polling) and WSS.
export function apiConnectSources(apiUrl: string | undefined): string[] {
    const origin = apiOrigin(apiUrl);
    if (!origin) return [];
    const url = new URL(origin);
    const wsScheme = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return [origin, `${wsScheme}//${url.host}`];
}

function apiOrigin(apiUrl: string | undefined): string | undefined {
    if (!apiUrl) return undefined;
    try {
        const url = new URL(apiUrl);
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
    } catch {
        return undefined;
    }
}

// Violations are POSTed to the backend, which strips query strings and room ids and mails an hourly digest.
export const CSP_REPORT_GROUP = 'csp-endpoint';

export function cspReportUrl(apiUrl: string | undefined): string | undefined {
    const origin = apiOrigin(apiUrl);
    return origin ? `${origin}/csp-report` : undefined;
}

export function buildContentSecurityPolicy(nonce: string, connectSources: string[], reportUrl?: string): string {
    return [
        `default-src 'self'`,
        `script-src 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval' 'self' https: 'unsafe-inline'`,
        // Qwik injects scoped component styles as inline <style> tags.
        `style-src 'self' 'unsafe-inline'`,
        `img-src 'self' data: blob:`,
        `font-src 'self'`,
        `connect-src ${["'self'", ...connectSources].join(' ')}`,
        `worker-src 'self'`,
        `manifest-src 'self'`,
        `object-src 'none'`,
        `base-uri 'none'`,
        `form-action 'self'`,
        `frame-ancestors 'none'`,
        // report-to (Reporting API) wins where supported; report-uri covers Firefox and Safari.
        ...(reportUrl ? [`report-uri ${reportUrl}`, `report-to ${CSP_REPORT_GROUP}`] : []),
    ].join('; ');
}

export function securityHeaders(nonce: string, apiUrl: string | undefined): Record<string, string> {
    const reportUrl = cspReportUrl(apiUrl);
    return {
        'Content-Security-Policy': buildContentSecurityPolicy(nonce, apiConnectSources(apiUrl), reportUrl),
        ...(reportUrl ? { 'Reporting-Endpoints': `${CSP_REPORT_GROUP}="${reportUrl}"` } : {}),
        'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
        'Cross-Origin-Opener-Policy': 'same-origin',
    };
}
