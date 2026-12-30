import { MINUTE_MS, SECOND_MS } from './time';

// Caps and TTLs that bound the in-memory cost of the relay so a single client
// (or a small group of clients sharing an IP) cannot park unbounded state on
// the server. See docs/room-lifecycle.md for the rationale and the threat
// model these numbers are tuned for.
export const ABUSE_LIMITS = {
    /** Simultaneous open sockets allowed from one source IP. */
    perIpConnections: 25,
    /** Active rooms (as sender) any one IP may hold at the same time. */
    perIpRooms: 5,
    /** Hard cap on rooms across the whole server. */
    globalRooms: 5_000,
    /** Active one-time codes per room — bounds Set size and brute-force surface. */
    perRoomCodes: 50,
    /** Room is destroyed if no in-room event fires for this long. */
    idleRoomTtlMs: 30 * MINUTE_MS,
    /** Absolute lifetime ceiling — even an active room is recycled after this. */
    maxRoomLifetimeMs: 6 * 60 * MINUTE_MS,
    /** How often the background sweeper runs. */
    sweepIntervalMs: 30 * SECOND_MS,
} as const;

interface RateLimitConfig {
    /** Max burst allowed (bucket capacity). */
    capacity: number;
    /** Steady-state rate; tokens added per second. */
    refillPerSec: number;
}

const DEFAULT_LIMIT: RateLimitConfig = { capacity: 30, refillPerSec: 10 };

// Per-event token buckets keyed off socket id. Tuned for the legitimate
// shapes of each event:
//  - CreateRoom: a real user creates one room and maybe retries on a fluke.
//  - CreateRoomCode: a user pastes a code and rotates rarely.
//  - SendRoom / public-key handshake: a handful of large frames per session.
//  - KeygenProgress / WebRTC ICE: chatty by design (per-key + per-candidate).
const EVENT_LIMITS: Record<string, RateLimitConfig> = {
    'create-room': { capacity: 3, refillPerSec: 0.2 },
    'join-room': { capacity: 5, refillPerSec: 0.5 },
    'create-room-code': { capacity: 10, refillPerSec: 0.5 },
    'send-room': { capacity: 6, refillPerSec: 1 },
    'send-started': { capacity: 5, refillPerSec: 0.5 },
    'send-completed': { capacity: 5, refillPerSec: 0.5 },
    'send-aborted': { capacity: 5, refillPerSec: 0.5 },
    'request-public-request-key': { capacity: 3, refillPerSec: 0.2 },
    'send-public-request-key': { capacity: 3, refillPerSec: 0.2 },
    'keygen-progress': { capacity: 200, refillPerSec: 50 },
    'webrtc-offer': { capacity: 5, refillPerSec: 0.5 },
    'webrtc-answer': { capacity: 5, refillPerSec: 0.5 },
    'webrtc-ice-candidate': { capacity: 200, refillPerSec: 50 },
};

export function getRateLimitConfig(event: string): RateLimitConfig {
    return EVENT_LIMITS[event] ?? DEFAULT_LIMIT;
}
