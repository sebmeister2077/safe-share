import { HttpException, HttpStatus, OnModuleInit, Res } from '@nestjs/common';
import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket, WebSocketServer } from '@nestjs/websockets';
import { response } from 'express';
import { Socket, Server } from 'socket.io';
import { MINUTE_MS, SECOND_MS } from 'src/constants/time';
import { SocketEventTypes } from 'src/enums/SocketEventTypes';
import { Room } from 'src/models/Room';
@WebSocketGateway({
    cors: {
        allowedHeaders: ['Access-Control-Allow-Origin'],
        origin: process.env.CLIENT_URL || '*',
    },
})
export class RoomGateway implements OnModuleInit {
    @WebSocketServer()
    server: Server;

    private activeRooms: Room[] = [];
    onModuleInit() {
        this.server.on('connection', (socket) => {
            const currentId = socket.id;
            console.log(`Someone connected ${currentId}`)
            socket.on('disconnect', (reason) => {
                console.log(`Someone disconnected ${currentId}`)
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
            });
        });
    }

    // https://socket.io/docs/v4/rooms/
    @SubscribeMessage(SocketEventTypes.JoinRoom)
    onJoinRoom(@MessageBody('roomId') roomId: string, @MessageBody('code') code: string, @ConnectedSocket() client: Socket) {
        const room = this.getRoomById(roomId);
        if (!room)
            //|| !room.validCodes.has(code)) 
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        room.validCodes.delete(code);
        client.join(roomId);

        const clientId = client.id
        if (clientId !== room.senderId)
            room.receiverIds.add(clientId)
        this.server.to(roomId).except(clientId).emit(SocketEventTypes.UserConnected, client.id);
        this.broadcastRoomState(roomId);
        console.log('join RoomId ', roomId);
    }
    @SubscribeMessage(SocketEventTypes.CreateRoomCode)
    onCreateCode(@MessageBody('roomId') roomId: string, @MessageBody('code') code: string, @ConnectedSocket() client: Socket) {
        const room = this.getRoomById(roomId);
        if (!room || room.validCodes.has(code) || room.senderId !== client.id) return;
        room.validCodes.add(code);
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
        const currentUserRoom = this.getCurrentUserRoom(client);
        if (currentUserRoom) {
            const roomAlreadyExists = currentUserRoom.id === roomId
            if (roomAlreadyExists) return;
            const deletedRooms = this.removeCurrentSendingUserRooms(client.id);
            deletedRooms.forEach((r) => {
                client.leave(r.id);
            });
        }
        client.join(roomId);
        this.activeRooms.push({
            id: roomId,
            senderId: client.id,
            receiverIds: new Set(),
            validCodes: new Set(),
            codeCleanupTime: MINUTE_MS * 5,
            useOneTimeCodes
        });
    }
    @SubscribeMessage(SocketEventTypes.SendRoom)
    onSendRoom(@MessageBody('roomId') roomId: string, @MessageBody('data') data: Uint8Array, @ConnectedSocket() client: Socket) {
        const canUserSendMessage = Boolean(this.getCurrentUserRoom(client));
        if (!canUserSendMessage) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
        this.server.to(roomId).except(client.id).emit(SocketEventTypes.SendRoom, data);
        console.log('send room: ', data);
    }

    @SubscribeMessage(SocketEventTypes.RequestPublicRequestKey)
    onRequestPublicRequestKey(@MessageBody('roomId') roomId: string, @MessageBody("encryptionTypes") encryptionTypes: any[], @ConnectedSocket() client: Socket) {
        const currentRoom = this.getCurrentUserRoom(client)
        const canUserSendMessage = Boolean(currentRoom);
        console.log(`Received RequestPublicRequestKey event to roomId: ${roomId}`)
        if (!canUserSendMessage) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }


        console.log(currentRoom)

        this.server.in(roomId).except(client.id)
            .emit(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes })
    }

    @SubscribeMessage(SocketEventTypes.SendPublicRequestKey)
    onRequestPublicSendKey(@MessageBody() data: object, @ConnectedSocket() client: Socket) {
        const currentRoom = this.getCurrentUserRoom(client)
        const canUserSendMessage = Boolean(currentRoom);
        if (!canUserSendMessage) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }

        this.server.to(currentRoom.senderId)
            .emit(SocketEventTypes.SendPublicRequestKey, data)
    }

    // --- WebRTC signaling relay (server only brokers; payload stays peer-to-peer) ---
    @SubscribeMessage(SocketEventTypes.WebRtcOffer)
    onWebRtcOffer(@MessageBody('roomId') roomId: string, @MessageBody('offer') offer: unknown, @ConnectedSocket() client: Socket) {
        if (!this.getCurrentUserRoom(client)) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.WebRtcOffer, { offer });
    }

    @SubscribeMessage(SocketEventTypes.WebRtcAnswer)
    onWebRtcAnswer(@MessageBody('roomId') roomId: string, @MessageBody('answer') answer: unknown, @ConnectedSocket() client: Socket) {
        if (!this.getCurrentUserRoom(client)) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.WebRtcAnswer, { answer });
    }

    @SubscribeMessage(SocketEventTypes.WebRtcIceCandidate)
    onWebRtcIceCandidate(@MessageBody('roomId') roomId: string, @MessageBody('candidate') candidate: unknown, @ConnectedSocket() client: Socket) {
        if (!this.getCurrentUserRoom(client)) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        this.server.in(roomId).except(client.id).emit(SocketEventTypes.WebRtcIceCandidate, { candidate });
    }

    private getCurrentUserRoom(client: Socket): Room | null {
        const currentId = client.id;
        return this.activeRooms.find((r) => r.senderId === currentId || r.receiverIds.has(currentId)) ?? null;
    }

    private removeCurrentSendingUserRooms(currentId: string) {
        const roomsToBeDeleted = this.activeRooms.filter((r) => r.senderId === currentId);
        this.activeRooms = this.activeRooms.filter((r) => r.senderId !== currentId);
        return roomsToBeDeleted;
    }
    private removeCurrentReceivingUserFromRooms(currentId: string) {
        const roomsToBeLeavingFrom = [];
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
