CREATE TABLE "aquarium_feeding_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "aquarium_id" UUID NOT NULL,
  "population_id" UUID,
  "performed_at" TIMESTAMPTZ(6) NOT NULL,
  "feed_type" VARCHAR(120) NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unit" VARCHAR(16) NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "aquarium_feeding_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "aquarium_feeding_records_quantity_positive" CHECK ("quantity" > 0)
);

ALTER TABLE "aquarium_feeding_records"
  ADD CONSTRAINT "aquarium_feeding_records_aquarium_id_fkey"
  FOREIGN KEY ("aquarium_id") REFERENCES "aquariums"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "aquarium_feeding_records"
  ADD CONSTRAINT "aquarium_feeding_records_population_id_fkey"
  FOREIGN KEY ("population_id") REFERENCES "aquarium_populations"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "aquarium_feeding_records_aquarium_performed_idx"
  ON "aquarium_feeding_records" ("aquarium_id", "performed_at" DESC);
CREATE INDEX "aquarium_feeding_records_population_performed_idx"
  ON "aquarium_feeding_records" ("population_id", "performed_at" DESC);

CREATE TABLE "aquarium_fry_batches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "aquarium_id" UUID NOT NULL,
  "reproduction_id" UUID NOT NULL,
  "name" VARCHAR(120),
  "species_key" VARCHAR(180) NOT NULL,
  "common_name" VARCHAR(160),
  "hatched_at" TIMESTAMPTZ(6) NOT NULL,
  "initial_count" INTEGER NOT NULL,
  "current_count" INTEGER NOT NULL,
  "lost_count" INTEGER NOT NULL DEFAULT 0,
  "converted_count" INTEGER NOT NULL DEFAULT 0,
  "stage" VARCHAR(24) NOT NULL DEFAULT 'larvae',
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "aquarium_fry_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "aquarium_fry_batches_reproduction_id_key" UNIQUE ("reproduction_id"),
  CONSTRAINT "aquarium_fry_batches_counts_valid" CHECK (
    "initial_count" > 0 AND "current_count" >= 0 AND "lost_count" >= 0 AND "converted_count" >= 0
    AND "initial_count" = "current_count" + "lost_count" + "converted_count"
  )
);

ALTER TABLE "aquarium_fry_batches"
  ADD CONSTRAINT "aquarium_fry_batches_aquarium_id_fkey"
  FOREIGN KEY ("aquarium_id") REFERENCES "aquariums"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "aquarium_fry_batches"
  ADD CONSTRAINT "aquarium_fry_batches_reproduction_id_fkey"
  FOREIGN KEY ("reproduction_id") REFERENCES "aquarium_reproductions"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "aquarium_fry_batches_aquarium_hatched_idx"
  ON "aquarium_fry_batches" ("aquarium_id", "hatched_at" DESC);
CREATE INDEX "aquarium_fry_batches_aquarium_stage_idx"
  ON "aquarium_fry_batches" ("aquarium_id", "stage");

CREATE TABLE "aquarium_fry_observations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batch_id" UUID NOT NULL,
  "recorded_at" TIMESTAMPTZ(6) NOT NULL,
  "average_length_mm" DECIMAL(10,2),
  "average_weight_g" DECIMAL(10,3),
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "aquarium_fry_observations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "aquarium_fry_observations_measurement_required" CHECK (
    "average_length_mm" IS NOT NULL OR "average_weight_g" IS NOT NULL
  ),
  CONSTRAINT "aquarium_fry_observations_length_positive" CHECK (
    "average_length_mm" IS NULL OR "average_length_mm" > 0
  ),
  CONSTRAINT "aquarium_fry_observations_weight_positive" CHECK (
    "average_weight_g" IS NULL OR "average_weight_g" > 0
  )
);
ALTER TABLE "aquarium_fry_observations"
  ADD CONSTRAINT "aquarium_fry_observations_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "aquarium_fry_batches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "aquarium_fry_observations_batch_recorded_idx"
  ON "aquarium_fry_observations" ("batch_id", "recorded_at" DESC);

CREATE TABLE "aquarium_fry_losses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batch_id" UUID NOT NULL,
  "lost_at" TIMESTAMPTZ(6) NOT NULL,
  "count" INTEGER NOT NULL,
  "reason" VARCHAR(240),
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "aquarium_fry_losses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "aquarium_fry_losses_count_positive" CHECK ("count" > 0)
);
ALTER TABLE "aquarium_fry_losses"
  ADD CONSTRAINT "aquarium_fry_losses_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "aquarium_fry_batches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "aquarium_fry_losses_batch_lost_idx"
  ON "aquarium_fry_losses" ("batch_id", "lost_at" DESC);

CREATE TABLE "aquarium_fry_individuals" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "batch_id" UUID NOT NULL,
  "animal_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "aquarium_fry_individuals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "aquarium_fry_individuals_animal_id_key" UNIQUE ("animal_id"),
  CONSTRAINT "aquarium_fry_individuals_batch_animal_key" UNIQUE ("batch_id", "animal_id")
);
ALTER TABLE "aquarium_fry_individuals"
  ADD CONSTRAINT "aquarium_fry_individuals_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "aquarium_fry_batches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "aquarium_fry_individuals"
  ADD CONSTRAINT "aquarium_fry_individuals_animal_id_fkey"
  FOREIGN KEY ("animal_id") REFERENCES "animals"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "aquarium_fry_individuals_batch_created_idx"
  ON "aquarium_fry_individuals" ("batch_id", "created_at" DESC);
