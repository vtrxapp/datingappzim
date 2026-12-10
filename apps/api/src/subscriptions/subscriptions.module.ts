import { Module } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module';
import { PAYMENT_PROVIDER } from './payments/payment-provider.interface';
import { MockPaymentProvider } from './payments/providers/mock-payment.provider';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

@Module({
  controllers: [SubscriptionsController],
  providers: [
    {
      provide: PAYMENT_PROVIDER,
      useFactory: (redis: Redis) => new MockPaymentProvider(redis),
      inject: [REDIS_CLIENT],
    },
    SubscriptionsService,
  ],
})
export class SubscriptionsModule {}
