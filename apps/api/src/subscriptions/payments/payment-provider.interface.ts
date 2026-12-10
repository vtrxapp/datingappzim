import { PaymentTransactionStatus } from 'shared';

export const PAYMENT_PROVIDER = 'PAYMENT_PROVIDER';

export interface InitiatePaymentInput {
  /** Our own PaymentTransaction id, sent back to us via the provider's webhook/reference. */
  reference: string;
  amountUsd: number;
  description: string;
  /** EcoCash-registered mobile number for mobile-money Express Checkout style flows. */
  payerPhone: string;
}

export interface InitiatePaymentResult {
  status: PaymentTransactionStatus;
  providerRef?: string;
  pollUrl?: string;
  /** e.g. "Enter your EcoCash PIN on your phone to approve this payment." */
  instructions?: string;
}

export interface PaymentStatusResult {
  status: PaymentTransactionStatus;
}

/**
 * Provider-agnostic payment gateway abstraction. No real payment provider is
 * wired in yet (mock-only); a real one (e.g. Velocity) can be added as an
 * additional PaymentProvider implementation without touching
 * SubscriptionsService.
 */
export interface PaymentProvider {
  initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult>;
  checkStatus(pollUrl: string): Promise<PaymentStatusResult>;
}
