#!/bin/sh
set -eu

: "${POSTGRES_HOST:?POSTGRES_HOST is required}"
: "${POSTGRES_PORT:?POSTGRES_PORT is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_PASSWORD_FILE:?POSTGRES_PASSWORD_FILE is required}"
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
case "$database_bytes" in ""|*[!0-9]*) echo "Could not determine PostgreSQL database size" >&2; exit 3 ;; esac
database_kib=$(( (database_bytes + 1023) / 1024 ))
private_kib="$(du -sk /private-data | awk '{print $1}')"
case "$private_kib" in ""|*[!0-9]*) echo "Could not determine private storage size" >&2; exit 3 ;; esac
data_kib=$((database_kib + private_kib))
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
files="/backups/vivarqo-$stamp.files.tar.gz"
dump_tmp="$dump.partial"
files_tmp="$files.partial"
dump_sum_tmp="$dump.sha256.partial"
files_sum_tmp="$files.sha256.partial"
completed=0

cleanup() {
  rm -f -- "$dump_tmp" "$files_tmp" "$dump_sum_tmp" "$files_sum_tmp"
  if [ "$completed" -ne 1 ]; then
    rm -f -- "$dump" "$files" "$dump.sha256" "$files.sha256"
  fi
}
trap cleanup EXIT HUP INT TERM

echo "Creating PostgreSQL backup: $(basename "$dump")"
pg_dump --host="$POSTGRES_HOST" --port="$POSTGRES_PORT" \
  --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" \
  --format=custom --no-owner --no-acl --file="$dump_tmp"
pg_restore --list "$dump_tmp" >/dev/null

echo "Archiving private file volume"
tar -czf "$files_tmp" -C /private-data .
tar -tzf "$files_tmp" >/dev/null

dump_hash="$(sha256sum "$dump_tmp" | awk '{print $1}')"
files_hash="$(sha256sum "$files_tmp" | awk '{print $1}')"
printf '%s  %s\n' "$dump_hash" "$(basename "$dump")" > "$dump_sum_tmp"
printf '%s  %s\n' "$files_hash" "$(basename "$files")" > "$files_sum_tmp"
chmod 600 "$dump_tmp" "$files_tmp" "$dump_sum_tmp" "$files_sum_tmp"

# Publish both archives and their sidecars only after both source archives validate.
mv "$dump_tmp" "$dump"
mv "$files_tmp" "$files"
mv "$dump_sum_tmp" "$dump.sha256"
mv "$files_sum_tmp" "$files.sha256"
(
  cd /backups
  sha256sum --check "$(basename "$dump").sha256"
  sha256sum --check "$(basename "$files").sha256"
)
tar -tzf "$files" >/dev/null
pg_restore --list "$dump" >/dev/null

completed=1
echo "Verified backup pair created:"
echo "  PostgreSQL: $dump"
echo "  Private files: $files"
echo "  SHA-256 sidecars created for both archives"
