ALTER TABLE notification_preferences
    ALTER COLUMN push_enabled SET DEFAULT TRUE,
    ALTER COLUMN email_enabled SET DEFAULT TRUE,
    ALTER COLUMN email_enabled_at SET DEFAULT NOW(),
    ALTER COLUMN service_email_enabled SET DEFAULT TRUE;

-- Migrate only untouched preference rows created with the previous all-off
-- defaults. A row changed by the user gets a newer updated_at timestamp and
-- keeps its explicit choices, including opt-outs.
UPDATE notification_preferences
SET
    push_enabled = TRUE,
    email_enabled = TRUE,
    email_enabled_at = CURRENT_TIMESTAMP,
    service_email_enabled = TRUE,
    updated_at = CURRENT_TIMESTAMP
WHERE created_at = updated_at
  AND in_app_enabled = TRUE
  AND push_enabled = FALSE
  AND email_enabled = FALSE
  AND email_enabled_at IS NULL
  AND service_email_enabled = FALSE
  AND reminder_mode = 'digest'
  AND categories = '{}'::jsonb
  AND quiet_hours_start IS NULL
  AND quiet_hours_end IS NULL;

-- Existing active accounts without a preferences row have never made a
-- channel choice. Give them the same defaults as new registrations.
INSERT INTO notification_preferences (user_id)
SELECT id
FROM users
WHERE deleted_at IS NULL
  AND account_status = 'active'
ON CONFLICT (user_id) DO NOTHING;
