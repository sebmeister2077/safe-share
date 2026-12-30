import { HttpException, HttpStatus, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket, WebSocketServer } from '@nestjs/websockets';
import { createHash } from 'crypto';
import { Socket, Server } from 'socket.io';
import { AnalyticsService } from 'src/analytics/analytics.service';
import { ABUSE_LIMITS } from 'src/constants/abuse';
import { isOriginAllowed } from 'src/constants/origins';
import { MINUTE_MS } from 'src/constants/time';
import { RELAY_WIRE_MAX_BYTES } from 'src/constants/transportLimits';
import { SocketEventTypes } from 'src/enums/SocketEventTypes';
import { Room } from 'src/models/Room';
import { AbuseControlService } from './abuse-control.service';

const MAX_ROOM_ID_LENGTH = 128;
const MIN_CODE_LENGTH = 16;
const MAX_CODE_LENGTH = 128;
const MAX_NONCE_LENGTH = 128;
export const ROOM_CODE_TTL_MS = MINUTE_MS * 5;

function isBoundedString(value: unknown, min: number, max: number): value is string {
    return typeof value === 'string' && value.length >= min && value.length <= max;
}

// Room ids double as join credentials, so they are never written to logs verbatim.
function logId(roomId: string): string {
    return createHash('sha256').update(String(roomId)).digest('hex').slice(0, 12);
}

@WebSocketGateway({
    cors: {
        origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, isOriginAllowed(origin)),
    },
    // socket.io's `cors` option only covers HTTP long-polling; WebSocket
    // upgrades bypass CORS, so the origin is enforced here as well.
    allowRequest: (req, cb) => cb(null, isOriginAllowed(req.headers.origin)),
    // Classic McEliece public keys are ~1.3 MB (mceliece8192128 is 1357824 B),
    // and the cascaded encrypted payload + signature can also exceed the
    // engine.io default of 1 MB. 16 MB gives plenty of headroom for the
    // largest single emit (public-key bundle on UltraHigh) without making us
    // a useful relay for arbitrary file dumping.
    maxHttpBufferSize: 16 * 1024 * 1024,
})
export class RoomGateway implements OnModuleInit, OnModuleDestroy {
    @WebSocketServer()
    server: Server;

    private readonly logger = new Logger('RoomGateway');
    private activeRooms: Room[] = [];
    // Receivers who opened the link before the sender registered the room
    // and its code. They stay outside the socket.io channel until admitted.
    private pendingJoins = new Map<string, { roomId: string; code: string }>();
    private sweeperHandle: NodeJS.Timeout | null = null;

    constructor(private readonly abuseControl: AbuseControlService, private readonly analytics: AnalyticsService) { }

    onModuleInit() {
        // Engine.io middleware runs before the connection event; rejecting
        // here means the offending peer never gets a Socket attached and
        // costs us only the handshake — the cheapest place to shed a flood.
        this.server.use((socket, next) => {
            if (!this.abuseControl.registerConnection(socket)) {
                return next(new Error('connection-rate-limited'));
            }
            next();
        });

        this.server.on('connection', (socket) => {
            const currentId = socket.id;
            this.logger.log(`connect ${currentId}`);
            this.analytics.count('connections');
            socket.on('disconnect', () => {
                this.logger.log(`disconnect ${currentId}`);
                this.pendingJoins.delete(currentId);
                const receivingRoomIds = this.removeCurrentReceivingUserFromRooms(currentId);
                receivingRoomIds.forEach((roomId) => {
                    this.server.to(roomId).emit(SocketEventTypes.UserDisconnected, { id: currentId, role: 'receiver' });
                    this.broadcastRoomState(roomId);
                });
                const roomsToBeClosed = this.removeCurrentSendingUserRooms(currentId);
                roomsToBeClosed.forEach((room) => {
                    this.server.to(room.id).emit(SocketEventTypes.UserDisconnected, { id: currentId, role: 'sender' });
                });
                socket.to(roomsToBeClosed.map((room) => room.id)).emit(SocketEventTypes.LeaveRoom);
                this.abuseControl.unregisterConnection(socket);
            });
        });

        this.sweeperHandle = setInterval(() => this.sweepRooms(), ABUSE_LIMITS.sweepIntervalMs);
        this.sweeperHandle.unref?.();
    }

    onModuleDestroy() {
        if (this.sweeperHandle) {
            clearInterval(this.sweeperHandle);
            this.sweeperHandle = null;
        }
    }

