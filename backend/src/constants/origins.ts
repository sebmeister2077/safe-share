// Browser origins allowed to talk to the API. `CLIENT_URL` may hold a
// comma-separated list. Outside production an unset value allows any origin
// for local development; in production it fails closed.
function parseAllowedOrigins(): string[] | '*' {
    const raw = (process.env.CLIENT_URL ?? '').trim();
    if (!raw) {
        if (process.env.NODE_ENV === 'production') {
            console.error('CLIENT_URL is not set — rejecting all cross-origin browser requests'); // eslint-disable-line no-console
            return [];
        }
        return '*';
    }
    return raw
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean);
}

export const ALLOWED_ORIGINS = parseAllowedOrigins();

// Requests without an Origin header come from non-browser clients, which CORS
// cannot restrict anyway, so they are let through.
export function isOriginAllowed(origin: string | undefined | null): boolean {
    if (ALLOWED_ORIGINS === '*' || !origin) return true;
    return ALLOWED_ORIGINS.includes(origin);
}
