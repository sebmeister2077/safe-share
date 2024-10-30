import { Module } from '@nestjs/common';
import { RoomGateway } from './gateway';

@Module({
    providers: [RoomGateway],
})
export class GatewayModule { }
