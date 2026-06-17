import { HttpException, HttpStatus, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket, WebSocketServer } from '@nestjs/websockets';
import { Socket, Server } from 'socket.io';
import { ABUSE_LIMITS } from 'src/constants/abuse';
import { MINUTE_MS } from 'src/constants/time';
import { RELAY_WIRE_MAX_BYTES } from 'src/constants/transportLimits';
import { SocketEventTypes } from 'src/enums/SocketEventTypes';
import { Room } from 'src/models/Room';
import { AbuseControlService } from './abuse-control.service';
@WebSocketGateway({
    cors: {
        allowedHeaders: ['Access-Control-Allow-Origin'],
        origin: process.env.CLIENT_URL || '*',
    },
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
    private sweeperHandle: NodeJS.Timeout | null = null;

    constructor(private readonly abuseControl: AbuseControlService) { }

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
            this.logger.log(`connect ${currentId} (${this.abuseControl.ipOf(socket)})`);
            socket.on('disconnect', () => {
                this.logger.log(`disconnect ${currentId}`);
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
        const clientId = client.id;
        // Always let the client into the socket.io channel so it gets state
        // updates. The receiver is allowed to open the URL before the sender
        // has created the room — they just sit in 'sender-missing' until
        // CreateRoom fires.
        client.join(roomId);
        const room = this.getRoomById(roomId);
        if (room) {
            room.validCodes.delete(code);
            if (clientId !== room.senderId) room.receiverIds.add(clientId);
            this.touchRoom(room);
            this.server.to(roomId).except(clientId).emit(SocketEventTypes.UserConnected, clientId);
        }
        this.broadcastRoomState(roomId);
    }
    @SubscribeMessage(SocketEventTypes.CreateRoomCode)
    onCreateCode(@MessageBody('roomId') roomId: string, @MessageBody('code') code: string, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.CreateRoomCode)) return;
        const room = this.getRoomById(roomId);
        if (!room || room.validCodes.has(code) || room.senderId !== client.id) return;
        // Without a cap a tampered client could push unbounded codes into the Set.
        if (room.validCodes.size >= ABUSE_LIMITS.perRoomCodes) {
            this.logger.warn(`CreateRoomCode rejected for ${roomId}: per-room cap (${room.validCodes.size})`);
            return;
        }
        room.validCodes.add(code);
        this.touchRoom(room);
        if (room.codeCleanupTime) {
            setTimeout(() => {
                this.getRoomById(roomId)?.validCodes.delete(code);
            }, room.codeCleanupTime);
        }
    }

    @SubscribeMessage(SocketEventTypes.LeaveRoom)
    onLeaveRoom(@ConnectedSocket() client: Socket) {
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
        // Adopt anyone who was already sitting in the socket.io channel — they
        // joined before the sender did and we want them tracked as receivers.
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
            codeCleanupTime: MINUTE_MS * 5,
            useOneTimeCodes,
            creatorIp,
            createdAt: now,
            lastActivityAt: now,
        });
        this.abuseControl.noteRoomCreated(creatorIp);
        this.broadcastRoomState(roomId);
    }
    @SubscribeMessage(SocketEventTypes.SendRoom)
    onSendRoom(@MessageBody('roomId') roomId: string, @MessageBody('data') data: string, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendRoom)) {
            throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
        }
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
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
            this.logger.warn(`Rejecting oversized SendRoom in room ${roomId}: ${byteLength} > ${RELAY_WIRE_MAX_BYTES}`);
            throw new HttpException('Payload too large for relay', HttpStatus.PAYLOAD_TOO_LARGE);
        }
        this.touchRoom(currentRoom);
        this.server.to(roomId).except(client.id).emit(SocketEventTypes.SendRoom, data);
    }

    @SubscribeMessage(SocketEventTypes.RequestPublicRequestKey)
    onRequestPublicRequestKey(@MessageBody('roomId') roomId: string, @MessageBody("encryptionTypes") encryptionTypes: any[], @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.RequestPublicRequestKey)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
        this.touchRoom(currentRoom);
        this.server.in(roomId).except(client.id)
            .emit(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes });
    }

    @SubscribeMessage(SocketEventTypes.SendPublicRequestKey)
    onRequestPublicSendKey(@MessageBody() data: object, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendPublicRequestKey)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
        this.touchRoom(currentRoom);
        this.server.to(currentRoom.senderId)
            .emit(SocketEventTypes.SendPublicRequestKey, data);
    }

    @SubscribeMessage(SocketEventTypes.KeygenProgress)
    onKeygenProgress(@MessageBody() data: object, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.KeygenProgress)) return;
        // Bare relay from receiver to sender so the sender can animate the
        // "waiting for receiver" phase as each keypair finishes.
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.touchRoom(currentRoom);
        this.server.to(currentRoom.senderId).emit(SocketEventTypes.KeygenProgress, data);
    }

    @SubscribeMessage(SocketEventTypes.SendStarted)
    onSendStarted(
        @MessageBody('roomId') roomId: string,
        @MessageBody('encryptionDuration') encryptionDuration: number,
        @MessageBody('estimatedMs') estimatedMs: number,
        @ConnectedSocket() client: Socket,
    ) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendStarted)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom || currentRoom.senderId !== client.id) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
        this.touchRoom(currentRoom);
        // Tells receivers the sender just clicked Send so they can flip into a
        // synchronized progress/timer view. Bare relay — payload still goes
        // through SendRoom / WebRTC.
        this.server.in(roomId).except(client.id)
            .emit(SocketEventTypes.SendStarted, { encryptionDuration, estimatedMs, startedAt: Date.now() });
    }

    @SubscribeMessage(SocketEventTypes.SendAborted)
    onSendAborted(@MessageBody('roomId') roomId: string, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.SendAborted)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom || currentRoom.senderId !== client.id) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
        this.touchRoom(currentRoom);
        // Tells receivers the sender cancelled the in-flight transfer so they
        // can clear the synchronized progress/timer view.
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.SendAborted, {});
    }

    // --- WebRTC signaling relay (server only brokers; payload stays peer-to-peer) ---
    @SubscribeMessage(SocketEventTypes.WebRtcOffer)
    onWebRtcOffer(@MessageBody('roomId') roomId: string, @MessageBody('offer') offer: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.WebRtcOffer)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.touchRoom(currentRoom);
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.WebRtcOffer, { offer });
    }

    @SubscribeMessage(SocketEventTypes.WebRtcAnswer)
    onWebRtcAnswer(@MessageBody('roomId') roomId: string, @MessageBody('answer') answer: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.WebRtcAnswer)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.touchRoom(currentRoom);
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.WebRtcAnswer, { answer });
    }

    @SubscribeMessage(SocketEventTypes.WebRtcIceCandidate)
    onWebRtcIceCandidate(@MessageBody('roomId') roomId: string, @MessageBody('candidate') candidate: unknown, @ConnectedSocket() client: Socket) {
        if (!this.abuseControl.consume(client, SocketEventTypes.WebRtcIceCandidate)) return;
        const currentRoom = this.getCurrentUserRoom(client);
        if (!currentRoom) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.touchRoom(currentRoom);
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.WebRtcIceCandidate, { candidate });
    }

    private getCurrentUserRoom(client: Socket): Room | null {
        const currentId = client.id;
        return this.activeRooms.find((r) => r.senderId === currentId || r.receiverIds.has(currentId)) ?? null;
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
            this.logger.log(`reclaiming room ${room.id} (${reason})`);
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
