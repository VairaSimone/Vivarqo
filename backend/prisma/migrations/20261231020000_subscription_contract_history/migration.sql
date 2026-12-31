CREATE TABLE subscription_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  stripe_customer_id VARCHAR(128) NOT NULL,
  stripe_subscription_id VARCHAR(128) NOT NULL UNIQUE,
  stripe_price_id VARCHAR(128),
  billing_interval VARCHAR(12),
  status VARCHAR(32) NOT NULL,
  contract_concluded_at TIMESTAMPTZ(6) NOT NULL,
  current_period_start TIMESTAMPTZ(6),
  current_period_end TIMESTAMPTZ(6),
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  last_stripe_event_created_at TIMESTAMPTZ(6),
  retention_expires_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT subscription_contracts_billing_interval_check
    CHECK (billing_interval IS NULL OR billing_interval IN ('monthly', 'annual'))
);
CREATE INDEX subscription_contracts_user_concluded_idx
  ON subscription_contracts(user_id, contract_concluded_at DESC);
CREATE INDEX subscription_contracts_retention_idx
  ON subscription_contracts(retention_expires_at);
CREATE INDEX subscription_contracts_customer_idx
  ON subscription_contracts(stripe_customer_id);
-- Preserve the currently known Premium contract. Older contracts replaced before
-- this migration cannot be reconstructed if their Stripe IDs are no longer stored.
INSERT INTO subscription_contracts (
  user_id, stripe_customer_id, stripe_subscription_id, stripe_price_id,
  billing_interval, status, contract_concluded_at, current_period_start,
  current_period_end, cancel_at_period_end, last_stripe_event_created_at
)
SELECT
  user_id,
  stripe_customer_id,
  stripe_subscription_id,
  stripe_price_id,
  CASE
    WHEN stripe_price_id = current_setting('vivarqo.premium_annual_price_id', true) THEN 'annual'
    WHEN stripe_price_id IS NOT NULL THEN 'monthly'
    ELSE NULL
  END,
  status,
  created_at,
  current_period_start,
  current_period_end,
  cancel_at_period_end,
  last_stripe_event_created_at
FROM subscriptions
WHERE stripe_customer_id IS NOT NULL
  AND stripe_subscription_id IS NOT NULL;
