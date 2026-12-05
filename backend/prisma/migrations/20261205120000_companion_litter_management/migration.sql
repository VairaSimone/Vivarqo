CREATE TABLE "companion_litters" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "reproduction_id" UUID NOT NULL,
  "born_at" DATE NOT NULL,
  "total_born" INTEGER NOT NULL,
  "live_born" INTEGER NOT NULL,
  "stillborn" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "companion_litters_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "companion_litters_reproduction_id_key" UNIQUE ("reproduction_id"),
  CONSTRAINT "companion_litters_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "companion_litters_reproduction_id_fkey"
    FOREIGN KEY ("reproduction_id") REFERENCES "companion_reproductions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "companion_litters_counts_valid" CHECK (
    "total_born" BETWEEN 0 AND 100
    AND "live_born" BETWEEN 0 AND 100
    AND "stillborn" BETWEEN 0 AND 100
    AND "live_born" + "stillborn" <= "total_born"
  )
);
CREATE INDEX "companion_litters_user_born_idx"
  ON "companion_litters" ("user_id", "born_at" DESC);

CREATE TABLE "companion_litter_puppies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "litter_id" UUID NOT NULL,
  "animal_id" UUID,
  "ordinal" INTEGER NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "sex" VARCHAR(12) NOT NULL DEFAULT 'unknown',
  "coat" VARCHAR(120),
  "stage" VARCHAR(24) NOT NULL DEFAULT 'neonatal',
  "status" VARCHAR(16) NOT NULL DEFAULT 'active',
  "birth_weight_g" DECIMAL(10,2),
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "companion_litter_puppies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "companion_litter_puppies_litter_id_fkey"
    FOREIGN KEY ("litter_id") REFERENCES "companion_litters"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "companion_litter_puppies_animal_id_fkey"
    FOREIGN KEY ("animal_id") REFERENCES "animals"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "companion_litter_puppies_litter_ordinal_key" UNIQUE ("litter_id", "ordinal"),
  CONSTRAINT "companion_litter_puppies_animal_id_key" UNIQUE ("animal_id"),
  CONSTRAINT "companion_litter_puppies_ordinal_positive" CHECK ("ordinal" > 0),
  CONSTRAINT "companion_litter_puppies_sex_check" CHECK ("sex" IN ('unknown','male','female')),
  CONSTRAINT "companion_litter_puppies_stage_check" CHECK ("stage" IN ('neonatal','transitional','socialization','weaning','juvenile','ready')),
  CONSTRAINT "companion_litter_puppies_status_check" CHECK ("status" IN ('active','deceased','placed')),
  CONSTRAINT "companion_litter_puppies_birth_weight_positive" CHECK ("birth_weight_g" IS NULL OR "birth_weight_g" > 0)
);
CREATE INDEX "companion_litter_puppies_litter_status_ordinal_idx"
  ON "companion_litter_puppies" ("litter_id", "status", "ordinal");

CREATE TABLE "companion_puppy_weights" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "puppy_id" UUID NOT NULL,
  "measured_at" TIMESTAMPTZ(6) NOT NULL,
  "weight_g" DECIMAL(10,2) NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "companion_puppy_weights_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "companion_puppy_weights_puppy_id_fkey"
    FOREIGN KEY ("puppy_id") REFERENCES "companion_litter_puppies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "companion_puppy_weights_weight_positive" CHECK ("weight_g" > 0)
);
CREATE INDEX "companion_puppy_weights_puppy_measured_idx"
  ON "companion_puppy_weights" ("puppy_id", "measured_at" DESC);

CREATE TABLE "companion_puppy_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "puppy_id" UUID NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "kind" VARCHAR(24) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "provider" VARCHAR(160),
  "details" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "companion_puppy_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "companion_puppy_events_puppy_id_fkey"
    FOREIGN KEY ("puppy_id") REFERENCES "companion_litter_puppies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "companion_puppy_events_kind_check" CHECK (
    "kind" IN ('feeding','weaning','vet_visit','vaccination','deworming','socialization','behavior','milestone','other')
  )
);
CREATE INDEX "companion_puppy_events_puppy_occurred_idx"
  ON "companion_puppy_events" ("puppy_id", "occurred_at" DESC);

INSERT INTO "companion_litters" (
  "user_id", "reproduction_id", "born_at", "total_born", "live_born", "stillborn"
)
SELECT "user_id", "id", "delivered_at", "total_born", "live_born", COALESCE("stillborn", 0)
FROM "companion_reproductions"
WHERE "status" = 'delivered'
  AND "delivered_at" IS NOT NULL
  AND "total_born" IS NOT NULL
  AND "live_born" IS NOT NULL
ON CONFLICT ("reproduction_id") DO NOTHING;

INSERT INTO "companion_litter_puppies" ("litter_id", "ordinal", "name")
SELECT l."id", n.ordinal, (CASE WHEN u."locale" = 'en' THEN 'Puppy ' ELSE 'Cucciolo ' END) || LPAD(n.ordinal::text, 2, '0')
FROM "companion_litters" l
JOIN "users" u ON u."id" = l."user_id"
CROSS JOIN LATERAL generate_series(1, l."live_born") AS n(ordinal)
ON CONFLICT ("litter_id", "ordinal") DO NOTHING;
