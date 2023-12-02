import { OnModuleInit } from '@nestjs/common';
import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket, WebSocketServer } from '@nestjs/websockets';
import { Socket,Server } from 'socket.io';

@WebSocketGateway({
    cors: {
        allowedHeaders:["Access-Control-Allow-Origin"],
        origin: "*", //process.env.CLIENT_URL,
    },
})
export class MyGateway implements OnModuleInit {
    @WebSocketServer()
    server: Server;

    onModuleInit() {
        this.server.on("connection", (socket) => {
            console.log(socket.id)
            console.log("Connected asdasdsd")
        })
    }

    // https://socket.io/docs/v4/rooms/
    @SubscribeMessage('join-room')
    onJoinRoom(@MessageBody() roomId: string, @ConnectedSocket() client: Socket) {
        client.join(roomId);
        client.to(roomId).emit('user-connected',client.id);
        console.log("join RoomId ", roomId)
    }

    @SubscribeMessage('send-room')
    onSendRoom(@MessageBody('roomId') roomId: string, @MessageBody('data') data: string, @ConnectedSocket() client: Socket) {
        client.to(roomId).emit('send-room', data);
        console.log("send room: ",data)
    }
}
