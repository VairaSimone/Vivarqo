-- After account erasure, retain only the minimum pseudonymous commercial evidence
-- needed for disputes, accounting records and the defence of legal claims.
ALTER TABLE qr_template_purchases
  DROP CONSTRAINT qr_template_purchases_user_id_fkey;
ALTER TABLE qr_template_purchases
  ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE qr_template_purchases
  ADD CONSTRAINT qr_template_purchases_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE qr_template_purchases
  ADD COLUMN retention_expires_at TIMESTAMPTZ(6);
CREATE INDEX qr_template_purchases_retention_idx
  ON qr_template_purchases(retention_expires_at);

ALTER TABLE terms_acceptances
  DROP CONSTRAINT terms_acceptances_user_id_fkey;
ALTER TABLE terms_acceptances
  ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE terms_acceptances
  ADD CONSTRAINT terms_acceptances_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE terms_acceptances
  ADD COLUMN retention_expires_at TIMESTAMPTZ(6);
CREATE INDEX terms_acceptances_retention_idx
  ON terms_acceptances(retention_expires_at);

ALTER TABLE consumer_withdrawals
  ADD COLUMN retention_expires_at TIMESTAMPTZ(6);
UPDATE consumer_withdrawals
   SET retention_expires_at = submitted_at + INTERVAL '10 years';
ALTER TABLE consumer_withdrawals
  ALTER COLUMN retention_expires_at SET NOT NULL;
CREATE INDEX consumer_withdrawals_retention_idx
  ON consumer_withdrawals(retention_expires_at);
CREATE INDEX consumer_withdrawals_contract_status_idx
  ON consumer_withdrawals(contract_type, contract_reference, status);
