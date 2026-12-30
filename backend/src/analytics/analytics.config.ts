import { Logger } from '@nestjs/common';
import { POSTHOG_CAPTURE_PATH, POSTHOG_DEFAULT_HOST } from 'src/constants/analytics';

export const ANALYTICS_CONFIG = Symbol('ANALYTICS_CONFIG');

export interface AnalyticsConfig {
    token: string;
    captureUrl: string;
}

/** Returns null (analytics off, nothing counted or sent) when `POSTHOG_PROJECT_TOKEN` is unset or unusable. */
export function createAnalyticsConfigFromEnv(): AnalyticsConfig | null {
    const logger = new Logger('Analytics');
    const token = (process.env.POSTHOG_PROJECT_TOKEN ?? '').trim();
    if (!token) {
        logger.log('POSTHOG_PROJECT_TOKEN not set; analytics disabled');
        return null;
    }
    // Personal API keys (phx_…) can read and change the PostHog account, so they must never be used here.
    if (!/^phc_[\w-]+$/.test(token)) {
        logger.error('POSTHOG_PROJECT_TOKEN is not a project token (phc_…); analytics disabled');
        return null;
    }
    try {
        const captureUrl = new URL(POSTHOG_CAPTURE_PATH, (process.env.POSTHOG_HOST ?? '').trim() || POSTHOG_DEFAULT_HOST);
        logger.log(`Sending hourly totals to ${captureUrl.origin}`);
        return { token, captureUrl: captureUrl.href };
    } catch {
        logger.error('POSTHOG_HOST is not a valid URL; analytics disabled');
        return null;
    }
}
