function isLocalHostname(hostname: string): boolean {
    return hostname === 'localhost' || hostname === '127.0.0.1';
}

export function resolveApiUrl(): string {
    const configured = String(import.meta.env.PUBLIC_API_URL ?? '').trim();
    const hasWindow = typeof window !== 'undefined';
    const currentHost = hasWindow ? window.location.hostname : '';
    const runningLocally = hasWindow && isLocalHostname(currentHost);

    if (configured) {
        try {
            const parsed = new URL(configured);
            const configuredLocal = isLocalHostname(parsed.hostname);
            // Guard against shipping PUBLIC_API_URL=localhost in production.
            if (!(configuredLocal && !runningLocally)) return configured;
        } catch {
            console.warn(`Invalid PUBLIC_API_URL: ${configured}`); // eslint-disable-line no-console
            // Invalid configured URL; fall through to safe defaults.
        }
    }

    if (hasWindow && !runningLocally) return window.location.origin;
    return 'http://localhost:3000';
}

export function resolveSocketUrl(): string {
    return resolveApiUrl();
}
