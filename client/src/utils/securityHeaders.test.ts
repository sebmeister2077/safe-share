import { describe, expect, it } from 'vitest';
import { apiConnectSources, buildContentSecurityPolicy, createNonce, securityHeaders } from './securityHeaders';

describe('security headers', () => {
    it('creates an unpredictable nonce per request', () => {
        const a = createNonce();
        expect(atob(a)).toHaveLength(16);
        expect(createNonce()).not.toBe(a);
    });

    it('only trusts nonce-bearing scripts (and what they load), so injected inline scripts are blocked', () => {
        const scriptSrc = buildContentSecurityPolicy('abc', [])
            .split('; ')
            .find((d) => d.startsWith('script-src'));
        expect(scriptSrc).toContain(`'nonce-abc'`);
        expect(scriptSrc).toContain(`'strict-dynamic'`);
        expect(scriptSrc).not.toContain(`'unsafe-eval'`);
    });

    it('allows the API over both HTTPS polling and WebSocket', () => {
        expect(apiConnectSources('https://api.example.com/path')).toEqual(['https://api.example.com', 'wss://api.example.com']);
        expect(apiConnectSources('not a url')).toEqual([]);
        expect(apiConnectSources(undefined)).toEqual([]);
    });

    it('sends HSTS and anti-framing headers', () => {
        const headers = securityHeaders('abc', undefined);
        expect(headers['Strict-Transport-Security']).toMatch(/^max-age=\d+/);
        expect(headers['Content-Security-Policy']).toContain(`frame-ancestors 'none'`);
    });

    it('reports violations to the API with both report-uri and the Reporting API', () => {
        const headers = securityHeaders('abc', 'https://api.example.com/socket');
        expect(headers['Content-Security-Policy']).toContain('report-uri https://api.example.com/csp-report');
        expect(headers['Content-Security-Policy']).toContain('report-to csp-endpoint');
        expect(headers['Reporting-Endpoints']).toBe('csp-endpoint="https://api.example.com/csp-report"');
        expect(securityHeaders('abc', undefined)['Content-Security-Policy']).not.toContain('report-');
    });
});
