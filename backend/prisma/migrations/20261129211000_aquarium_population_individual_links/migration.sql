CREATE TABLE IF NOT EXISTS aquarium_population_individuals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  population_id uuid NOT NULL REFERENCES aquarium_populations(id) ON DELETE RESTRICT,
  animal_id uuid NOT NULL UNIQUE REFERENCES animals(id) ON DELETE CASCADE,
  converted_at timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS aquarium_population_individuals_population_converted_idx
  ON aquarium_population_individuals(population_id, converted_at DESC);
