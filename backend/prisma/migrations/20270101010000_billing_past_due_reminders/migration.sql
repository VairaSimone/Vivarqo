ALTER TABLE "subscriptions"
  ADD COLUMN "past_due_since" TIMESTAMPTZ(6);

-- Keep an existing dunning episode anchored to the last authoritative Stripe event.
UPDATE "subscriptions"
SET "past_due_since" = "last_stripe_event_created_at"
WHERE "status" = 'past_due'
  AND "past_due_since" IS NULL;

CREATE INDEX "subscriptions_past_due_since_idx"
  ON "subscriptions" ("past_due_since")
  WHERE "status" = 'past_due' AND "past_due_since" IS NOT NULL;
