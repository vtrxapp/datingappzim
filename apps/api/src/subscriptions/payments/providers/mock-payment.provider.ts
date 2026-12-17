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
const MAX_TRACKED_PAYMENTS = 1000;

/**
 * Local-dev stand-in for a real payment provider. "Approves" the payment a
 * few seconds after initiation (like a person confirming an EcoCash PIN
 * prompt) so the frontend's real polling UX can be exercised without any
 * provider account. Settlement is a pure function of elapsed time, kept in
 * memory: an unknown poll id (e.g. after a restart) simply reads as PENDING,
 * exactly as it did when this lived in Redis without persistence.
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  private readonly initiatedAt = new Map<string, number>();

  async initiate(_input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const pollId = randomUUID();
    if (this.initiatedAt.size >= MAX_TRACKED_PAYMENTS) {
      const oldest = this.initiatedAt.keys().next().value;
      if (oldest !== undefined) this.initiatedAt.delete(oldest);
    }
    this.initiatedAt.set(pollId, Date.now());

    return {
      status: PaymentTransactionStatus.PENDING,
      providerRef: pollId,
      pollUrl: `mock://poll/${pollId}`,
      instructions: 'Mock payment: this will auto-approve in a few seconds, as if you confirmed on your phone.',
    };
  }

  async checkStatus(pollUrl: string): Promise<PaymentStatusResult> {
    const startedAt = this.initiatedAt.get(pollUrl.replace('mock://poll/', ''));
    const settled = startedAt !== undefined && Date.now() - startedAt >= AUTO_SETTLE_DELAY_MS;
    return { status: settled ? PaymentTransactionStatus.PAID : PaymentTransactionStatus.PENDING };
  }
}
