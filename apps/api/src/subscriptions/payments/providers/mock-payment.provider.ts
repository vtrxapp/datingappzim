import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PaymentTransactionStatus } from 'shared';
import {
  InitiatePaymentInput,
  InitiatePaymentResult,
  PaymentProvider,
  PaymentStatusResult,
} from '../payment-provider.interface';

const AUTO_SETTLE_DELAY_MS = 5000;

/**
 * Local-dev stand-in for a real payment provider. "Approves" the payment a
 * few seconds after initiation (like a person confirming an EcoCash PIN
 * prompt) so the frontend's real polling UX can be exercised without any
 * provider account. The start time travels inside the poll id itself, so
 * settlement needs no stored state and works across restarts and instances.
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  async initiate(_input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const pollId = `${Date.now()}-${randomUUID()}`;
    return {
      status: PaymentTransactionStatus.PENDING,
      providerRef: pollId,
      pollUrl: `mock://poll/${pollId}`,
      instructions: 'Mock payment: this will auto-approve in a few seconds, as if you confirmed on your phone.',
    };
  }

  async checkStatus(pollUrl: string): Promise<PaymentStatusResult> {
    const startedAt = Number(pollUrl.replace('mock://poll/', '').split('-')[0]);
    const settled = Number.isFinite(startedAt) && Date.now() - startedAt >= AUTO_SETTLE_DELAY_MS;
    return { status: settled ? PaymentTransactionStatus.PAID : PaymentTransactionStatus.PENDING };
  }
}
