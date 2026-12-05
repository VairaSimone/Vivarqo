ALTER TABLE export_jobs
  ALTER COLUMN modules SET DEFAULT ARRAY[
    'animals',
    'feedings',
    'reproduction',
    'aquariums',
    'aviaries',
    'companion',
    'finance',
    'inventory'
  ]::TEXT[];

ALTER TABLE export_jobs
  DROP CONSTRAINT IF EXISTS export_jobs_modules_valid;

ALTER TABLE export_jobs
  ADD CONSTRAINT export_jobs_modules_valid
  CHECK (
    cardinality(modules) BETWEEN 1 AND 8
    AND modules <@ ARRAY[
      'animals',
      'feedings',
      'reproduction',
      'aquariums',
      'aviaries',
      'companion',
      'finance',
      'inventory'
    ]::TEXT[]
  );
