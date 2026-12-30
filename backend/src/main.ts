import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { CSP_REPORT_CONTENT_TYPES, CSP_REPORT_LIMITS } from './constants/cspReport';
import { ALLOWED_ORIGINS, isOriginAllowed } from './constants/origins';

async function bootstrap() {
    // The only HTTP body the API accepts is a CSP report, so a single small JSON parser covers it.
    const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
    app.useBodyParser('json', { type: CSP_REPORT_CONTENT_TYPES, limit: CSP_REPORT_LIMITS.maxBodyBytes });
    // Malformed or oversized bodies on the public report endpoint get a bare status code. Nest would
    // otherwise log each one with a stack trace (and a snippet of the body), which invites log flooding.
    app.use((err: { type?: unknown; status?: unknown }, _req: Request, res: Response, next: NextFunction) => {
        const status = typeof err?.status === 'number' ? err.status : 0;
        if (typeof err?.type === 'string' && status >= 400 && status < 500) res.status(status).end();
        else next(err);
    });
    app.enableCors({
        origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    });
    // Lets the last analytics totals go out when a deploy stops the process.
    app.enableShutdownHooks();
    // Platform secrets can silently override fly.toml [env]; this makes the effective list visible in the logs.
    new Logger('Bootstrap').log(
        `Allowed browser origins: ${ALLOWED_ORIGINS === '*' ? '* (any, non-production)' : ALLOWED_ORIGINS.join(', ') || 'none'}`,
    );
    await app.listen(process.env.PORT || 3000, '0.0.0.0');
}
bootstrap();
