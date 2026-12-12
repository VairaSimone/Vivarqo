#!/bin/sh
set -eu

: "${POSTGRES_HOST:?POSTGRES_HOST is required}"
: "${POSTGRES_PORT:?POSTGRES_PORT is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_PASSWORD_FILE:?POSTGRES_PASSWORD_FILE is required}"
: "${UMAMI_DATABASE_NAME:?UMAMI_DATABASE_NAME is required}"
: "${PRIVATE_STORAGE_DRIVER:=local}"
: "${BACKUP_MIN_FREE_KIB:=1048576}"

case "$BACKUP_MIN_FREE_KIB" in
  ""|*[!0-9]*) echo "BACKUP_MIN_FREE_KIB must be a positive integer" >&2; exit 2 ;;
esac
[ "$BACKUP_MIN_FREE_KIB" -ge 102400 ] || {
  echo "BACKUP_MIN_FREE_KIB must be at least 100 MiB" >&2
  exit 2
}
[ "$PRIVATE_STORAGE_DRIVER" = "local" ] || {
  echo "This backup job requires PRIVATE_STORAGE_DRIVER=local; S3 objects are not included." >&2
  exit 2
}
[ -r "$POSTGRES_PASSWORD_FILE" ] || {
  echo "PostgreSQL backup password secret is unreadable" >&2
  exit 2
}
case "$UMAMI_DATABASE_NAME" in
  ""|[!A-Za-z_]*|*[!A-Za-z0-9_]*)
    echo "Umami database name must be a simple PostgreSQL identifier." >&2
    exit 2
    ;;
esac
[ "$UMAMI_DATABASE_NAME" != "$POSTGRES_DB" ] || {
  echo "Umami backup database must be separate from the Vivarqo database." >&2
  exit 2
}
[ -d /private-data ] || {
  echo "The persistent private-data volume is not mounted" >&2
  exit 2
}

umask 077
mkdir -p /backups
chmod 700 /backups
PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"
[ -n "$PGPASSWORD" ] || {
  echo "PostgreSQL backup password secret is empty" >&2
  exit 2
}
export PGPASSWORD

# Reserve space for the staged pair and at least 1 GiB (configurable) of headroom.
database_bytes="$(psql --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --no-psqlrc --tuples-only --no-align --command='SELECT pg_database_size(current_database())')"
umami_database_bytes="$(psql --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --no-psqlrc --tuples-only --no-align --command="SELECT pg_database_size('$UMAMI_DATABASE_NAME')")"
case "$database_bytes:$umami_database_bytes" in *[!0-9:]*|:*|*:) echo "Could not determine PostgreSQL database sizes" >&2; exit 3 ;; esac
database_kib=$(( (database_bytes + 1023) / 1024 ))
umami_database_kib=$(( (umami_database_bytes + 1023) / 1024 ))
private_kib="$(du -sk /private-data | awk '{print $1}')"
case "$private_kib" in ""|*[!0-9]*) echo "Could not determine private storage size" >&2; exit 3 ;; esac
data_kib=$((database_kib + umami_database_kib + private_kib))
safety_kib=$(( (data_kib + 9) / 10 ))
required_kib=$((BACKUP_MIN_FREE_KIB + data_kib + safety_kib))
available_kib="$(df -Pk /backups | awk 'NR == 2 {print $4}')"
case "$available_kib" in ""|*[!0-9]*) echo "Could not determine free backup space" >&2; exit 3 ;; esac
if [ "$available_kib" -lt "$required_kib" ]; then
  echo "Insufficient disk space: available ${available_kib} KiB; estimated required ${required_kib} KiB (including reserve)." >&2
  exit 4
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)-$(cat /proc/sys/kernel/random/uuid)"
dump="/backups/vivarqo-$stamp.dump"
umami_dump="/backups/umami-$stamp.dump"
files="/backups/vivarqo-$stamp.files.tar"
dump_tmp="$dump.partial"
umami_dump_tmp="$umami_dump.partial"
files_tmp="$files.partial"
dump_sum_tmp="$dump.sha256.partial"
umami_dump_sum_tmp="$umami_dump.sha256.partial"
files_sum_tmp="$files.sha256.partial"
completed=0

cleanup() {
  rm -f -- "$dump_tmp" "$umami_dump_tmp" "$files_tmp" "$dump_sum_tmp" "$umami_dump_sum_tmp" "$files_sum_tmp"
  if [ "$completed" -ne 1 ]; then
    rm -f -- "$dump" "$umami_dump" "$files" "$dump.sha256" "$umami_dump.sha256" "$files.sha256"
  fi
}
trap cleanup EXIT HUP INT TERM

echo "Creating PostgreSQL backup: $(basename "$dump")"
pg_dump --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" \
  --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" \
  --format=custom --no-owner --no-acl --file="$dump_tmp"
pg_restore --list "$dump_tmp" >/dev/null

echo "Creating Umami PostgreSQL backup: $(basename "$umami_dump")"
pg_dump --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" \
  --username="$POSTGRES_USER" --dbname="$UMAMI_DATABASE_NAME" \
  --format=custom --no-owner --no-acl --file="$umami_dump_tmp"
pg_restore --list "$umami_dump_tmp" >/dev/null

echo "Archiving private file volume"
tar -cf "$files_tmp" -C /private-data .
tar -tf "$files_tmp" >/dev/null

dump_hash="$(sha256sum "$dump_tmp" | awk '{print $1}')"
umami_dump_hash="$(sha256sum "$umami_dump_tmp" | awk '{print $1}')"
files_hash="$(sha256sum "$files_tmp" | awk '{print $1}')"
printf '%s  %s\n' "$dump_hash" "$(basename "$dump")" > "$dump_sum_tmp"
printf '%s  %s\n' "$umami_dump_hash" "$(basename "$umami_dump")" > "$umami_dump_sum_tmp"
printf '%s  %s\n' "$files_hash" "$(basename "$files")" > "$files_sum_tmp"
chmod 600 "$dump_tmp" "$umami_dump_tmp" "$files_tmp" "$dump_sum_tmp" "$umami_dump_sum_tmp" "$files_sum_tmp"

# Publish both archives and their sidecars only after both source archives validate.
mv "$dump_tmp" "$dump"
mv "$umami_dump_tmp" "$umami_dump"
mv "$files_tmp" "$files"
mv "$dump_sum_tmp" "$dump.sha256"
mv "$umami_dump_sum_tmp" "$umami_dump.sha256"
mv "$files_sum_tmp" "$files.sha256"
(
  cd /backups
  sha256sum -c "$(basename "$dump").sha256"
  sha256sum -c "$(basename "$umami_dump").sha256"
  sha256sum -c "$(basename "$files").sha256"
)
tar -tf "$files" >/dev/null
pg_restore --list "$dump" >/dev/null
pg_restore --list "$umami_dump" >/dev/null

completed=1
echo "Verified Vivarqo + Umami backup set created:"
echo "  Vivarqo PostgreSQL: $dump"
echo "  Umami PostgreSQL: $umami_dump"
echo "  Private files: $files"
echo "  SHA-256 sidecars created for all archives"
