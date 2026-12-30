import { Logger } from '@nestjs/common';
import { createAnalyticsConfigFromEnv } from './analytics.config';
import { AnalyticsService } from './analytics.service';

const CONFIG = { token: 'phc_test', captureUrl: 'https://eu.i.posthog.com/i/v1/analytics/events' };

type SentEvent = { event: string; uuid: string; properties: Record<string, unknown> };

describe('AnalyticsService', () => {
    let fetchMock: jest.SpyInstance;
    const respond = (status: number, body: unknown = {}) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
    const sentBatch = (call: number): SentEvent[] => JSON.parse(fetchMock.mock.calls[call][1].body).batch;

    beforeEach(() => {
        fetchMock = jest.spyOn(globalThis, 'fetch');
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    it('sends one total per event and label set, with nothing beyond the fixed fields', async () => {
        const analytics = new AnalyticsService(CONFIG);
        const base = { app: 'safeshare', $geoip_disable: true };
        analytics.count('connections');
        analytics.count('connections');
        analytics.countSendStarted({ encryption: 1, content: 'text' });
        analytics.countSendStarted({ encryption: 3, content: 'file' });
        analytics.countSendCompleted({ content: 'text', route: 'relay' });
        analytics.countSendCompleted({ content: 'text', route: 'p2p' });
        analytics.countSendCompleted({ content: 'text', route: 'p2p' });
        respond(200);
        await analytics.flush();

        expect(sentBatch(0).map(({ event, properties }) => ({ event, properties }))).toEqual([
            { event: 'safeshare_connections', properties: { ...base, count: 2 } },
            { event: 'safeshare_sends_started', properties: { ...base, count: 1, encryption: 'fast', content: 'text' } },
            { event: 'safeshare_sends_started', properties: { ...base, count: 1, encryption: 'high', content: 'file' } },
            { event: 'safeshare_sends_completed', properties: { ...base, count: 1, content: 'text', route: 'relay' } },
            { event: 'safeshare_sends_completed', properties: { ...base, count: 2, content: 'text', route: 'p2p' } },
        ]);

        await analytics.flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('never forwards a client-supplied value', async () => {
        const analytics = new AnalyticsService(CONFIG);
        const hostileValues = ['my secret', '1', { toString: () => 'x' }, 99, null, undefined, '__proto__'];
        for (const hostile of hostileValues) {
            analytics.countSendStarted({ encryption: hostile, content: hostile });
            analytics.countSendCompleted({ content: hostile, route: hostile });
        }
        respond(200);
        await analytics.flush();

        expect(sentBatch(0)).toHaveLength(2);
        expect(sentBatch(0)[0].properties).toMatchObject({ encryption: 'unknown', content: 'unknown', count: 7 });
        expect(sentBatch(0)[1].properties).toMatchObject({ content: 'unknown', route: 'unknown', count: 7 });
        expect(fetchMock.mock.calls[0][1].body).not.toContain('my secret');
    });

    it('retries after an outage with the same uuid, then stops', async () => {
        const analytics = new AnalyticsService(CONFIG);
        analytics.count('rooms_created');
        fetchMock.mockRejectedValueOnce(new Error('offline'));
        await analytics.flush();
        respond(503);
        await analytics.flush();
        const uuid = sentBatch(0)[0].uuid;
        respond(200, { results: { [uuid]: { result: 'retry' } } });
        await analytics.flush();
        respond(200, { results: { [uuid]: { result: 'ok' } } });
        await analytics.flush();
        await analytics.flush();

        expect(fetchMock).toHaveBeenCalledTimes(4);
        for (let i = 0; i < 4; i++) expect(sentBatch(i).map((e) => e.uuid)).toEqual([uuid]);
    });

    it('discards totals PostHog refuses for good', async () => {
        const analytics = new AnalyticsService(CONFIG);
        analytics.count('rooms_created');
        respond(401);
        await analytics.flush();
        await analytics.flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('sends the remaining totals on shutdown, and nothing at all when not configured', async () => {
        const off = new AnalyticsService();
        off.count('connections');
        await off.onModuleDestroy();
        expect(fetchMock).not.toHaveBeenCalled();

        const on = new AnalyticsService(CONFIG);
        on.count('connections');
        respond(200);
        await on.onModuleDestroy();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('createAnalyticsConfigFromEnv', () => {
    const original = { ...process.env };
    beforeEach(() => {
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    });
    afterEach(() => {
        process.env = { ...original };
        jest.restoreAllMocks();
    });

    it('refuses a personal API key without logging it', () => {
        const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        process.env.POSTHOG_PROJECT_TOKEN = 'phx_personal';
        expect(createAnalyticsConfigFromEnv()).toBeNull();
        expect(JSON.stringify(error.mock.calls)).not.toContain('phx_personal');
    });

    it('defaults to the EU host and honours POSTHOG_HOST', () => {
        process.env.POSTHOG_PROJECT_TOKEN = 'phc_ok';
        delete process.env.POSTHOG_HOST;
        expect(createAnalyticsConfigFromEnv()?.captureUrl).toBe('https://eu.i.posthog.com/i/v1/analytics/events');
        process.env.POSTHOG_HOST = 'https://us.i.posthog.com';
        expect(createAnalyticsConfigFromEnv()?.captureUrl).toBe('https://us.i.posthog.com/i/v1/analytics/events');
    });
});
