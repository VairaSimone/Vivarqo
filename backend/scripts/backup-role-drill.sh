#!/usr/bin/env bash
set -Eeuo pipefail

: "${PGHOST:?PGHOST is required}"
: "${PGPORT:?PGPORT is required}"
: "${PGUSER:?PGUSER must be the PostgreSQL administrator in this CI-only drill}"
: "${PGPASSWORD:?PGPASSWORD is required}"
: "${DATABASE_NAME:?DATABASE_NAME is required}"

app_role="vivarqo_backup_drill_app"
backup_role="vivarqo_backup_drill_reader"
restore_db="vivarqo_backup_drill_restore"
umami_role="vivarqo_backup_drill_umami"
umami_retention_role="vivarqo_backup_drill_umami_retention"
umami_db="vivarqo_backup_drill_umami_db"
umami_restore_db="vivarqo_backup_drill_umami_restore"
probe_table="vivarqo_backup_rls_probe"
umami_probe_table="umami_backup_read_probe"
temporary="$(mktemp -d)"
archive="$temporary/vivarqo-backup-role-drill.dump"
umami_archive="$temporary/umami-backup-role-drill.dump"
app_password_file="$temporary/app-password"
backup_password_file="$temporary/backup-password"
umami_password_file="$temporary/umami-password"
umami_retention_password_file="$temporary/umami-retention-password"
admin_password_file="$temporary/admin-password"
cleanup() {
  psql --no-psqlrc --set=ON_ERROR_STOP=1 --username "$PGUSER" --dbname "$DATABASE_NAME" \
    --command "DROP TABLE IF EXISTS public.$probe_table" >/dev/null 2>&1 || true
  dropdb --if-exists --username "$PGUSER" "$restore_db" >/dev/null 2>&1 || true
  dropdb --if-exists --username "$PGUSER" "$umami_restore_db" >/dev/null 2>&1 || true
  dropdb --if-exists --username "$PGUSER" "$umami_db" >/dev/null 2>&1 || true
  psql --no-psqlrc --set=ON_ERROR_STOP=1 --username "$PGUSER" --dbname "$DATABASE_NAME" \
    --command "DROP ROLE IF EXISTS $umami_retention_role" >/dev/null 2>&1 || true
  psql --no-psqlrc --set=ON_ERROR_STOP=1 --username "$PGUSER" --dbname "$DATABASE_NAME" \
    --command "DROP ROLE IF EXISTS $umami_role" >/dev/null 2>&1 || true
  rm -rf "$temporary"
}
trap cleanup EXIT

printf '%s\n' 'ci-only-app-role-password-2026' > "$app_password_file"
printf '%s\n' 'ci-only-backup-role-password-2026' > "$backup_password_file"
printf '%s\n' "$PGPASSWORD" > "$admin_password_file"
printf '%s\n' 'ci-only-umami-role-password-2026' > "$umami_password_file"
printf '%s\n' 'ci-only-umami-retention-password-2026' > "$umami_retention_password_file"
chmod 600 "$app_password_file" "$backup_password_file" "$admin_password_file" "$umami_password_file" "$umami_retention_password_file"

POSTGRES_USER="$PGUSER" \
POSTGRES_DB="$DATABASE_NAME" \
DATABASE_USER="$app_role" \
DATABASE_PASSWORD_FILE="$app_password_file" \
DATABASE_BACKUP_USER="$backup_role" \
DATABASE_BACKUP_PASSWORD_FILE="$backup_password_file" \
  bash backend/infra/docker/init-app-role.sh

POSTGRES_HOST="$PGHOST" \
POSTGRES_PORT="$PGPORT" \
POSTGRES_ADMIN_USER="$PGUSER" \
POSTGRES_DATABASE="$DATABASE_NAME" \
DATABASE_BACKUP_USER="$backup_role" \
UMAMI_DATABASE_NAME="$umami_db" \
UMAMI_DATABASE_USER="$umami_role" \
UMAMI_RETENTION_DATABASE_USER="$umami_retention_role" \
POSTGRES_ADMIN_PASSWORD_FILE="$admin_password_file" \
UMAMI_DATABASE_PASSWORD_FILE="$umami_password_file" \
UMAMI_RETENTION_DATABASE_PASSWORD_FILE="$umami_retention_password_file" \
  sh backend/infra/docker/init-umami-db.sh

PGHOST="$PGHOST" PGPORT="$PGPORT" \
UMAMI_TEST_DATABASE="$umami_db" \
UMAMI_TEST_OWNER_USER="$umami_role" \
UMAMI_TEST_OWNER_PASSWORD_FILE="$umami_password_file" \
UMAMI_TEST_RETENTION_USER="$umami_retention_role" \
UMAMI_TEST_RETENTION_PASSWORD_FILE="$umami_retention_password_file" \
  bash backend/scripts/umami-retention-drill.sh

psql --no-psqlrc --set=ON_ERROR_STOP=1 --username "$PGUSER" --dbname "$umami_db" \
  --command "CREATE TABLE public.$umami_probe_table (id integer PRIMARY KEY, payload text NOT NULL); INSERT INTO public.$umami_probe_table VALUES (1, 'umami-backup-probe')"

