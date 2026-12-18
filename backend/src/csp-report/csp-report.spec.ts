import { Logger } from '@nestjs/common';
import { CSP_REPORT_LIMITS } from 'src/constants/cspReport';
import { parseCspReports } from './csp-report.parse';
import { CspReportService } from './csp-report.service';
import { createDigestSenderFromEnv } from './digest-sender';

const ORIGINS = ['https://safeshare.live'];

function legacyReport(overrides: Record<string, unknown> = {}) {
    return {
        'csp-report': {
            'document-uri': 'https://safeshare.live/receive/room-secret-123?code=JOINCODE',
            'violated-directive': "script-src-elem 'nonce-abc' 'strict-dynamic'",
            'blocked-uri': 'https://evil.example/steal/SECRET-IN-PATH?x=1',
            'source-file': 'https://safeshare.live/build/q-1.js?v=2',
            'line-number': 12,
            'column-number': 7,
            'script-sample': 'alert(document.cookie)',
            ...overrides,
        },
    };
}

describe('parseCspReports', () => {
    it('strips join codes, room ids, foreign URL paths and script samples from legacy reports', () => {
        const [v] = parseCspReports(legacyReport(), 'Mozilla/5.0 Firefox/130.0', ORIGINS);
        expect(v).toEqual({
            directive: 'script-src-elem',
            blocked: 'https://evil.example',
            document: 'https://safeshare.live/receive/:roomId',
            source: 'https://safeshare.live/build/q-1.js:12:7',
            disposition: 'enforce',
            browser: 'Firefox',
        });
        const text = JSON.stringify(v);
        for (const secret of ['room-secret-123', 'JOINCODE', 'SECRET-IN-PATH', 'alert']) expect(text).not.toContain(secret);
    });

    it('reads Reporting API batches and ignores other report types and other sites', () => {
        const body = [
            { type: 'deprecation', body: {} },
            { type: 'csp-violation', body: { documentURL: 'https://phish.example/share/x', blockedURL: 'eval', effectiveDirective: 'script-src' } },
            {
                type: 'csp-violation',
                user_agent: 'Chrome/131.0 Safari/537.36',
                body: { documentURL: 'https://safeshare.live/share/abc', blockedURL: 'inline', effectiveDirective: 'script-src-elem', disposition: 'report' },
            },
        ];
        expect(parseCspReports(body, undefined, ORIGINS)).toEqual([
            {
                directive: 'script-src-elem',
                blocked: 'inline',
                document: 'https://safeshare.live/share/:roomId',
                source: '',
                disposition: 'report',
                browser: 'Chrome',
            },
        ]);
    });
});

describe('createDigestSenderFromEnv', () => {
    const saved = { ...process.env };
    afterEach(() => {
        process.env = { ...saved };
        jest.restoreAllMocks();
    });

    it('sends no email when CSP_REPORT_EMAIL_ENABLED=false, even with SMTP configured', () => {
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
        process.env.SMTP_URL = 'smtps://api_token:secret@smtp.example.com:465';
        process.env.CSP_REPORT_EMAIL_ENABLED = 'false';
        expect(createDigestSenderFromEnv()).toBeNull();

        delete process.env.CSP_REPORT_EMAIL_ENABLED;
        expect(createDigestSenderFromEnv()).not.toBeNull();
    });
});

describe('CspReportService', () => {
    afterEach(() => jest.restoreAllMocks());

    it('rate-limits per IP, groups duplicates and mails one digest without client IPs', async () => {
        const send = jest.fn().mockResolvedValue(undefined);
        const svc = new CspReportService({ send }, ORIGINS);
        const ip = '203.0.113.7';
        for (let i = 0; i < CSP_REPORT_LIMITS.perIpPerWindow + 5; i++) svc.receive({}, ip, legacyReport());
        svc.receive({}, '198.51.100.9', legacyReport({ 'blocked-uri': 'inline' }));

        await svc.flush();

        expect(send).toHaveBeenCalledTimes(1);
        const [subject, text] = send.mock.calls[0];
        expect(subject).toContain(`${CSP_REPORT_LIMITS.perIpPerWindow + 1} CSP`);
        expect(text).toContain(`${CSP_REPORT_LIMITS.perIpPerWindow} x script-src-elem blocked https://evil.example`);
        expect(text).toContain('Dropped by rate limits or caps: 5');
        expect(text).not.toContain(ip);
        expect(text).not.toContain('198.51.100.9');

        await svc.flush();
        expect(send).toHaveBeenCalledTimes(1);
    });

    it('falls back to logging the digest when email fails, without leaking the SMTP error', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const send = jest.fn().mockRejectedValue(Object.assign(new Error('auth failed for user:hunter2'), { code: 'EAUTH' }));
        const svc = new CspReportService({ send }, ORIGINS);
        svc.receive({}, '203.0.113.7', legacyReport());

        await svc.flush();

        const logged = warn.mock.calls.map(([m]) => String(m)).join('\n');
        expect(logged).toContain('EAUTH');
        expect(logged).toContain('script-src-elem');
        expect(logged).not.toContain('hunter2');
    });
});
