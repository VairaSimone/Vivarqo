-- Species catalogue with scientific/common names and searchable synonyms.
CREATE TABLE "species_catalog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scientific_name" VARCHAR(160) NOT NULL,
  "common_name" VARCHAR(160) NOT NULL,
  "category" VARCHAR(24) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "species_catalog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "species_catalog_category_check" CHECK ("category" IN ('reptiles','birds','fish'))
);
CREATE UNIQUE INDEX "species_catalog_category_scientific_name_key" ON "species_catalog"("category","scientific_name");
CREATE INDEX "species_catalog_category_common_name_idx" ON "species_catalog"("category","common_name");

CREATE TABLE "species_synonyms" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "species_id" UUID NOT NULL,
  "name" CITEXT NOT NULL,
  CONSTRAINT "species_synonyms_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "species_synonyms_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species_catalog"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "species_synonyms_species_name_key" ON "species_synonyms"("species_id","name");
CREATE INDEX "species_synonyms_name_idx" ON "species_synonyms"("name");

INSERT INTO "species_catalog" ("scientific_name","common_name","category") VALUES
 ('Python regius','Pitone reale','reptiles'),
 ('Boa constrictor','Boa constrictor','reptiles'),
 ('Correlophus ciliatus','Geco crestato','reptiles'),
 ('Pogona vitticeps','Drago barbuto','reptiles'),
 ('Pantherophis guttatus','Serpente del grano','reptiles'),
 ('Testudo hermanni','Testuggine di Hermann','reptiles'),
 ('Morelia spilota','Pitone tappeto','reptiles'),
 ('Lampropeltis getula','Serpente reale comune','reptiles'),
 ('Iguana iguana','Iguana verde','reptiles'),
 ('Melopsittacus undulatus','Cocorita','birds'),
 ('Nymphicus hollandicus','Calopsitta','birds'),
 ('Agapornis roseicollis','Inseparabile facciarosa','birds'),
 ('Serinus canaria','Canarino domestico','birds'),
 ('Betta splendens','Pesce combattente','fish'),
 ('Carassius auratus','Pesce rosso','fish'),
 ('Poecilia reticulata','Guppy','fish'),
 ('Paracheirodon innesi','Neon','fish')
ON CONFLICT ("category","scientific_name") DO NOTHING;

INSERT INTO "species_synonyms" ("species_id","name")
SELECT sc."id", syn."name"
FROM (VALUES
 ('Python regius','Ball python','reptiles'),
 ('Python regius','Royal python','reptiles'),
 ('Python regius','Pitone palla','reptiles'),
 ('Boa constrictor','Common boa','reptiles'),
 ('Correlophus ciliatus','Crested gecko','reptiles'),
 ('Pogona vitticeps','Bearded dragon','reptiles'),
 ('Pantherophis guttatus','Corn snake','reptiles'),
 ('Testudo hermanni','Hermann tortoise','reptiles'),
 ('Melopsittacus undulatus','Budgerigar','birds'),
 ('Melopsittacus undulatus','Budgie','birds'),
 ('Nymphicus hollandicus','Cockatiel','birds'),
 ('Agapornis roseicollis','Rosy-faced lovebird','birds'),
 ('Serinus canaria','Atlantic canary','birds'),
 ('Betta splendens','Siamese fighting fish','fish'),
 ('Carassius auratus','Goldfish','fish'),
 ('Poecilia reticulata','Guppy fish','fish'),
 ('Paracheirodon innesi','Neon tetra','fish')
) AS syn("scientific_name","name","category")
JOIN "species_catalog" sc ON sc."scientific_name" = syn."scientific_name" AND sc."category" = syn."category"
ON CONFLICT ("species_id","name") DO NOTHING;

ALTER TABLE "animals"
  ADD COLUMN "species_id" UUID,
  ADD COLUMN "collection_entry_date" DATE,
  ADD COLUMN "origin_type" VARCHAR(24),
  ADD COLUMN "origin_place" VARCHAR(240),
  ADD COLUMN "previous_owner" VARCHAR(160);
