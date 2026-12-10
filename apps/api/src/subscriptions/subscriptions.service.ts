import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PLAN_CONFIG, PaymentProviderId, PaymentTransactionStatus, SubscriptionPlanId, SubscriptionStatus } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import { startOfTodayUtc } from '../common/date.util';
import { PAYMENT_PROVIDER, PaymentProvider } from './payments/payment-provider.interface';

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_PROVIDER) private readonly paymentProvider: PaymentProvider,
  ) {}

  async getMyState(userId: string) {
    const subscription = await this.prisma.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      orderBy: { createdAt: 'desc' },
    });
    const plan = subscription?.plan ?? SubscriptionPlanId.FREE;
    const planConfig = PLAN_CONFIG[plan];

    const todaysMatchCount = await this.prisma.match.count({
      where: { OR: [{ userOneId: userId }, { userTwoId: userId }], introducedAt: { gte: startOfTodayUtc() } },
    });

    return {
      plan,
      status: subscription?.status ?? SubscriptionStatus.ACTIVE,
      expiresAt: subscription?.expiresAt?.toISOString() ?? null,
      dailyIntroductionsRemaining: Math.max(0, planConfig.dailyIntroductions - todaysMatchCount),
    };
  }

  async initiatePremiumUpgrade(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });

    const pendingSubscription = await this.prisma.subscription.findFirst({
      where: { userId, plan: SubscriptionPlanId.PREMIUM, status: SubscriptionStatus.PENDING_PAYMENT },
      include: { paymentTransactions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (pendingSubscription?.paymentTransactions[0]?.pollUrl) {
      const tx = pendingSubscription.paymentTransactions[0];
      return { subscriptionId: pendingSubscription.id, paymentTransactionId: tx.id, pollUrl: tx.pollUrl };
    }

    const planConfig = PLAN_CONFIG[SubscriptionPlanId.PREMIUM];
    const subscription = await this.prisma.subscription.create({
      data: { userId, plan: SubscriptionPlanId.PREMIUM, status: SubscriptionStatus.PENDING_PAYMENT },
    });
    const transaction = await this.prisma.paymentTransaction.create({
      data: {
        subscriptionId: subscription.id,
        provider: PaymentProviderId.MOCK,
        amountUsd: planConfig.priceUsd,
        status: PaymentTransactionStatus.CREATED,
      },
    });

    const result = await this.paymentProvider.initiate({
      reference: transaction.id,
      amountUsd: planConfig.priceUsd,
      description: `${planConfig.label} subscription: Tariro`,
      payerPhone: user.phone,
    });

    const updated = await this.prisma.paymentTransaction.update({
      where: { id: transaction.id },
      data: {
        status: result.status,
        providerRef: result.providerRef,
        pollUrl: result.pollUrl,
        rawPayload: result as unknown as object,
      },
    });

    return {
      subscriptionId: subscription.id,
      paymentTransactionId: updated.id,
      pollUrl: updated.pollUrl,
      instructions: result.instructions,
    };
  }

  async checkPaymentStatus(userId: string, paymentTransactionId: string) {
    const transaction = await this.prisma.paymentTransaction.findUnique({
      where: { id: paymentTransactionId },
      include: { subscription: true },
    });
    if (!transaction || transaction.subscription.userId !== userId) {
      throw new NotFoundException('Payment not found');
    }

    if (transaction.status === PaymentTransactionStatus.PAID || !transaction.pollUrl) {
      return { status: transaction.status };
    }

    const { status } = await this.paymentProvider.checkStatus(transaction.pollUrl);
    await this.prisma.paymentTransaction.update({ where: { id: transaction.id }, data: { status } });

    if (status === PaymentTransactionStatus.PAID) {
      await this.activateSubscription(transaction.subscriptionId);
    }

    return { status };
  }

  private async activateSubscription(subscriptionId: string) {
    const subscription = await this.prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    if (subscription.status === SubscriptionStatus.ACTIVE) return;

    const planConfig = PLAN_CONFIG[subscription.plan];
    const expiresAt = new Date();
    expiresAt.setUTCDate(expiresAt.getUTCDate() + planConfig.billingPeriodDays);

    await this.prisma.$transaction([
      this.prisma.subscription.updateMany({
        where: { userId: subscription.userId, status: SubscriptionStatus.ACTIVE },
        data: { status: SubscriptionStatus.CANCELLED },
      }),
      this.prisma.subscription.update({
        where: { id: subscriptionId },
        data: { status: SubscriptionStatus.ACTIVE, startedAt: new Date(), expiresAt },
      }),
    ]);
  }
}
