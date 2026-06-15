import { Module } from '@nestjs/common';
import { AbuseControlService } from './abuse-control.service';
import { RoomGateway } from './gateway';

@Module({
    providers: [RoomGateway, AbuseControlService],
})
export class GatewayModule { }
