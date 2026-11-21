import { AbuseControlService } from './abuse-control.service';

function socketWith(headers: Record<string, string>, address = '10.0.0.1') {
    return { id: 's1', handshake: { headers, address } } as any;
}

function serviceWithEnv(env: Record<string, string | undefined>) {
    const saved = { ...process.env };
    for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    try {
        return new AbuseControlService();
    } finally {
        process.env = saved;
    }
}

describe('AbuseControlService.ipOf', () => {
    it('uses the configured proxy header so clients behind Fly are not lumped together', () => {
        const svc = serviceWithEnv({ CLIENT_IP_HEADER: 'Fly-Client-IP', TRUST_PROXY: undefined });
        expect(svc.ipOf(socketWith({ 'fly-client-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4' }))).toBe('203.0.113.7');
    });

    it('takes the right-most forwarded hop so a client-supplied X-Forwarded-For cannot spoof its IP', () => {
        const svc = serviceWithEnv({ CLIENT_IP_HEADER: undefined, TRUST_PROXY: 'true' });
        expect(svc.ipOf(socketWith({ 'x-forwarded-for': '6.6.6.6, 198.51.100.9' }))).toBe('198.51.100.9');
    });
});
