-- Phase 6: species templates, custom fields and reusable animal tags.
CREATE TABLE species_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('reptiles','fish','birds','dogs_cats')),
  species VARCHAR(160) NOT NULL,
  species_id UUID REFERENCES species_catalog(id) ON DELETE SET NULL,
  defaults JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(defaults) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX species_templates_user_category_species_idx ON species_templates(user_id, category, species);
CREATE TABLE custom_field_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL CHECK (category IN ('reptiles','fish','birds','dogs_cats')),
  species_template_id UUID REFERENCES species_templates(id) ON DELETE SET NULL,
  key VARCHAR(60) NOT NULL,
  label VARCHAR(120) NOT NULL,
  field_type VARCHAR(20) NOT NULL CHECK (field_type IN ('text','number','date','select','multi_select','boolean')),
  options JSONB,
  unit VARCHAR(24),
  is_searchable BOOLEAN NOT NULL DEFAULT TRUE,
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT custom_field_definitions_options_check CHECK (field_type NOT IN ('select','multi_select') OR jsonb_typeof(options) = 'array')
);
CREATE UNIQUE INDEX custom_field_definitions_user_category_key ON custom_field_definitions(user_id, category, key);
CREATE INDEX custom_field_definitions_user_category_sort_idx ON custom_field_definitions(user_id, category, sort_order);
CREATE INDEX custom_field_definitions_template_idx ON custom_field_definitions(species_template_id);
CREATE TABLE animal_custom_field_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  animal_id UUID NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  field_id UUID NOT NULL REFERENCES custom_field_definitions(id) ON DELETE CASCADE,
  value JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT animal_custom_field_values_animal_field_key UNIQUE(animal_id, field_id)
);
CREATE INDEX animal_custom_field_values_user_field_idx ON animal_custom_field_values(user_id, field_id);
CREATE TABLE animal_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(60) NOT NULL,
  slug VARCHAR(60) NOT NULL,
  color VARCHAR(7) NOT NULL DEFAULT '#64748b' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT animal_tags_user_slug_key UNIQUE(user_id, slug)
);
CREATE INDEX animal_tags_user_name_idx ON animal_tags(user_id, name);
CREATE TABLE animal_tag_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  animal_id UUID NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES animal_tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT animal_tag_assignments_animal_tag_key UNIQUE(animal_id, tag_id)
);
CREATE INDEX animal_tag_assignments_user_tag_idx ON animal_tag_assignments(user_id, tag_id);

ALTER TABLE animals
  ADD COLUMN species_template_id UUID REFERENCES species_templates(id) ON DELETE SET NULL;
CREATE INDEX animals_species_template_idx ON animals(species_template_id);
