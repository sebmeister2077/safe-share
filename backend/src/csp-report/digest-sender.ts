import { Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { CSP_REPORT_DEFAULT_RECIPIENT } from 'src/constants/cspReport';

export const CSP_DIGEST_SENDER = Symbol('CSP_DIGEST_SENDER');

export interface DigestSender {
    send(subject: string, text: string): Promise<void>;
}

/**
 * SMTP sender configured by `SMTP_URL` (e.g. `smtps://user:pass@smtp.example.com:465`,
 * a Fly secret). Returns null when unset or when `CSP_REPORT_EMAIL_ENABLED=false`;
 * reports are still accepted and the digest is then only logged.
 */
export function createDigestSenderFromEnv(): DigestSender | null {
    const logger = new Logger('CspReports');
    if ((process.env.CSP_REPORT_EMAIL_ENABLED ?? '').trim().toLowerCase() === 'false') {
        logger.log('CSP digest email disabled by CSP_REPORT_EMAIL_ENABLED=false; digests will be logged instead');
        return null;
    }
    const smtpUrl = (process.env.SMTP_URL ?? '').trim();
    if (!smtpUrl) {
        logger.log('SMTP_URL not set; CSP digests will be logged instead of emailed');
        return null;
    }
    const to = (process.env.CSP_REPORT_EMAIL_TO ?? '').trim() || CSP_REPORT_DEFAULT_RECIPIENT;
    const from = (process.env.SMTP_FROM ?? '').trim() || to;
    let transport: ReturnType<typeof createTransport>;
    try {
        transport = createTransport(smtpUrl);
    } catch {
        // The URL holds the SMTP password; never echo it or the parser's message.
        logger.error('SMTP_URL is invalid; CSP digests will only be logged');
        return null;
    }
    return {
        async send(subject, text) {
            await transport.sendMail({ from, to, subject, text });
        },
    };
}