umami_size="$(PGPASSWORD="$(cat "$backup_password_file")" psql --no-psqlrc --tuples-only --no-align \
  --username "$backup_role" --dbname "$DATABASE_NAME" \
  --command "SELECT pg_database_size('$umami_db')")"
[[ "$umami_size" =~ ^[0-9]+$ && "$umami_size" -gt 0 ]] || {
  echo "Backup role could not inspect Umami database size: $umami_size" >&2
  exit 1
}
PGPASSWORD="$(cat "$backup_password_file")" pg_dump \
  --host="$PGHOST" --port="$PGPORT" --username="$backup_role" \
  --dbname="$umami_db" --format=custom --no-owner --no-acl --file="$umami_archive"
pg_restore --list "$umami_archive" >/dev/null

createdb --username "$PGUSER" --owner "$umami_role" "$umami_restore_db"
PGPASSWORD="$(cat "$umami_password_file")" pg_restore --exit-on-error \
  --host="$PGHOST" --port="$PGPORT" --username="$umami_role" \
  --dbname="$umami_restore_db" --no-owner --no-acl "$umami_archive"
restored_umami_rows="$(PGPASSWORD="$(cat "$umami_password_file")" psql --no-psqlrc --tuples-only --no-align \
  --host="$PGHOST" --port="$PGPORT" --username="$umami_role" --dbname="$umami_restore_db" \
  --command "SELECT count(*) FROM public.$umami_probe_table")"
[[ "$restored_umami_rows" == "1" ]] || {
  echo "Umami database restore did not contain its probe row." >&2
  exit 1
}

psql --no-psqlrc --set=ON_ERROR_STOP=1 --username "$PGUSER" --dbname "$DATABASE_NAME" <<SQL
DROP TABLE IF EXISTS public.$probe_table;
CREATE TABLE public.$probe_table (
  id integer PRIMARY KEY,
  payload text NOT NULL
);
INSERT INTO public.$probe_table (id, payload) VALUES (1, 'visible-to-app'), (2, 'backup-only');
ALTER TABLE public.$probe_table ENABLE ROW LEVEL SECURITY;
CREATE POLICY vivarqo_backup_probe_app_policy ON public.$probe_table
  FOR SELECT TO $app_role USING (id = 1);
SQL

app_rows="$(PGPASSWORD="$(cat "$app_password_file")" psql --no-psqlrc --tuples-only --no-align \
  --username "$app_role" --dbname "$DATABASE_NAME" \
  --command "SELECT count(*) FROM public.$probe_table")"
backup_rows="$(PGPASSWORD="$(cat "$backup_password_file")" psql --no-psqlrc --tuples-only --no-align \
  --username "$backup_role" --dbname "$DATABASE_NAME" \
  --command "SELECT count(*) FROM public.$probe_table")"

[[ "$app_rows" == "1" ]] || {
  echo "Application role did not respect its RLS policy (expected 1 row, got $app_rows)." >&2
  exit 1
}
[[ "$backup_rows" == "2" ]] || {
  echo "Backup role did not read all rows (expected 2 rows, got $backup_rows)." >&2
  exit 1
}

if PGPASSWORD="$(cat "$backup_password_file")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --username "$backup_role" --dbname "$DATABASE_NAME" \
  --command "INSERT INTO public.$probe_table (id, payload) VALUES (3, 'must-not-write')" >/dev/null 2>&1; then
  echo "Backup role unexpectedly has write privileges." >&2
  exit 1
fi

PGPASSWORD="$(cat "$backup_password_file")" pg_dump \
  --host="$PGHOST" --port="$PGPORT" --username="$backup_role" \
  --dbname="$DATABASE_NAME" --format=custom --no-owner --no-acl --file="$archive"
pg_restore --list "$archive" >/dev/null

createdb --username "$PGUSER" "$restore_db"
pg_restore --exit-on-error --username "$PGUSER" --dbname="$restore_db" \
  --no-owner --no-acl "$archive"
restored_rows="$(psql --no-psqlrc --tuples-only --no-align --username "$PGUSER" \
  --dbname "$restore_db" --command "SELECT count(*) FROM public.$probe_table")"
[[ "$restored_rows" == "2" ]] || {
  echo "Restored backup did not contain all RLS-protected rows (expected 2, got $restored_rows)." >&2
  exit 1
}

role_flags="$(psql --no-psqlrc --tuples-only --no-align --username "$PGUSER" --dbname "$DATABASE_NAME" \
  --command "SELECT (SELECT rolsuper::text || ':' || rolbypassrls::text FROM pg_roles WHERE rolname = '$app_role') || '|' || (SELECT rolsuper::text || ':' || rolbypassrls::text FROM pg_roles WHERE rolname = '$backup_role') || '|' || (SELECT rolsuper::text || ':' || rolbypassrls::text FROM pg_roles WHERE rolname = '$umami_role') || '|' || (SELECT rolsuper::text || ':' || rolbypassrls::text FROM pg_roles WHERE rolname = '$umami_retention_role')")"
[[ "$role_flags" == "false:false|false:true|false:false|false:false" ]] || {
  echo "Unexpected application, backup, Umami or retention role flags: $role_flags" >&2
  exit 1
}

echo "Application RLS, read-only backup access, Umami DB provisioning, analytics dump/restore and 365-day delete-only retention all passed."
