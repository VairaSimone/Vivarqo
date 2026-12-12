#!/bin/sh
set -eu

: "$UMAMI_DATABASE_HOST"
: "$UMAMI_DATABASE_PORT"
: "$UMAMI_DATABASE_NAME"
: "$UMAMI_RETENTION_DATABASE_USER"
: "$UMAMI_RETENTION_DATABASE_PASSWORD_FILE"
: "$UMAMI_RETENTION_DAYS"
: "$UMAMI_RETENTION_BATCH_SIZE"
: "$UMAMI_RETENTION_SQL_FILE"

for identifier in "$UMAMI_DATABASE_NAME" "$UMAMI_RETENTION_DATABASE_USER"; do
  case "$identifier" in
    ""|[!A-Za-z_]*|*[!A-Za-z0-9_]*)
      echo "Umami database and retention role must be simple PostgreSQL identifiers." >&2
      exit 2
      ;;
  esac
done
case "$UMAMI_RETENTION_DAYS" in
  ""|*[!0-9]*) echo "UMAMI_RETENTION_DAYS must be an integer." >&2; exit 2 ;;
esac
[ "$UMAMI_RETENTION_DAYS" -ge 30 ] && [ "$UMAMI_RETENTION_DAYS" -le 3650 ] || {
  echo "UMAMI_RETENTION_DAYS must be between 30 and 3650." >&2
  exit 2
}
case "$UMAMI_RETENTION_BATCH_SIZE" in
  ""|*[!0-9]*) echo "UMAMI_RETENTION_BATCH_SIZE must be an integer." >&2; exit 2 ;;
esac
[ "$UMAMI_RETENTION_BATCH_SIZE" -ge 1 ] && [ "$UMAMI_RETENTION_BATCH_SIZE" -le 50000 ] || {
  echo "UMAMI_RETENTION_BATCH_SIZE must be between 1 and 50000." >&2
  exit 2
}
[ -r "$UMAMI_RETENTION_DATABASE_PASSWORD_FILE" ] && [ -r "$UMAMI_RETENTION_SQL_FILE" ] || {
  echo "The Umami retention password or SQL file is missing or unreadable." >&2
  exit 2
}

PGPASSWORD="$(cat "$UMAMI_RETENTION_DATABASE_PASSWORD_FILE")"
PGAPPNAME="vivarqo-umami-retention"
PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30min"
export PGPASSWORD PGAPPNAME PGOPTIONS
[ -n "$PGPASSWORD" ] || {
  echo "The Umami retention database password is empty." >&2
  exit 2
}

schema_state="$(psql --no-psqlrc --set=ON_ERROR_STOP=1 --tuples-only --no-align --quiet \
  --host="$UMAMI_DATABASE_HOST" --port="$UMAMI_DATABASE_PORT" \
  --username="$UMAMI_RETENTION_DATABASE_USER" --dbname="$UMAMI_DATABASE_NAME" <<'SQL'
WITH required(table_name) AS (
  SELECT unnest(ARRAY[
    'website_event', 'event_data', 'session', 'session_link',
    'session_data', 'revenue', 'session_replay', 'session_replay_saved',
    'heatmap_event', 'error_event', 'error_issue', 'error_rate_limit'
  ])
), schema_state AS (
  SELECT
    count(*) FILTER (WHERE to_regclass('public.' || table_name) IS NOT NULL) AS required_count,
    (SELECT count(*) FROM pg_catalog.pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations') AS public_table_count
  FROM required
)
SELECT CASE
  WHEN required_count = 0 AND public_table_count = 0 THEN 'empty'
  WHEN required_count = 12 THEN 'ready'
  ELSE 'partial'
END
FROM schema_state;
SQL
)"
case "$schema_state" in
  empty)
    echo "Umami schema is not initialized; no analytics retention is necessary yet."
    unset PGPASSWORD
    exit 0
    ;;
  ready) ;;
  *)
    echo "Umami analytics schema is incomplete or has drifted; refusing a partial retention run." >&2
    exit 3
    ;;
esac

pass=0
while :; do
  pass=$((pass + 1))
  counts="$(psql --no-psqlrc --set=ON_ERROR_STOP=1 --tuples-only --no-align --quiet \
    --host="$UMAMI_DATABASE_HOST" --port="$UMAMI_DATABASE_PORT" \
    --username="$UMAMI_RETENTION_DATABASE_USER" --dbname="$UMAMI_DATABASE_NAME" \
    --set=retention_days="$UMAMI_RETENTION_DAYS" \
    --set=batch_size="$UMAMI_RETENTION_BATCH_SIZE" \
    --file="$UMAMI_RETENTION_SQL_FILE")"
  deleted="$(printf '%s\n' "$counts" | awk '/^[0-9]+$/ { total += $1 } END { print total + 0 }')"
  case "$deleted" in
    ""|*[!0-9]*) echo "Could not parse Umami retention batch counts." >&2; exit 4 ;;
  esac
  echo "Umami retention pass $pass: deleted $deleted rows (batch size $UMAMI_RETENTION_BATCH_SIZE)."
  [ "$deleted" -eq 0 ] && break
done

unset PGPASSWORD
echo "Umami analytics retention completed: records older than $UMAMI_RETENTION_DAYS days have been removed."
