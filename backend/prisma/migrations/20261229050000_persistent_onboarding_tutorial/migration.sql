-- Persist the introductory tour on the account configuration, not in browser storage.
ALTER TABLE account_configurations
    ADD COLUMN tutorial_status VARCHAR(20) NOT NULL DEFAULT 'not_started',
    ADD COLUMN tutorial_step INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN tutorial_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN tutorial_started_at TIMESTAMPTZ,
    ADD COLUMN tutorial_completed_at TIMESTAMPTZ,
    ADD COLUMN tutorial_skipped_at TIMESTAMPTZ,
    ADD COLUMN tutorial_interrupted_at TIMESTAMPTZ,
    ADD CONSTRAINT account_configurations_tutorial_status_check
        CHECK (tutorial_status IN ('not_started', 'in_progress', 'interrupted', 'skipped', 'completed')),
    ADD CONSTRAINT account_configurations_tutorial_step_check
        CHECK (tutorial_step >= 0),
    ADD CONSTRAINT account_configurations_tutorial_version_check
        CHECK (tutorial_version >= 1);
