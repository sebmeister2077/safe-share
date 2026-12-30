import { AnalyticsService } from 'src/analytics/analytics.service';
import { SocketEventTypes } from 'src/enums/SocketEventTypes';
import { AbuseControlService } from './abuse-control.service';
import { RoomGateway, ROOM_CODE_TTL_MS } from './gateway';

type Emitted = { target: string; event: string; payload: unknown };

function createHarness() {
    const emitted: Emitted[] = [];
    const sockets = new Map<string, any>();
    const channels = new Map<string, Set<string>>();
    const broadcast = (target: string) => {
        const chain = {
            except: () => chain,
            emit: (event: string, payload?: unknown) => emitted.push({ target, event, payload }),
        };
        return chain;
    };
    const server: any = {
        to: broadcast,
        in: broadcast,
        sockets: { sockets, adapter: { rooms: channels } },
    };
    const abuse = {
        consume: () => true,
        canCreateRoom: () => ({ ok: true }),
        ipOf: () => '127.0.0.1',
        noteRoomCreated: () => undefined,
        noteRoomDestroyed: () => undefined,
    } as unknown as AbuseControlService;
    const counted: string[] = [];
    const analytics = {
        count: (event: string) => counted.push(event),
        countSendStarted: (sent: object) => counted.push(`started:${JSON.stringify(sent)}`),
        countSendCompleted: (sent: object) => counted.push(`completed:${JSON.stringify(sent)}`),
    } as unknown as AnalyticsService;
    const gateway = new RoomGateway(abuse, analytics);
    gateway.server = server;

    const connect = (id: string) => {
        const socket: any = {
            id,
            join: (room: string) => {
                if (!channels.has(room)) channels.set(room, new Set());
                channels.get(room)!.add(id);
            },
            leave: (room: string) => channels.get(room)?.delete(id),
            emit: (event: string, payload?: unknown) => emitted.push({ target: `socket:${id}`, event, payload }),
        };
        sockets.set(id, socket);
        return socket;
    };
    const inChannel = (room: string, id: string) => channels.get(room)?.has(id) ?? false;
    return { gateway, emitted, connect, inChannel, sockets, counted };
}

const CODE = 'a'.repeat(21);

describe('RoomGateway access control', () => {
    afterEach(() => jest.useRealTimers());

    it('rejects a receiver whose code was never registered and keeps it out of the channel', () => {
        const { gateway, emitted, connect, inChannel } = createHarness();
        const sender = connect('sender');
        const intruder = connect('intruder');
        gateway.onCreateRoom('room-1', false, sender);
        gateway.onCreateCode('room-1', CODE, undefined as unknown as number, sender);

        gateway.onJoinRoom('room-1', 'b'.repeat(21), intruder);

        expect(inChannel('room-1', 'intruder')).toBe(false);
        expect(emitted).toContainEqual({ target: 'socket:intruder', event: SocketEventTypes.JoinRejected, payload: { reason: 'invalid-code' } });
    });

    it('admits a receiver who arrived before the sender once the matching code is registered', () => {
        const { gateway, emitted, connect, inChannel } = createHarness();
        const sender = connect('sender');
        const receiver = connect('receiver');
        gateway.onJoinRoom('room-1', CODE, receiver);
        expect(inChannel('room-1', 'receiver')).toBe(false);

        gateway.onCreateRoom('room-1', false, sender);
        gateway.onCreateCode('room-1', CODE, undefined as unknown as number, sender);

        expect(inChannel('room-1', 'receiver')).toBe(true);
        expect(emitted).toContainEqual({ target: 'room-1', event: SocketEventTypes.UserConnected, payload: 'receiver' });
    });

    it('rejects a valid code after it expires', () => {
        jest.useFakeTimers();
        const { gateway, connect, inChannel } = createHarness();
        const sender = connect('sender');
        const late = connect('late');
        gateway.onCreateRoom('room-1', false, sender);
        gateway.onCreateCode('room-1', CODE, undefined as unknown as number, sender);

        jest.advanceTimersByTime(ROOM_CODE_TTL_MS + 1);
        gateway.onJoinRoom('room-1', CODE, late);

        expect(inChannel('room-1', 'late')).toBe(false);
    });

    it('re-announces admitted receivers to a sender that reconnects with a new socket', () => {
        const { gateway, emitted, connect, sockets } = createHarness();
        const sender = connect('sender');
        const receiver = connect('receiver');
        gateway.onCreateRoom('room-1', false, sender);
        gateway.onCreateCode('room-1', CODE, undefined as unknown as number, sender);
        gateway.onJoinRoom('room-1', CODE, receiver);

        sockets.delete('sender');
        const reconnected = connect('sender-2');
        gateway.onCreateRoom('room-1', false, reconnected);

        expect(emitted).toContainEqual({ target: 'socket:sender-2', event: SocketEventTypes.UserConnected, payload: 'receiver' });
    });

    it('keeps relays inside the caller\'s own room and blocks receivers from sender-only events', () => {
        const { gateway, emitted, connect } = createHarness();
        const victimSender = connect('victim-sender');
        const attacker = connect('attacker');
        const receiver = connect('receiver');
        gateway.onCreateRoom('victim-room', false, victimSender);
        gateway.onCreateCode('victim-room', CODE, undefined as unknown as number, victimSender);
        gateway.onJoinRoom('victim-room', CODE, receiver);
        gateway.onCreateRoom('attacker-room', false, attacker);
        emitted.length = 0;

        // A sender of another room cannot address the victim's receiver.
        gateway.onWebRtcOffer('receiver', { type: 'offer' }, attacker);
        gateway.onSendRoom('forged', attacker);
        expect(emitted.map((e) => e.target)).toEqual(['attacker-room']);

        expect(() => gateway.onSendRoom('forged', receiver)).toThrow('Unauthorized');
        expect(() => gateway.onRequestPublicRequestKey([], 'nonce', receiver)).toThrow('Unauthorized');
    });

    it('counts rooms, joins and sends once each, and nothing for refused events', () => {
        const { gateway, connect, counted, emitted } = createHarness();
        const sender = connect('sender');
        const receiver = connect('receiver');
        gateway.onCreateRoom('room-1', false, sender);
        gateway.onCreateRoom('room-1', false, sender);
        gateway.onCreateCode('room-1', CODE, undefined as unknown as number, sender);
        gateway.onJoinRoom('room-1', CODE, receiver);
        gateway.onJoinRoom('room-1', CODE, receiver);
        gateway.onJoinRoom('room-1', 'b'.repeat(21), connect('intruder'));
        gateway.onSendStarted(2, 1000, 'file', sender);
        expect(emitted[emitted.length - 1].payload).not.toHaveProperty('content');
        const relayedBefore = emitted.length;
        gateway.onSendCompleted('file', 'p2p', sender);
        expect(emitted).toHaveLength(relayedBefore);
        gateway.onSendAborted(sender);
        expect(() => gateway.onSendStarted(2, 1000, 'file', receiver)).toThrow('Unauthorized');
        expect(() => gateway.onSendCompleted('file', 'p2p', receiver)).toThrow('Unauthorized');

        expect(counted).toEqual([
            'rooms_created',
            'receivers_joined',
            'joins_rejected',
            'started:{"encryption":2,"content":"file"}',
            'completed:{"content":"file","route":"p2p"}',
            'sends_cancelled',
        ]);
    });
});
