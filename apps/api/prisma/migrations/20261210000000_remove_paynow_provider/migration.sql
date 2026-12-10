-- Paynow was never connected to a live account; this just drops the unused enum value.
-- Any pre-existing rows (there shouldn't be any) are remapped to MOCK before the type swap.
BEGIN;

UPDATE "PaymentTransaction" SET "provider" = 'MOCK' WHERE "provider" = 'PAYNOW';

CREATE TYPE "PaymentProviderId_new" AS ENUM ('MOCK');

ALTER TABLE "PaymentTransaction" ALTER COLUMN "provider" TYPE "PaymentProviderId_new" USING ("provider"::text::"PaymentProviderId_new");

DROP TYPE "PaymentProviderId";
ALTER TYPE "PaymentProviderId_new" RENAME TO "PaymentProviderId";

COMMIT;
