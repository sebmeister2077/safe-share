import { Logger } from '@nestjs/common';
import { ABUSE_LIMITS } from 'src/constants/abuse';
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

describe('AbuseControlService logging', () => {
    afterEach(() => jest.restoreAllMocks());

    it('never writes client IPs to the logs when a limit is hit', () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const svc = serviceWithEnv({ CLIENT_IP_HEADER: undefined, TRUST_PROXY: undefined });
        const ip = '203.0.113.7';
        const sockets = Array.from({ length: ABUSE_LIMITS.perIpConnections + 1 }, (_, i) => ({
            id: `s${i}`,
            handshake: { headers: {}, address: ip },
        })) as any[];

        sockets.forEach((s) => svc.registerConnection(s));
        for (let i = 0; i < ABUSE_LIMITS.perIpRooms; i++) svc.noteRoomCreated(ip);
        svc.canCreateRoom(sockets[0], 0);
        let allowed = 0;
        while (svc.consume(sockets[0], 'CreateRoom')) allowed++;

        expect(allowed).toBeGreaterThan(0);
        expect(warn).toHaveBeenCalledTimes(3);
        for (const [message] of warn.mock.calls) expect(String(message)).not.toContain(ip);
    });
});
