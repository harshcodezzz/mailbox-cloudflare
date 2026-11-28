-- Migration: Add onboarding and TOTP recovery fields to User.
ALTER TABLE "User" ADD COLUMN "needsOnboarding" BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE "User" ADD COLUMN "recoveryEmail" TEXT;
ALTER TABLE "User" ADD COLUMN "recoveryTotpSecret" TEXT;

-- Admin and Super Admin accounts do not require onboarding.
UPDATE "User" SET "needsOnboarding" = 0 WHERE "role" IN ('ADMIN', 'SUPER_ADMIN');
