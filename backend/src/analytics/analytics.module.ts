import { Module } from '@nestjs/common';
import { ANALYTICS_CONFIG, createAnalyticsConfigFromEnv } from './analytics.config';
import { AnalyticsService } from './analytics.service';

@Module({
    providers: [AnalyticsService, { provide: ANALYTICS_CONFIG, useFactory: createAnalyticsConfigFromEnv }],
    exports: [AnalyticsService],
})
export class AnalyticsModule {}
