import { HttpException, HttpStatus, OnModuleInit, Res } from '@nestjs/common';
import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket, WebSocketServer } from '@nestjs/websockets';
import { response } from 'express';
import { Socket, Server } from 'socket.io';
import { Room } from 'src/models/Room';

@WebSocketGateway({
    cors: {
        allowedHeaders: ['Access-Control-Allow-Origin'],
        origin: '*', //process.env.CLIENT_URL,
    },
})
export class MyGateway implements OnModuleInit {
    @WebSocketServer()
    server: Server;

    private activeRooms: Room[] = [];
    onModuleInit() {
        this.server.on('connection', (socket) => {
            const currentId = socket.id;
            console.log(currentId);
            console.log('Connected asdasdsd');
            socket.on('disconnect', (reason) => {
                const roomsToBeClosed = this.removeCurrentUserRooms(currentId);
                socket.to(roomsToBeClosed.map((room) => room.id));
                roomsToBeClosed.forEach((room) => {
                    socket.leave(room.id);
                    const otherUserIds = this.server.of('/').adapter.rooms.get(room.id);
                    otherUserIds.forEach((userId) => {
                        this.server.of('/').adapter.del(userId, room.id);
                    });
                });
            });
        });
    }

    // https://socket.io/docs/v4/rooms/
    @SubscribeMessage('join-room')
    onJoinRoom(@MessageBody() roomId: string, @ConnectedSocket() client: Socket) {
        client.join(roomId);
        client.to(roomId).emit('user-connected', client.id);
        console.log('join RoomId ', roomId);
    }

    @SubscribeMessage('leave-room')
    onLeaveRoom(@ConnectedSocket() client: Socket) {
        const leavingRooms = this.removeCurrentUserFromRooms(client.id);
        leavingRooms.forEach((r) => {
            client.leave(r.id);
        });
    }

    @SubscribeMessage('create-room')
    onCreateRoom(@MessageBody() roomId: string, @ConnectedSocket() client: Socket) {
        const currentUserRoom = this.getCurrentUserRoom(client);
        if (currentUserRoom) {
            const deletedRooms = this.removeCurrentUserRooms(client.id);
            deletedRooms.forEach((r) => {
                client.leave(r.id);
            });
        }
        client.join(roomId);
        this.activeRooms.push({ id: roomId, senderId: client.id, receiverIds: new Set() });
    }
    @SubscribeMessage('send-room')
    onSendRoom(@MessageBody('roomId') roomId: string, @MessageBody('data') data: string, @ConnectedSocket() client: Socket) {
        const canUserSendMessage = Boolean(this.getCurrentUserRoom(client));
        if (!canUserSendMessage) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
        }
        client.to(roomId).emit('send-room', data);
        console.log('send room: ', data);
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
}
