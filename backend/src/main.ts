import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ALLOWED_ORIGINS, isOriginAllowed } from './constants/origins';

async function bootstrap() {
    const app = await NestFactory.create(AppModule);
    app.enableCors({
        origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    });
    // Platform secrets can silently override fly.toml [env]; this makes the effective list visible in the logs.
    new Logger('Bootstrap').log(
        `Allowed browser origins: ${ALLOWED_ORIGINS === '*' ? '* (any, non-production)' : ALLOWED_ORIGINS.join(', ') || 'none'}`,
    );
    await app.listen(process.env.PORT || 3000, '0.0.0.0');
}
bootstrap();
