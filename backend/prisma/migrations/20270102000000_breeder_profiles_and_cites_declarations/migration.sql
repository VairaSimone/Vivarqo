CREATE TABLE "breeder_profiles" (
  "user_id" UUID NOT NULL,
  "full_name" VARCHAR(120),
  "tax_code" VARCHAR(16),
  "address" VARCHAR(240),
  "postal_code" VARCHAR(16),
  "city" VARCHAR(120),
  "province" VARCHAR(80),
  "phone" VARCHAR(40),
  "breeder_name" VARCHAR(160),
  "facility_address" VARCHAR(240),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "breeder_profiles_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "breeder_profiles_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "animal_transfers"
ADD COLUMN "cites_declaration" JSONB;
