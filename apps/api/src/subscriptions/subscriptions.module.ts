import { Module } from '@nestjs/common';
import { PAYMENT_PROVIDER } from './payments/payment-provider.interface';
import { MockPaymentProvider } from './payments/providers/mock-payment.provider';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

@Module({
  controllers: [SubscriptionsController],
  providers: [
    { provide: PAYMENT_PROVIDER, useClass: MockPaymentProvider },
    SubscriptionsService,
  ],
})
export class SubscriptionsModule {}
