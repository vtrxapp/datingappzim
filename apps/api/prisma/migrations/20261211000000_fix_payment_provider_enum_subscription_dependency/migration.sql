-- The previous migration (20261210000000_remove_paynow_provider) migrated
-- PaymentTransaction.provider off the old enum but not Subscription.provider,
-- which also depends on PaymentProviderId. DROP TYPE therefore failed and the
-- whole migration rolled back (Prisma runs each migration in a transaction),
-- so PaymentProviderId still has both MOCK and PAYNOW everywhere this has run,
-- including production -- this migration finishes the job correctly.
BEGIN;

UPDATE "PaymentTransaction" SET "provider" = 'MOCK' WHERE "provider" = 'PAYNOW';
UPDATE "Subscription" SET "provider" = 'MOCK' WHERE "provider" = 'PAYNOW';

CREATE TYPE "PaymentProviderId_new" AS ENUM ('MOCK');

ALTER TABLE "PaymentTransaction" ALTER COLUMN "provider" TYPE "PaymentProviderId_new" USING ("provider"::text::"PaymentProviderId_new");
ALTER TABLE "Subscription" ALTER COLUMN "provider" TYPE "PaymentProviderId_new" USING ("provider"::text::"PaymentProviderId_new");

DROP TYPE "PaymentProviderId";
ALTER TYPE "PaymentProviderId_new" RENAME TO "PaymentProviderId";

COMMIT;
