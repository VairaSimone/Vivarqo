ALTER TABLE "reminder_rules"
  DROP CONSTRAINT IF EXISTS "reminder_rules_category_check";

ALTER TABLE "reminder_rules"
  ADD CONSTRAINT "reminder_rules_category_check"
  CHECK ("category" IN (
    'feeding',
    'weighing',
    'shed_check',
    'cleaning',
    'reproduction',
    'incubation',
    'document',
    'inventory',
    'health',
    'custom'
  ));
