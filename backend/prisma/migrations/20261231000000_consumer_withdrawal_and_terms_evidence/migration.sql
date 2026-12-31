ALTER TABLE qr_template_purchases
  ADD COLUMN immediate_supply_consent_at TIMESTAMPTZ(6),
  ADD COLUMN immediate_supply_consent_version VARCHAR(40),
  ADD COLUMN immediate_supply_consent_text TEXT,
  ADD COLUMN billing_country CHAR(2);

ALTER TABLE qr_template_purchases
  DROP CONSTRAINT qr_template_purchases_status_check;

ALTER TABLE qr_template_purchases
  ADD CONSTRAINT qr_template_purchases_status_check
  CHECK (status IN ('creating', 'pending', 'paid', 'expired', 'failed', 'refunded', 'disputed', 'dispute_lost', 'withdrawal_requested'));

DROP INDEX IF EXISTS qr_template_purchases_user_template_unique;
CREATE UNIQUE INDEX qr_template_purchases_user_template_unique
  ON qr_template_purchases(user_id, template_id)
  WHERE status = 'creating'
     OR status = 'pending'
     OR status = 'paid'
     OR status = 'disputed'
     OR status = 'dispute_lost'
     OR status = 'withdrawal_requested';

CREATE TABLE terms_acceptances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  terms_version VARCHAR(32) NOT NULL,
  source VARCHAR(32) NOT NULL,
  accepted_at TIMESTAMPTZ(6) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX terms_acceptances_user_accepted_idx ON terms_acceptances(user_id, accepted_at DESC);

INSERT INTO terms_acceptances (user_id, terms_version, source, accepted_at)
SELECT id, terms_version, 'legacy_registration', terms_accepted_at
FROM users
WHERE terms_version IS NOT NULL AND terms_accepted_at IS NOT NULL;

CREATE TABLE consumer_withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  contract_type VARCHAR(32) NOT NULL CHECK (contract_type IN ('qr_template', 'premium_subscription')),
  contract_reference VARCHAR(128) NOT NULL,
  contract_description VARCHAR(240) NOT NULL,
  contract_concluded_at TIMESTAMPTZ(6) NOT NULL,
  requester_name VARCHAR(120) NOT NULL,
  confirmation_email CITEXT NOT NULL,
  declaration_text TEXT NOT NULL,
  submitted_at TIMESTAMPTZ(6) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processing', 'refunded', 'completed', 'rejected')),
  handled_at TIMESTAMPTZ(6),
  handling_note TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX consumer_withdrawals_user_contract_key
  ON consumer_withdrawals(user_id, contract_type, contract_reference);
CREATE INDEX consumer_withdrawals_user_submitted_idx
  ON consumer_withdrawals(user_id, submitted_at DESC);
CREATE INDEX consumer_withdrawals_status_submitted_idx
  ON consumer_withdrawals(status, submitted_at DESC);
