import { Module } from '@nestjs/common';
import { AnalyticsModule } from 'src/analytics/analytics.module';
import { AbuseControlService } from './abuse-control.service';
import { RoomGateway } from './gateway';

@Module({
    imports: [AnalyticsModule],
    providers: [RoomGateway, AbuseControlService],
})
export class GatewayModule { }
