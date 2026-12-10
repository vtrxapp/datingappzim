import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { cors: false });

  // Render/Railway (and most PaaS targets) sit behind a reverse proxy; without this,
  // every request's req.ip resolves to the proxy's address, collapsing rate limiting
  // (and anything else IP-based) onto one shared bucket for all users.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  const allowedOrigins = (process.env.CORS_ORIGIN?.split(',') ?? ['http://localhost:3000']).map((origin) =>
    origin.trim(),
  );

  app.use(cookieParser());
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  // The auth cookie is SameSite=None in production (see cookies.ts), so browsers attach
  // it to cross-site requests regardless of CORS -- CORS only stops the attacker's script
  // from reading the response, not the request from running. Reject state-changing
  // requests whose Origin doesn't match our own frontend(s) to close that CSRF gap.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) {
      res.status(403).json({ message: 'Origin not allowed' });
      return;
    }
    next();
  });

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
