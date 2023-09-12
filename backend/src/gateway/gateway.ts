import { MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';

@WebSocketGateway({
    cors: {
        origin: 'http://localhost:5173',
    },
})
export class MyGateway {
    @SubscribeMessage('test')
    onTest(@MessageBody() body: any) {
        console.log('🚀 ~ file: gateway.ts:13 ~ MyGateway ~ onTest ~ body:', body);
    }
}