ALTER TABLE "animals"
  ADD CONSTRAINT "animals_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species_catalog"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "animals_species_id_idx" ON "animals"("species_id");

UPDATE "animals" a
SET "species_id" = sc."id"
FROM "species_catalog" sc
WHERE a."category" = sc."category"
  AND LOWER(BTRIM(a."species")) = LOWER(sc."scientific_name");

CREATE TABLE "animal_identifiers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "animal_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "identifier_type" VARCHAR(24) NOT NULL,
  "value" CITEXT NOT NULL,
  "note" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "animal_identifiers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "animal_identifiers_animal_id_user_id_fkey" FOREIGN KEY ("animal_id","user_id") REFERENCES "animals"("id","user_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "animal_identifiers_type_check" CHECK ("identifier_type" IN ('internal_code','microchip','ring','cites','individual'))
);
CREATE UNIQUE INDEX "animal_identifiers_user_type_value_key"
  ON "animal_identifiers"("user_id","identifier_type","value")
  WHERE "identifier_type" <> 'cites';
CREATE INDEX "animal_identifiers_animal_type_idx" ON "animal_identifiers"("animal_id","identifier_type");

-- Preserve the existing single-field internal code and legacy category fields.
INSERT INTO "animal_identifiers" ("animal_id","user_id","identifier_type","value")
SELECT "id","user_id",'internal_code',"identifier" FROM "animals" WHERE NULLIF(BTRIM("identifier"),'') IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO "animal_identifiers" ("animal_id","user_id","identifier_type","value")
SELECT "id","user_id",'microchip',NULLIF(BTRIM("domain_profile"->>'microchip'),'')
FROM "animals"
WHERE "category" = 'dogs_cats' AND jsonb_typeof("domain_profile") = 'object'
  AND NULLIF(BTRIM("domain_profile"->>'microchip'),'') IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO "animal_identifiers" ("animal_id","user_id","identifier_type","value")
SELECT bp."animal_id",bp."user_id",
       CASE WHEN bp."ring_type" = 'microchip' THEN 'microchip' ELSE 'ring' END,
       bp."ring_number"
FROM "bird_profiles" bp
WHERE NULLIF(BTRIM(bp."ring_number"),'') IS NOT NULL
ON CONFLICT DO NOTHING;

-- Move the old CITES certificate number into the shared typed identifier table.
INSERT INTO "animal_identifiers" ("animal_id","user_id","identifier_type","value")
SELECT bp."animal_id",bp."user_id",'cites',bp."cites_number"
FROM "bird_profiles" bp
WHERE NULLIF(BTRIM(bp."cites_number"),'') IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE TABLE "animal_measurements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "animal_id" UUID NOT NULL,
  "measurement_type" VARCHAR(32) NOT NULL,
  "value" DECIMAL(12,3) NOT NULL,
  "unit" VARCHAR(8) NOT NULL,
  "measured_at" TIMESTAMPTZ(6) NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "animal_measurements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "animal_measurements_animal_id_fkey" FOREIGN KEY ("animal_id") REFERENCES "animals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "animal_measurements_value_check" CHECK ("value" > 0),
  CONSTRAINT "animal_measurements_type_check" CHECK ("measurement_type" IN ('length','height','wingspan','tail_length','body_length','other')),
  CONSTRAINT "animal_measurements_unit_check" CHECK ("unit" IN ('mm','cm','m'))
);
CREATE INDEX "animal_measurements_animal_type_measured_idx" ON "animal_measurements"("animal_id","measurement_type","measured_at" DESC);

ALTER TABLE "animal_locations"
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT TRUE;

-- Expand the original reptile-only location kinds without dropping existing data.
ALTER TABLE "animal_locations"
  DROP CONSTRAINT IF EXISTS "animal_locations_kind_check";
ALTER TABLE "animal_locations"
  ADD CONSTRAINT "animal_locations_kind_check"
  CHECK ("kind" IN ('room','rack','shelf','container','structure','aviary','cage','aquarium','tank','home','area'));
