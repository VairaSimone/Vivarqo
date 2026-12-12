#!/usr/bin/env bash
set -Eeuo pipefail

: "$PGHOST"
: "$PGPORT"
: "$UMAMI_TEST_DATABASE"
: "$UMAMI_TEST_OWNER_USER"
: "$UMAMI_TEST_OWNER_PASSWORD_FILE"
: "$UMAMI_TEST_RETENTION_USER"
: "$UMAMI_TEST_RETENTION_PASSWORD_FILE"

root="$(cd "$(dirname "$0")/.." && pwd)"
sql_file="$root/infra/docker/umami-retention.sql"
entrypoint="$root/infra/docker/umami-retention.sh"
[[ -s "$UMAMI_TEST_OWNER_PASSWORD_FILE" && -s "$UMAMI_TEST_RETENTION_PASSWORD_FILE" ]] || {
  echo "Retention drill password files are missing." >&2
  exit 2
}

# A truly empty database is a safe no-op before Umami's first migration.
UMAMI_DATABASE_HOST="$PGHOST" \
UMAMI_DATABASE_PORT="$PGPORT" \
UMAMI_DATABASE_NAME="$UMAMI_TEST_DATABASE" \
UMAMI_RETENTION_DATABASE_USER="$UMAMI_TEST_RETENTION_USER" \
UMAMI_RETENTION_DATABASE_PASSWORD_FILE="$UMAMI_TEST_RETENTION_PASSWORD_FILE" \
UMAMI_RETENTION_DAYS=365 \
UMAMI_RETENTION_BATCH_SIZE=2 \
UMAMI_RETENTION_SQL_FILE="$sql_file" \
  sh "$entrypoint"

# A partially migrated Umami schema must fail closed instead of being treated as empty.
PGPASSWORD="$(cat "$UMAMI_TEST_OWNER_PASSWORD_FILE")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_OWNER_USER" \
  --dbname="$UMAMI_TEST_DATABASE" \
  --command="CREATE TABLE public.retention_partial_probe (id integer PRIMARY KEY)"
if UMAMI_DATABASE_HOST="$PGHOST" \
  UMAMI_DATABASE_PORT="$PGPORT" \
  UMAMI_DATABASE_NAME="$UMAMI_TEST_DATABASE" \
  UMAMI_RETENTION_DATABASE_USER="$UMAMI_TEST_RETENTION_USER" \
  UMAMI_RETENTION_DATABASE_PASSWORD_FILE="$UMAMI_TEST_RETENTION_PASSWORD_FILE" \
  UMAMI_RETENTION_DAYS=365 \
  UMAMI_RETENTION_BATCH_SIZE=2 \
  UMAMI_RETENTION_SQL_FILE="$sql_file" \
  sh "$entrypoint" >/dev/null 2>&1; then
  echo "Partial Umami schema was incorrectly accepted by the retention job." >&2
  exit 1
fi
PGPASSWORD="$(cat "$UMAMI_TEST_OWNER_PASSWORD_FILE")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_OWNER_USER" \
  --dbname="$UMAMI_TEST_DATABASE" \
  --command="DROP TABLE public.retention_partial_probe"

PGPASSWORD="$(cat "$UMAMI_TEST_OWNER_PASSWORD_FILE")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_OWNER_USER" \
  --dbname="$UMAMI_TEST_DATABASE" <<'SQL'
CREATE TABLE public.session (session_id uuid PRIMARY KEY, created_at timestamptz);
CREATE TABLE public.website_event (event_id uuid PRIMARY KEY, website_id uuid NOT NULL, session_id uuid NOT NULL, visit_id uuid NOT NULL, created_at timestamptz);
CREATE TABLE public.event_data (event_data_id uuid PRIMARY KEY, website_id uuid NOT NULL, website_event_id uuid NOT NULL, created_at timestamptz);
CREATE TABLE public.session_data (session_data_id uuid PRIMARY KEY, website_id uuid NOT NULL, session_id uuid NOT NULL, created_at timestamptz);
CREATE TABLE public.session_link (website_id uuid NOT NULL, session_id uuid NOT NULL, distinct_id varchar(50) NOT NULL, created_at timestamptz, PRIMARY KEY (website_id, distinct_id, session_id));
CREATE TABLE public.revenue (revenue_id uuid PRIMARY KEY, website_id uuid NOT NULL, session_id uuid NOT NULL, created_at timestamptz);
CREATE TABLE public.heatmap_event (heatmap_event_id uuid PRIMARY KEY, website_id uuid NOT NULL, session_id uuid NOT NULL, visit_id uuid NOT NULL, created_at timestamptz NOT NULL);
CREATE TABLE public.session_replay (replay_id uuid PRIMARY KEY, website_id uuid NOT NULL, session_id uuid NOT NULL, visit_id uuid NOT NULL, ended_at timestamptz NOT NULL);
CREATE TABLE public.session_replay_saved (saved_replay_id uuid PRIMARY KEY, website_id uuid NOT NULL, visit_id uuid NOT NULL, created_at timestamptz, updated_at timestamptz);
CREATE TABLE public.error_event (event_id uuid NOT NULL, website_id uuid NOT NULL, issue_id uuid NOT NULL, session_id uuid NOT NULL, created_at timestamptz NOT NULL, received_at timestamptz NOT NULL);
CREATE TABLE public.error_issue (issue_id uuid NOT NULL, website_id uuid NOT NULL, created_at timestamptz NOT NULL);
CREATE TABLE public.error_rate_limit (website_id uuid PRIMARY KEY, bucket timestamptz NOT NULL, count integer NOT NULL);

