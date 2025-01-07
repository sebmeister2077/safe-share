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
        origin: '*', //process.env.CLIENT_URL,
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
                console.log(`Someone connected ${currentId}`)
                const roomsToBeClosed = this.removeCurrentUserRooms(currentId);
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
        client.to(roomId).emit(SocketEventTypes.UserConnected, client.id);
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
        const leavingRooms = this.removeCurrentUserFromRooms(client.id);
        leavingRooms.forEach((r) => {
            client.leave(r.id);
        });
    }

    @SubscribeMessage(SocketEventTypes.CreateRoom)
    onCreateRoom(@MessageBody("roomId") roomId: string, @MessageBody("useOneTimeCodes") useOneTimeCodes: boolean, @ConnectedSocket() client: Socket) {
        const currentUserRoom = this.getCurrentUserRoom(client);
        if (currentUserRoom) {
            const roomAlreadyExists = currentUserRoom.id === roomId
            if (roomAlreadyExists) return;
            const deletedRooms = this.removeCurrentUserRooms(client.id);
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
        client.to(roomId).emit(SocketEventTypes.SendRoom, data);
        console.log('send room: ', data);
    }

    @SubscribeMessage(SocketEventTypes.RequestPublicRequestKey)
    async onRequestPublicRequestKey(@MessageBody('roomId') roomId: string, @MessageBody("encryptionTypes") encryptionTypes: any[], @ConnectedSocket() client: Socket) {
        const canUserSendMessage = Boolean(this.getCurrentUserRoom(client));
        console.log(`Received RequestPublicRequestKey event to roomId: ${roomId}`)
        if (!canUserSendMessage) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }

        const response = await client.to(roomId)
            .timeout(5 * SECOND_MS)
            .emitWithAck(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes });

        console.log("Response from client:", Boolean(response));
        return response;
    }

    private getCurrentUserRoom(client: Socket): Room | null {
        const currentId = client.id;
        return this.activeRooms.find((r) => r.senderId === currentId || r.receiverIds.has(currentId)) ?? null;
    }

    private removeCurrentUserRooms(currentId: string) {
        const roomsToBeDeleted = this.activeRooms.filter((r) => r.senderId === currentId);
        this.activeRooms = this.activeRooms.filter((r) => r.senderId !== currentId);
        return roomsToBeDeleted;
    }
    private removeCurrentUserFromRooms(currentId: string) {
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
}
