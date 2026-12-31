CREATE TABLE "qr_template_purchases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "template_id" VARCHAR(48) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "checkout_attempt" INTEGER NOT NULL DEFAULT 0,
    "stripe_checkout_session_id" VARCHAR(128),
    "stripe_payment_intent_id" VARCHAR(128),
    "checkout_url" TEXT,
    "amount_total" INTEGER,
    "currency" VARCHAR(3),
    "expires_at" TIMESTAMPTZ(6),
    "unlocked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "qr_template_purchases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "qr_template_purchases_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "qr_template_purchases_status_check"
      CHECK ("status" IN ('pending', 'paid', 'expired', 'failed'))
);
CREATE UNIQUE INDEX "qr_template_purchases_user_template_unique" ON "qr_template_purchases"("user_id", "template_id");
CREATE UNIQUE INDEX "qr_template_purchases_stripe_checkout_session_id_key" ON "qr_template_purchases"("stripe_checkout_session_id");
CREATE UNIQUE INDEX "qr_template_purchases_stripe_payment_intent_id_key" ON "qr_template_purchases"("stripe_payment_intent_id");
CREATE INDEX "qr_template_purchases_user_status_idx" ON "qr_template_purchases"("user_id", "status");
