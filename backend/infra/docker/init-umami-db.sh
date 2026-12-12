#!/bin/sh
set -eu

: "$POSTGRES_HOST"
: "$POSTGRES_PORT"
: "$POSTGRES_ADMIN_USER"
: "$POSTGRES_DATABASE"
: "$DATABASE_BACKUP_USER"
: "$UMAMI_DATABASE_NAME"
: "$UMAMI_DATABASE_USER"
: "$UMAMI_RETENTION_DATABASE_USER"
: "$POSTGRES_ADMIN_PASSWORD_FILE"
: "$UMAMI_DATABASE_PASSWORD_FILE"
: "$UMAMI_RETENTION_DATABASE_PASSWORD_FILE"

for identifier in "$POSTGRES_DATABASE" "$UMAMI_DATABASE_NAME" "$UMAMI_DATABASE_USER" \
  "$UMAMI_RETENTION_DATABASE_USER" "$POSTGRES_ADMIN_USER" "$DATABASE_BACKUP_USER"; do
  case "$identifier" in
    ""|[!A-Za-z_]*|*[!A-Za-z0-9_]*)
      echo "Database names and roles must be simple PostgreSQL identifiers." >&2
      exit 2
      ;;
  esac
done

[ "$UMAMI_DATABASE_NAME" != "$POSTGRES_DATABASE" ] &&
  [ "$UMAMI_DATABASE_USER" != "$POSTGRES_ADMIN_USER" ] &&
  [ "$UMAMI_DATABASE_USER" != "$DATABASE_BACKUP_USER" ] &&
  [ "$UMAMI_RETENTION_DATABASE_USER" != "$UMAMI_DATABASE_USER" ] &&
  [ "$UMAMI_RETENTION_DATABASE_USER" != "$POSTGRES_ADMIN_USER" ] &&
  [ "$UMAMI_RETENTION_DATABASE_USER" != "$DATABASE_BACKUP_USER" ] || {
  echo "Umami and retention must use isolated database roles separate from Vivarqo and backup administration." >&2
  exit 2
}

[ -r "$POSTGRES_ADMIN_PASSWORD_FILE" ] &&
  [ -r "$UMAMI_DATABASE_PASSWORD_FILE" ] &&
  [ -r "$UMAMI_RETENTION_DATABASE_PASSWORD_FILE" ] || {
  echo "A PostgreSQL provisioning secret is unreadable." >&2
  exit 2
}

export PGPASSWORD UMAMI_DATABASE_PASSWORD UMAMI_RETENTION_DATABASE_PASSWORD
PGPASSWORD="$(cat "$POSTGRES_ADMIN_PASSWORD_FILE")"
UMAMI_DATABASE_PASSWORD="$(cat "$UMAMI_DATABASE_PASSWORD_FILE")"
UMAMI_RETENTION_DATABASE_PASSWORD="$(cat "$UMAMI_RETENTION_DATABASE_PASSWORD_FILE")"
[ -n "$PGPASSWORD" ] && [ -n "$UMAMI_DATABASE_PASSWORD" ] &&
  [ -n "$UMAMI_RETENTION_DATABASE_PASSWORD" ] || {
  echo "A PostgreSQL provisioning secret is empty." >&2
  exit 2
}

psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" \
  --username="$POSTGRES_ADMIN_USER" --dbname="$POSTGRES_DATABASE" \
  --set=umami_user="$UMAMI_DATABASE_USER" \
  --set=umami_db="$UMAMI_DATABASE_NAME" \
  --set=backup_user="$DATABASE_BACKUP_USER" \
  --set=retention_user="$UMAMI_RETENTION_DATABASE_USER" <<'SQL'
\getenv umami_password UMAMI_DATABASE_PASSWORD
\getenv retention_password UMAMI_RETENTION_DATABASE_PASSWORD

SELECT format(
  'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  :'umami_user', :'umami_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'umami_user')
\gexec

SELECT format(
  'ALTER ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  :'umami_user', :'umami_password'
)
\gexec

SELECT format(
  'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  :'retention_user', :'retention_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'retention_user')
\gexec

SELECT format(
  'ALTER ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  :'retention_user', :'retention_password'
)
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'umami_db', :'umami_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'umami_db')
\gexec

SELECT format('ALTER DATABASE %I OWNER TO %I', :'umami_db', :'umami_user');
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'umami_db', :'backup_user');
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'umami_db', :'retention_user');
\gexec
GRANT pg_read_all_stats TO :"backup_user";
SQL

# The Umami schema may not exist during first provisioning. This command is
# deliberately safe to run again after Umami migrations; it grants only the
# analytics tables that the version-pinned retention SQL is allowed to prune.
psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" \
  --username="$POSTGRES_ADMIN_USER" --dbname="$UMAMI_DATABASE_NAME" \
  --set=umami_user="$UMAMI_DATABASE_USER" \
  --set=retention_user="$UMAMI_RETENTION_DATABASE_USER" <<'SQL'
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'retention_user')
\gexec

SELECT format('GRANT SELECT, DELETE ON TABLE public.%I TO %I', table_name, :'retention_user')
FROM unnest(ARRAY[
  'website_event', 'event_data', 'session', 'session_link',
  'session_data', 'revenue', 'session_replay', 'session_replay_saved',
  'heatmap_event', 'error_event', 'error_issue', 'error_rate_limit'
]) AS required(table_name)
WHERE to_regclass('public.' || table_name) IS NOT NULL
\gexec
SQL

unset PGPASSWORD UMAMI_DATABASE_PASSWORD UMAMI_RETENTION_DATABASE_PASSWORD
echo "Umami database and least-privilege retention role are ready. Run this again after Umami migrations to grant the current analytics tables."
