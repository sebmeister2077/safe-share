/* eslint-disable @typescript-eslint/no-unused-vars */
import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket } from '@nestjs/websockets';
import { Socket } from 'socket.io';

@WebSocketGateway({
    cors: {
        origin: 'http://localhost:5173',
    },
})
export class MyGateway {
    // https://socket.io/docs/v4/rooms/
    @SubscribeMessage('join-room')
    onJoinRoom(@MessageBody() roomId: string, @ConnectedSocket() client: Socket) {
        client.join(roomId);
        client.to(roomId).emit('user connected');
    }

    @SubscribeMessage('send-room')
    onSendroom(@MessageBody('roomId') roomId: string, @MessageBody('data') data: string, @ConnectedSocket() client: Socket) {
        client.to(roomId).emit('send-room', data);
    }
}
