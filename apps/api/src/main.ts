import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { cors: false });

  // Render/Railway (and most PaaS targets) sit behind a reverse proxy; without this,
  // every request's req.ip resolves to the proxy's address, collapsing rate limiting
  // (and anything else IP-based) onto one shared bucket for all users.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  const allowedOrigins = (process.env.CORS_ORIGIN?.split(',') ?? ['http://localhost:3000']).map((origin) =>
    origin.trim(),
  );

  // The web app reaches this API same-origin through its /api/* rewrite, so CORS
  // only matters for direct calls (local tools, previews). Auth is a bearer token
  // the browser never attaches automatically, so there is no ambient credential
  // for a cross-site request to ride on (no cookies, hence no CSRF surface).
  app.enableCors({ origin: allowedOrigins });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.setGlobalPrefix('api');

  // Render (and most PaaS targets) assign the port via PORT and expect the app to
  // bind to it; API_PORT remains as a local-dev override.
  const port = Number(process.env.PORT || process.env.API_PORT || 4000);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`API listening on http://localhost:${port}/api`);
}

bootstrap();
