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
    if (!apiUrl) return [];
    try {
        const url = new URL(apiUrl);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return [];
        const wsScheme = url.protocol === 'https:' ? 'wss:' : 'ws:';
        return [url.origin, `${wsScheme}//${url.host}`];
    } catch {
        return [];
    }
}

export function buildContentSecurityPolicy(nonce: string, connectSources: string[]): string {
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
    ].join('; ');
}

export function securityHeaders(nonce: string, apiUrl: string | undefined): Record<string, string> {
    return {
        'Content-Security-Policy': buildContentSecurityPolicy(nonce, apiConnectSources(apiUrl)),
        'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
        'Cross-Origin-Opener-Policy': 'same-origin',
    };
}
