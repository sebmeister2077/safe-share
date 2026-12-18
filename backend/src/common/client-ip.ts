export interface ClientIpOptions {
    /**
     * Header the edge proxy sets to the real client address and that clients
     * cannot inject (e.g. `Fly-Client-IP` on Fly.io). Takes precedence over
     * `trustProxy`. Without it, every client behind the proxy shares one IP.
     */
    clientIpHeader: string;
    /** Honour a forwarded-for header only when explicitly trusted (reverse proxy). */
    trustProxy: boolean;
}

export function clientIpOptionsFromEnv(): ClientIpOptions {
    return {
        clientIpHeader: (process.env.CLIENT_IP_HEADER ?? '').trim().toLowerCase(),
        trustProxy: process.env.TRUST_PROXY === 'true',
    };
}

type Headers = Record<string, string | string[] | undefined>;

/** Shared by the socket gateway and HTTP endpoints so every per-IP limit resolves addresses the same way. */
export function resolveClientIp(headers: Headers, address: string | undefined, options: ClientIpOptions): string {
    if (options.clientIpHeader) {
        const value = headers[options.clientIpHeader];
        if (typeof value === 'string' && value.trim().length > 0) return value.trim();
    }
    if (options.trustProxy) {
        const xff = headers['x-forwarded-for'];
        if (typeof xff === 'string' && xff.length > 0) {
            // Only the right-most entry was written by the trusted proxy;
            // anything to its left is client-controlled and spoofable.
            const hops = xff
                .split(',')
                .map((h) => h.trim())
                .filter(Boolean);
            if (hops.length > 0) return hops[hops.length - 1];
        }
    }
    return address || 'unknown';
}