    // https://socket.io/docs/v4/rooms/
    @SubscribeMessage(SocketEventTypes.JoinRoom)
    onJoinRoom(@MessageBody('roomId') roomId: string, @MessageBody('code') code: string, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.JoinRoom)) return;
        if (!isBoundedString(roomId, 1, MAX_ROOM_ID_LENGTH)) return;
        const room = this.getRoomById(roomId);
        if (room && room.senderId === client.id) {
            client.join(roomId);
            this.broadcastRoomState(roomId);
            return;
        }
        if (!isBoundedString(code, MIN_CODE_LENGTH, MAX_CODE_LENGTH)) {
            this.rejectJoin(client, 'invalid-code');
            return;
        }
        if (!room) {
            // The receiver may open the URL before the sender has created the
            // room. Park them outside the channel (so they can't observe room
            // traffic) until the sender registers a matching code.
            this.pendingJoins.set(client.id, { roomId, code });
            client.emit(SocketEventTypes.RoomState, { participantCount: 0, hasSender: false, receiverCount: 0 });
            return;
        }
        if (!this.redeemCode(room, code)) {
            this.rejectJoin(client, 'invalid-code');
            return;
        }
        this.admitReceiver(room, client);
    }
    @SubscribeMessage(SocketEventTypes.CreateRoomCode)
    onCreateCode(
        @MessageBody('roomId') roomId: string,
        @MessageBody('code') code: string,
        @MessageBody('ttlMs') ttlMs: number,
        @ConnectedSocket() client: Socket,
    ) {
        if (!this.abuseControl.consume(client, SocketEventTypes.CreateRoomCode)) return;
        if (!isBoundedString(code, MIN_CODE_LENGTH, MAX_CODE_LENGTH)) return;
        const room = this.getRoomById(roomId);
        if (!room || room.validCodes.has(code) || room.senderId !== client.id) return;
        // Without a cap a tampered client could push unbounded codes into the Set.
        if (room.validCodes.size >= ABUSE_LIMITS.perRoomCodes) {
            this.logger.warn(`CreateRoomCode rejected for room ${logId(roomId)}: per-room cap (${room.validCodes.size})`);
            return;
        }
        room.validCodes.add(code);
        this.touchRoom(room);
        if (room.codeCleanupTime) {
            // A reloaded sender re-registers its existing code with whatever
            // lifetime it has left; it can only ever shorten the server TTL.
            const lifetime =
                Number.isFinite(ttlMs) && ttlMs > 0 ? Math.min(ttlMs, room.codeCleanupTime) : room.codeCleanupTime;
            const timer = setTimeout(() => room.validCodes.delete(code), lifetime);
            timer.unref?.();
        }
        this.admitPendingJoins(room);
    }

    @SubscribeMessage(SocketEventTypes.LeaveRoom)
    onLeaveRoom(@ConnectedSocket() client: Socket) {
        this.pendingJoins.delete(client.id);
        const leavingRooms = this.removeCurrentReceivingUserFromRooms(client.id);
        leavingRooms.forEach((roomId) => {
            client.leave(roomId);
            this.server.to(roomId).emit(SocketEventTypes.UserDisconnected, { id: client.id, role: 'receiver' });
            this.broadcastRoomState(roomId);
        });
    }

    @SubscribeMessage(SocketEventTypes.CreateRoom)
    onCreateRoom(@MessageBody("roomId") roomId: string, @MessageBody("useOneTimeCodes") useOneTimeCodes: boolean, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.CreateRoom)) return;
        if (!isBoundedString(roomId, 1, MAX_ROOM_ID_LENGTH)) return;
        // Evict any room with this id whose sender is already gone. Without
        // this, a refresh-then-recreate leaves a ghost room with a dead
        // senderId and broadcastRoomState reports "Sender offline / 0 in
        // room" forever even though a live socket is sitting in the channel.
        for (const r of [...this.activeRooms]) {
            if (r.id !== roomId) continue;
            if (r.senderId === client.id) continue;
            if (!this.server.sockets.sockets.has(r.senderId)) this.destroyRoom(r);
        }
        const existingRoom = this.getRoomById(roomId);
        if (existingRoom) {
            // Either this client already owns it (idempotent re-submit) or a
            // different live socket owns it. Either way, just re-broadcast
            // current state — never silently drop the existing receivers.
            if (existingRoom.senderId === client.id) {
                client.join(roomId);
                this.touchRoom(existingRoom);
                this.broadcastRoomState(roomId);
            }
            return;
        }
        // Drop any other rooms this socket previously owned under different
        // ids before claiming the new one.
        const previouslyOwned = this.removeCurrentSendingUserRooms(client.id);
        previouslyOwned.forEach((r) => client.leave(r.id));

        const decision = this.abuseControl.canCreateRoom(client, this.activeRooms.length);
        if (decision.ok === false) {
            client.emit(SocketEventTypes.RoomState, {
                participantCount: 0,
                hasSender: false,
                receiverCount: 0,
                rejected: decision.reason,
            });
            return;
        }

        client.join(roomId);
        // Adopt anyone still sitting in the socket.io channel. Only sockets
        // that previously redeemed a valid code for this room (e.g. before
        // the sender reloaded) are ever let into the channel.
        const existingReceiverIds = new Set<string>();
        const channel = this.server.sockets.adapter.rooms.get(roomId);
        if (channel) {
            for (const id of channel) {
                if (id !== client.id) existingReceiverIds.add(id);
            }
        }
        const now = Date.now();
        const creatorIp = this.abuseControl.ipOf(client);
        this.activeRooms.push({
            id: roomId,
            senderId: client.id,
            receiverIds: existingReceiverIds,
            validCodes: new Set(),
            codeCleanupTime: ROOM_CODE_TTL_MS,
            useOneTimeCodes,
            creatorIp,
            createdAt: now,
            lastActivityAt: now,
        });
        this.abuseControl.noteRoomCreated(creatorIp);
        this.analytics.count('rooms_created');
        // A sender that reloaded or reconnected must rebuild its WebRTC peers
        // for receivers that were already admitted.
        existingReceiverIds.forEach((id) => client.emit(SocketEventTypes.UserConnected, id));
        this.broadcastRoomState(roomId);
    }
    // Every relay below routes to the caller's *own* room (never a
    // client-supplied room id) and checks the caller's role in it, so a member
    // of one room cannot inject events into another.
    @SubscribeMessage(SocketEventTypes.SendRoom)
    onSendRoom(@MessageBody('data') data: string, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendRoom)) {
            throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
        }
        const room = this.requireSenderRoom(client);
        // Defence in depth: the client pre-flights this same limit, but a
        // tampered client could still attempt to use the relay as a high-volume
        // pipe between two peers. Reject anything larger than the wire cap and
        // do NOT rebroadcast the payload — engine.io's `maxHttpBufferSize` is
        // the absolute backstop, this is the friendly one.
        if (typeof data !== 'string') {
            throw new HttpException('Payload must be a string', HttpStatus.BAD_REQUEST);
        }
        const byteLength = Buffer.byteLength(data, 'utf8');
        if (byteLength > RELAY_WIRE_MAX_BYTES) {
            this.logger.warn(`Rejecting oversized SendRoom in room ${logId(room.id)}: ${byteLength} > ${RELAY_WIRE_MAX_BYTES}`);
            throw new HttpException('Payload too large for relay', HttpStatus.PAYLOAD_TOO_LARGE);
        }
        this.touchRoom(room);
        this.server.to(room.id).except(client.id).emit(SocketEventTypes.SendRoom, data);
    }

    @SubscribeMessage(SocketEventTypes.RequestPublicRequestKey)
    onRequestPublicRequestKey(
        @MessageBody('encryptionTypes') encryptionTypes: unknown[],
        @MessageBody('nonce') nonce: string,
        @ConnectedSocket() client: Socket,
    ) {
        if (!this.abuseControl.consume(client, SocketEventTypes.RequestPublicRequestKey)) return;
        const room = this.requireSenderRoom(client);
        if (!Array.isArray(encryptionTypes) || !isBoundedString(nonce, 1, MAX_NONCE_LENGTH)) {
            throw new HttpException('Malformed key request', HttpStatus.BAD_REQUEST);
        }
        this.touchRoom(room);
        this.server.in(room.id).except(client.id).emit(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes, nonce });
    }

    @SubscribeMessage(SocketEventTypes.SendPublicRequestKey)
    onRequestPublicSendKey(@MessageBody() data: Record<string, unknown>, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendPublicRequestKey)) return;
        const room = this.requireReceiverRoom(client);
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new HttpException('Malformed key response', HttpStatus.BAD_REQUEST);
        }
        this.touchRoom(room);
        // `from` is set server-side so the sender knows which receiver socket
        // answered; the receiver's MAC is what actually authenticates the keys.
        this.server.to(room.senderId).emit(SocketEventTypes.SendPublicRequestKey, { ...data, from: client.id });
    }

    @SubscribeMessage(SocketEventTypes.KeygenProgress)
    onKeygenProgress(@MessageBody() data: object, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.KeygenProgress)) return;
        // Bare relay from receiver to sender so the sender can animate the
        // "waiting for receiver" phase as each keypair finishes.
        const room = this.requireReceiverRoom(client);
        this.touchRoom(room);
        this.server.to(room.senderId).emit(SocketEventTypes.KeygenProgress, data);
    }

    @SubscribeMessage(SocketEventTypes.SendStarted)
    onSendStarted(
        @MessageBody('encryptionDuration') encryptionDuration: number,
        @MessageBody('estimatedMs') estimatedMs: number,
        @MessageBody('content') content: unknown,
        @ConnectedSocket() client: Socket,
    ) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendStarted)) return;
        const room = this.requireSenderRoom(client);
        this.touchRoom(room);
        // Tells receivers the sender just clicked Send so they can flip into a
        // synchronized progress/timer view. Bare relay — payload still goes
        // through SendRoom / WebRTC.
        this.server
            .in(room.id)
            .except(client.id)
            .emit(SocketEventTypes.SendStarted, { encryptionDuration, estimatedMs, startedAt: Date.now() });
        this.analytics.countSendStarted({ encryption: encryptionDuration, content });
    }

    // Usage totals only: peer-to-peer sends never pass through the server, so
    // the sender reports how a finished send went. Nothing is relayed.
    @SubscribeMessage(SocketEventTypes.SendCompleted)
    onSendCompleted(@MessageBody('content') content: unknown, @MessageBody('route') route: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendCompleted)) return;
        const room = this.requireSenderRoom(client);
        this.touchRoom(room);
        this.analytics.countSendCompleted({ content, route });
    }

    @SubscribeMessage(SocketEventTypes.SendAborted)
    onSendAborted(@ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendAborted)) return;
        const room = this.requireSenderRoom(client);
        this.touchRoom(room);
        // Tells receivers the sender cancelled the in-flight transfer so they
        // can clear the synchronized progress/timer view.
        this.server.in(room.id).except(client.id).emit(SocketEventTypes.SendAborted, {});
        this.analytics.count('sends_cancelled');
    }

    // --- WebRTC signaling relay (server only brokers; payload stays peer-to-peer) ---
    // Offers and sender-side candidates are addressed to one receiver of the
    // sender's own room; receiver messages go to the sender tagged with `from`
    // so it can match them to the right peer connection.
    @SubscribeMessage(SocketEventTypes.WebRtcOffer)
    onWebRtcOffer(@MessageBody('to') to: string, @MessageBody('offer') offer: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.WebRtcOffer)) return;
        const room = this.requireSenderRoom(client);
        if (!room.receiverIds.has(to)) return;
        this.touchRoom(room);
        this.server.to(to).emit(SocketEventTypes.WebRtcOffer, { offer });
    }

    @SubscribeMessage(SocketEventTypes.WebRtcAnswer)
    onWebRtcAnswer(@MessageBody('answer') answer: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.WebRtcAnswer)) return;
        const room = this.requireReceiverRoom(client);
        this.touchRoom(room);
        this.server.to(room.senderId).emit(SocketEventTypes.WebRtcAnswer, { answer, from: client.id });
    }

    @SubscribeMessage(SocketEventTypes.WebRtcIceCandidate)
    onWebRtcIceCandidate(@MessageBody('to') to: string, @MessageBody('candidate') candidate: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.WebRtcIceCandidate)) return;
        const senderRoom = this.getSenderRoom(client);
        if (senderRoom) {
            if (!senderRoom.receiverIds.has(to)) return;
            this.touchRoom(senderRoom);
            this.server.to(to).emit(SocketEventTypes.WebRtcIceCandidate, { candidate });
            return;
        }
        const room = this.requireReceiverRoom(client);
        this.touchRoom(room);
        this.server.to(room.senderId).emit(SocketEventTypes.WebRtcIceCandidate, { candidate, from: client.id });
    }

    private getSenderRoom(client: Socket): Room | null {
        return this.activeRooms.find((r) => r.senderId === client.id) ?? null;
    }

    private requireSenderRoom(client: Socket): Room {
        const room = this.getSenderRoom(client);
        if (!room) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        return room;
    }

    private requireReceiverRoom(client: Socket): Room {
        const room = this.activeRooms.find((r) => r.receiverIds.has(client.id));
        if (!room) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        return room;
    }

    private redeemCode(room: Room, code: string): boolean {
        if (!room.validCodes.has(code)) return false;
        if (room.useOneTimeCodes) room.validCodes.delete(code);
        return true;
    }

    private admitReceiver(room: Room, client: Socket) {
        this.pendingJoins.delete(client.id);
        client.join(room.id);
        if (!room.receiverIds.has(client.id)) this.analytics.count('receivers_joined');
        room.receiverIds.add(client.id);
        this.touchRoom(room);
        this.server.to(room.id).except(client.id).emit(SocketEventTypes.UserConnected, client.id);
        this.broadcastRoomState(room.id);
    }

    private rejectJoin(client: Socket, reason: 'invalid-code') {
        this.pendingJoins.delete(client.id);
        client.emit(SocketEventTypes.JoinRejected, { reason });
        this.analytics.count('joins_rejected');
    }

    // Called whenever the sender registers a code: parked receivers holding a
    // currently valid code get in, the rest are told their link is invalid.
    private admitPendingJoins(room: Room) {
        for (const [socketId, pending] of [...this.pendingJoins]) {
            if (pending.roomId !== room.id) continue;
            const socket = this.server.sockets.sockets.get(socketId);
            if (!socket) {
                this.pendingJoins.delete(socketId);
                continue;
            }
            if (this.redeemCode(room, pending.code)) this.admitReceiver(room, socket);
            else this.rejectJoin(socket, 'invalid-code');
        }
    }

    private removeCurrentSendingUserRooms(currentId: string) {
        const roomsToBeDeleted = this.activeRooms.filter((r) => r.senderId === currentId);
        roomsToBeDeleted.forEach((room) => this.destroyRoom(room));
        return roomsToBeDeleted;
    }
    private removeCurrentReceivingUserFromRooms(currentId: string) {
        const roomsToBeLeavingFrom: string[] = [];
        this.activeRooms.forEach((room) => {
            if (room.receiverIds.has(currentId)) {
                roomsToBeLeavingFrom.push(room.id);
                room.receiverIds.delete(currentId);
            }
        });
        return roomsToBeLeavingFrom;
    }

    private getRoomById(roomId: string) {
        return this.activeRooms.find((r) => r.id === roomId);
    }

    /** Single point of removal so the per-IP room counter can never drift. */
    private destroyRoom(room: Room) {
        const idx = this.activeRooms.indexOf(room);
        if (idx === -1) return;
        this.activeRooms.splice(idx, 1);
        this.abuseControl.noteRoomDestroyed(room.creatorIp);
    }

    private touchRoom(room: Room) {
        room.lastActivityAt = Date.now();
    }

    private sweepRooms() {
        const now = Date.now();
        const toReclaim: Array<{ room: Room; reason: string }> = [];
        for (const room of this.activeRooms) {
            const senderConnected = this.server.sockets.sockets.has(room.senderId);
            const reason = this.abuseControl.shouldReclaim(room, now, senderConnected, room.receiverIds.size > 0);
            if (reason) toReclaim.push({ room, reason });
        }
        for (const { room, reason } of toReclaim) {
            this.logger.log(`reclaiming room ${logId(room.id)} (${reason})`);
            this.server.to(room.id).emit(SocketEventTypes.UserDisconnected, { id: room.senderId, role: 'sender' });
            this.server.to(room.id).emit(SocketEventTypes.LeaveRoom);
            this.destroyRoom(room);
            this.broadcastRoomState(room.id);
        }
    }

    private broadcastRoomState(roomId: string) {
        const room = this.getRoomById(roomId);
        if (!room) {
            // Room is gone (sender left and rooms were cleaned). Tell whoever is still in
            // the channel so they can render an "abandoned" state.
            this.server.to(roomId).emit(SocketEventTypes.RoomState, {
                participantCount: 0,
                hasSender: false,
                receiverCount: 0,
            });
            return;
        }
        const senderConnected = this.server.sockets.sockets.has(room.senderId);
        const receiverCount = room.receiverIds.size;
        this.server.to(roomId).emit(SocketEventTypes.RoomState, {
            participantCount: (senderConnected ? 1 : 0) + receiverCount,
            hasSender: senderConnected,
            receiverCount,
        });
    }
}
