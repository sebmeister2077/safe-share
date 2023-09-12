import { MessageBody, SubscribeMessage, WebSocketGateway, ConnectedSocket } from '@nestjs/websockets';
import { Socket } from 'dgram';

@WebSocketGateway({
    cors: {
        origin: 'http://localhost:5173',
    },
})
export class MyGateway {
    @SubscribeMessage('salut')
    onTest(@MessageBody() body: string, @ConnectedSocket() client: Socket) {
        console.log(body);

        client.emit('res', 'AI luat teapa');

        return 'ba';
    }
}
