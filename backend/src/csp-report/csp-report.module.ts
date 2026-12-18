import { Module } from '@nestjs/common';
import { CspReportController } from './csp-report.controller';
import { CspReportService } from './csp-report.service';
import { CSP_DIGEST_SENDER, createDigestSenderFromEnv } from './digest-sender';

@Module({
    controllers: [CspReportController],
    providers: [CspReportService, { provide: CSP_DIGEST_SENDER, useFactory: createDigestSenderFromEnv }],
})
export class CspReportModule {}