INSERT INTO public.session VALUES
('00000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('00000000-0000-0000-0000-000000000002', now() - interval '10 days');
INSERT INTO public.website_event VALUES
('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', now() - interval '10 days');
INSERT INTO public.event_data VALUES
('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', now() - interval '10 days'),
('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000009', now() - interval '400 days');
INSERT INTO public.session_data VALUES
('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('50000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', now() - interval '10 days');
INSERT INTO public.session_link VALUES
('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'old-distinct-id', now() - interval '400 days'),
('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'new-distinct-id', now() - interval '10 days');
INSERT INTO public.revenue VALUES
('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', now() - interval '10 days');
INSERT INTO public.heatmap_event VALUES
('70000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('70000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', now() - interval '10 days');
INSERT INTO public.session_replay VALUES
('80000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('80000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', now() - interval '10 days');
INSERT INTO public.session_replay_saved VALUES
('81000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', now() - interval '5 days', now() - interval '5 days'),
('81000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', now() - interval '10 days', now() - interval '10 days');
INSERT INTO public.error_issue VALUES
('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', now() - interval '400 days'),
('a1000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', now() - interval '10 days');
INSERT INTO public.error_event VALUES
('a2000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', now() - interval '400 days', now() - interval '400 days'),
('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', now() - interval '10 days', now() - interval '10 days');
INSERT INTO public.error_rate_limit VALUES
('b1000000-0000-0000-0000-000000000001', now() - interval '400 days', 1),
('b1000000-0000-0000-0000-000000000002', now() - interval '10 days', 1);
SQL

PGPASSWORD="$(cat "$UMAMI_TEST_OWNER_PASSWORD_FILE")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_OWNER_USER" \
  --dbname="$UMAMI_TEST_DATABASE" \
  --command="GRANT SELECT, DELETE ON TABLE public.session, public.website_event, public.event_data, public.session_data, public.session_link, public.revenue, public.heatmap_event, public.session_replay, public.session_replay_saved, public.error_event, public.error_issue, public.error_rate_limit TO \"$UMAMI_TEST_RETENTION_USER\""

UMAMI_DATABASE_HOST="$PGHOST" \
UMAMI_DATABASE_PORT="$PGPORT" \
UMAMI_DATABASE_NAME="$UMAMI_TEST_DATABASE" \
UMAMI_RETENTION_DATABASE_USER="$UMAMI_TEST_RETENTION_USER" \
UMAMI_RETENTION_DATABASE_PASSWORD_FILE="$UMAMI_TEST_RETENTION_PASSWORD_FILE" \
UMAMI_RETENTION_DAYS=365 \
UMAMI_RETENTION_BATCH_SIZE=2 \
UMAMI_RETENTION_SQL_FILE="$sql_file" \
  sh "$entrypoint"

counts="$(PGPASSWORD="$(cat "$UMAMI_TEST_OWNER_PASSWORD_FILE")" psql --no-psqlrc --tuples-only --no-align \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_OWNER_USER" \
  --dbname="$UMAMI_TEST_DATABASE" --command="
SELECT
  (SELECT count(*) FROM public.session) || '|' ||
  (SELECT count(*) FROM public.website_event) || '|' ||
  (SELECT count(*) FROM public.event_data) || '|' ||
  (SELECT count(*) FROM public.session_data) || '|' ||
  (SELECT count(*) FROM public.session_link) || '|' ||
  (SELECT count(*) FROM public.revenue) || '|' ||
  (SELECT count(*) FROM public.heatmap_event) || '|' ||
  (SELECT count(*) FROM public.session_replay) || '|' ||
  (SELECT count(*) FROM public.session_replay_saved) || '|' ||
  (SELECT count(*) FROM public.error_event) || '|' ||
  (SELECT count(*) FROM public.error_issue) || '|' ||
  (SELECT count(*) FROM public.error_rate_limit)")"
[[ "$counts" == "1|1|1|1|1|1|1|1|1|1|1|1" ]] || {
  echo "Unexpected retention drill table counts after cleanup: $counts" >&2
  exit 1
}

if PGPASSWORD="$(cat "$UMAMI_TEST_RETENTION_PASSWORD_FILE")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_RETENTION_USER" \
  --dbname="$UMAMI_TEST_DATABASE" --command="INSERT INTO public.session (session_id, created_at) VALUES ('c1000000-0000-0000-0000-000000000001', now())" >/dev/null 2>&1; then
  echo "The retention role unexpectedly has INSERT permission." >&2
  exit 1
fi
if PGPASSWORD="$(cat "$UMAMI_TEST_RETENTION_PASSWORD_FILE")" psql --no-psqlrc --set=ON_ERROR_STOP=1 \
  --host="$PGHOST" --port="$PGPORT" --username="$UMAMI_TEST_RETENTION_USER" \
  --dbname="$UMAMI_TEST_DATABASE" --command="UPDATE public.session SET created_at = now()" >/dev/null 2>&1; then
  echo "The retention role unexpectedly has UPDATE permission." >&2
  exit 1
fi

echo "Umami 365-day retention removed expired data, preserved recent rows, and used a delete-only role."
