#!/bin/sh
set -eu

: "${POSTGRES_HOST:?POSTGRES_HOST is required}"
: "${POSTGRES_PORT:?POSTGRES_PORT is required}"
: "${POSTGRES_ADMIN_USER:?POSTGRES_ADMIN_USER is required}"
: "${POSTGRES_DATABASE:?POSTGRES_DATABASE is required}"
: "${DATABASE_BACKUP_USER:?DATABASE_BACKUP_USER is required}"
: "${UMAMI_DATABASE_NAME:?UMAMI_DATABASE_NAME is required}"
: "${UMAMI_DATABASE_USER:?UMAMI_DATABASE_USER is required}"
: "${POSTGRES_ADMIN_PASSWORD_FILE:?POSTGRES_ADMIN_PASSWORD_FILE is required}"
: "${UMAMI_DATABASE_PASSWORD_FILE:?UMAMI_DATABASE_PASSWORD_FILE is required}"

for identifier in "$POSTGRES_DATABASE" "$UMAMI_DATABASE_NAME" "$UMAMI_DATABASE_USER" "$POSTGRES_ADMIN_USER" "$DATABASE_BACKUP_USER"; do
  case "$identifier" in
    ""|[!A-Za-z_]*|*[!A-Za-z0-9_]*)
      echo "Database names and roles must be simple PostgreSQL identifiers." >&2
      exit 2
      ;;
  esac
done
[ "$UMAMI_DATABASE_NAME" != "$POSTGRES_DATABASE" ] &&
  [ "$UMAMI_DATABASE_USER" != "$POSTGRES_ADMIN_USER" ] &&
  [ "$UMAMI_DATABASE_USER" != "$DATABASE_BACKUP_USER" ] || {
  echo "Umami must use a separate database and a dedicated non-admin login role." >&2
  exit 2
}
[ -r "$POSTGRES_ADMIN_PASSWORD_FILE" ] && [ -r "$UMAMI_DATABASE_PASSWORD_FILE" ] || {
  echo "A PostgreSQL provisioning secret is unreadable." >&2
  exit 2
}

export PGPASSWORD UMAMI_DATABASE_PASSWORD
PGPASSWORD="$(cat "$POSTGRES_ADMIN_PASSWORD_FILE")"
UMAMI_DATABASE_PASSWORD="$(cat "$UMAMI_DATABASE_PASSWORD_FILE")"
[ -n "$PGPASSWORD" ] && [ -n "$UMAMI_DATABASE_PASSWORD" ] || {
  echo "A PostgreSQL provisioning secret is empty." >&2
  exit 2
}

psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" \
  --username="$POSTGRES_ADMIN_USER" --dbname="$POSTGRES_DATABASE" \
  --set=umami_user="$UMAMI_DATABASE_USER" \
  --set=umami_db="$UMAMI_DATABASE_NAME" \
  --set=backup_user="$DATABASE_BACKUP_USER" <<'SQL'
\getenv umami_password UMAMI_DATABASE_PASSWORD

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

SELECT format('CREATE DATABASE %I OWNER %I', :'umami_db', :'umami_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'umami_db')
\gexec

SELECT format('ALTER DATABASE %I OWNER TO %I', :'umami_db', :'umami_user');
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'umami_db', :'backup_user');
\gexec
GRANT pg_read_all_stats TO :"backup_user";
SQL

unset PGPASSWORD UMAMI_DATABASE_PASSWORD
echo "Umami PostgreSQL role and isolated database are ready."
