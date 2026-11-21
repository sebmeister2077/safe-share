import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { isOriginAllowed } from './constants/origins';

async function bootstrap() {
    const app = await NestFactory.create(AppModule);
    app.enableCors({
        origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    });
    await app.listen(process.env.PORT || 3000, '0.0.0.0');
}
bootstrap();
