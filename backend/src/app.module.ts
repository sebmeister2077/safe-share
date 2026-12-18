import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CspReportModule } from './csp-report/csp-report.module';
import { GatewayModule } from './gateway/gateway.module';

@Module({
    imports: [GatewayModule, CspReportModule],
    controllers: [AppController],
    providers: [AppService],
})
export class AppModule {}
