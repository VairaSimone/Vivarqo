ALTER TABLE animal_locations
  ADD COLUMN IF NOT EXISTS environment_profile JSONB;
