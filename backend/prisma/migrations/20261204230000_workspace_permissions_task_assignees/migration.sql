ALTER TABLE "workspace_memberships"
  ADD COLUMN "permissions" JSONB;

ALTER TABLE "tasks"
  ADD COLUMN "assigned_to_user_id" UUID;

ALTER TABLE "tasks"
  ADD CONSTRAINT "tasks_assigned_to_user_id_fkey"
  FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "tasks_assignee_status_due_idx"
  ON "tasks" ("assigned_to_user_id", "status", "due_at");
