import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Socket } from 'socket.io';
import { ABUSE_LIMITS, getRateLimitConfig } from 'src/constants/abuse';

interface TokenBucket {
    tokens: number;
    lastRefillAt: number;
}

export type RoomReclaimReason = 'idle' | 'max-lifetime' | 'orphaned';

export interface RoomLike {
    id: string;
    creatorIp: string;
    createdAt: number;
    lastActivityAt: number;
}

/**
 * Centralizes the bookkeeping needed to keep the gateway from being weaponized
 * as a DoS pivot:
 *  - per-IP simultaneous-connection cap (enforced as Socket.IO middleware)
 *  - per-IP and global active-room caps
 *  - per-event token-bucket rate limits keyed off socket id
 *  - identification of rooms that are idle, orphaned, or past max lifetime
 *
 * The service owns no I/O; the gateway calls into it from each handler and
 * acts on the boolean / decision returned. Counters are kept in plain Maps
 * because the relay is single-process, in-memory by design.
 */
@Injectable()
export class AbuseControlService implements OnModuleDestroy {
    private readonly logger = new Logger('AbuseControl');

    /** ip -> set of currently-open socket ids. */
    private readonly perIpConnections = new Map<string, Set<string>>();
    /** ip -> count of rooms currently owned (as sender) by sockets on this ip. */
    private readonly perIpRooms = new Map<string, number>();
    /** `${socketId}|${event}` -> bucket. Cleared on disconnect. */
    private readonly rateBuckets = new Map<string, TokenBucket>();

    /** Honour a forwarded-for header only when explicitly trusted (reverse proxy). */
    private readonly trustProxy = process.env.TRUST_PROXY === 'true';
    /**
     * Header the edge proxy sets to the real client address and that clients
     * cannot inject (e.g. `Fly-Client-IP` on Fly.io). Takes precedence over
     * TRUST_PROXY. Without it, every client behind the proxy shares one IP.
     */
    private readonly clientIpHeader = (process.env.CLIENT_IP_HEADER ?? '').trim().toLowerCase();

    onModuleDestroy(): void {
        this.perIpConnections.clear();
        this.perIpRooms.clear();
        this.rateBuckets.clear();
    }

    // --- connection bookkeeping ---------------------------------------------------

    /** Returns false if accepting this socket would breach the per-IP cap. */
    registerConnection(socket: Socket): boolean {
        const ip = this.ipOf(socket);
        const open = this.perIpConnections.get(ip) ?? new Set<string>();
        if (open.size >= ABUSE_LIMITS.perIpConnections) {
            // IPs stay in memory only; logs are kept by the host and must not contain personal data.
            this.logger.warn(`Refusing connection: per-IP cap hit (${open.size} already open)`);
            return false;
        }
        open.add(socket.id);
        this.perIpConnections.set(ip, open);
        return true;
    }

    unregisterConnection(socket: Socket): void {
        const ip = this.ipOf(socket);
        const open = this.perIpConnections.get(ip);
        if (open) {
            open.delete(socket.id);
            if (open.size === 0) this.perIpConnections.delete(ip);
        }
        const prefix = `${socket.id}|`;
        for (const key of this.rateBuckets.keys()) {
            if (key.startsWith(prefix)) this.rateBuckets.delete(key);
        }
    }

    // --- room caps ---------------------------------------------------------------

    canCreateRoom(socket: Socket, currentRoomCount: number): { ok: true } | { ok: false; reason: string } {
        if (currentRoomCount >= ABUSE_LIMITS.globalRooms) {
            this.logger.warn(`CreateRoom rejected: global cap hit (${currentRoomCount})`);
            return { ok: false, reason: 'server-room-limit' };
        }
        const ip = this.ipOf(socket);
        const used = this.perIpRooms.get(ip) ?? 0;
        if (used >= ABUSE_LIMITS.perIpRooms) {
            this.logger.warn(`CreateRoom rejected from ${socket.id}: per-IP cap hit (${used})`);
            return { ok: false, reason: 'per-ip-room-limit' };
        }
        return { ok: true };
    }

    noteRoomCreated(creatorIp: string): void {
        this.perIpRooms.set(creatorIp, (this.perIpRooms.get(creatorIp) ?? 0) + 1);
    }

    noteRoomDestroyed(creatorIp: string): void {
        const cur = this.perIpRooms.get(creatorIp);
        if (!cur) return;
        if (cur <= 1) this.perIpRooms.delete(creatorIp);
        else this.perIpRooms.set(creatorIp, cur - 1);
    }

    // --- rate limiting -----------------------------------------------------------

    /** Returns true if the event is allowed; logs and returns false on throttle. */
    consume(socket: Socket, event: string): boolean {
        const cfg = getRateLimitConfig(event);
        const key = `${socket.id}|${event}`;
        const now = Date.now();
        let bucket = this.rateBuckets.get(key);
        if (!bucket) {
            bucket = { tokens: cfg.capacity, lastRefillAt: now };
            this.rateBuckets.set(key, bucket);
        } else {
            const elapsedSec = (now - bucket.lastRefillAt) / 1000;
            bucket.tokens = Math.min(cfg.capacity, bucket.tokens + elapsedSec * cfg.refillPerSec);
            bucket.lastRefillAt = now;
        }
        if (bucket.tokens < 1) {
            this.logger.warn(`rate-limit ${event} from ${socket.id}`);
            return false;
        }
        bucket.tokens -= 1;
        return true;
    }

    // --- sweeper helpers ---------------------------------------------------------

    /**
     * Decide whether a room should be reclaimed by the background sweeper.
     * `senderConnected` is whatever the gateway can observe by checking the
     * sender's socket id is still attached.
     */
    shouldReclaim(room: RoomLike, now: number, senderConnected: boolean, hasReceivers: boolean): RoomReclaimReason | null {
        if (!senderConnected && !hasReceivers) return 'orphaned';
        if (now - room.createdAt > ABUSE_LIMITS.maxRoomLifetimeMs) return 'max-lifetime';
        if (now - room.lastActivityAt > ABUSE_LIMITS.idleRoomTtlMs) return 'idle';
        return null;
    }

    // --- ip resolution -----------------------------------------------------------

    ipOf(socket: Socket): string {
        if (this.clientIpHeader) {
            const value = socket.handshake.headers[this.clientIpHeader];
            if (typeof value === 'string' && value.trim().length > 0) return value.trim();
        }
        if (this.trustProxy) {
            const xff = socket.handshake.headers['x-forwarded-for'];
            if (typeof xff === 'string' && xff.length > 0) {
                // Only the right-most entry was written by the trusted proxy;
                // anything to its left is client-controlled and spoofable.
                const hops = xff.split(',').map((h) => h.trim()).filter(Boolean);
                if (hops.length > 0) return hops[hops.length - 1];
            }
        }
        return socket.handshake.address || 'unknown';
    }

    // --- observability -----------------------------------------------------------

    snapshot(): { connections: number; uniqueIps: number; ipsAtRoomCap: number } {
        let connections = 0;
        for (const set of this.perIpConnections.values()) connections += set.size;
        let ipsAtRoomCap = 0;
        for (const count of this.perIpRooms.values()) {
            if (count >= ABUSE_LIMITS.perIpRooms) ipsAtRoomCap += 1;
        }
        return { connections, uniqueIps: this.perIpConnections.size, ipsAtRoomCap };
    }
}
