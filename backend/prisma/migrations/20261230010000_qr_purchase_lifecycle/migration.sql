ALTER TABLE qr_template_purchases
  DROP CONSTRAINT qr_template_purchases_status_check;

ALTER TABLE qr_template_purchases
  ADD CONSTRAINT qr_template_purchases_status_check
  CHECK (status IN ('creating', 'pending', 'paid', 'expired', 'failed', 'refunded', 'disputed', 'dispute_lost'));

ALTER TABLE qr_template_purchases
  ADD COLUMN checkout_return_path VARCHAR(180);

DROP INDEX IF EXISTS qr_template_purchases_user_template_unique;

-- Keep one active purchase per account/template while allowing a new purchase
-- after a full refund. Disputed purchases remain reserved until their outcome.
CREATE UNIQUE INDEX qr_template_purchases_user_template_unique
  ON qr_template_purchases(user_id, template_id)
  WHERE status = 'creating'
     OR status = 'pending'
     OR status = 'paid'
     OR status = 'disputed'
     OR status = 'dispute_lost';

CREATE INDEX qr_template_purchases_user_template_created_idx
  ON qr_template_purchases(user_id, template_id, created_at DESC);
