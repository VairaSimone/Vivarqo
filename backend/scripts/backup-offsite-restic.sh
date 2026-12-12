#!/usr/bin/env bash
set -Eeuo pipefail

# Restic encrypts and authenticates data client-side. The repository password
# and backend credentials must be supplied through a root-readable env file.
: "${RESTIC_REPOSITORY:?Set RESTIC_REPOSITORY to an off-host repository}"
: "${RESTIC_PASSWORD_FILE:?Set RESTIC_PASSWORD_FILE to a protected password file}"
: "${VIVARQO_BACKUP_DIR:?Set VIVARQO_BACKUP_DIR to the local PostgreSQL dump mount}"

for command in restic find sha256sum mountpoint stat pg_restore sort sed printenv tar; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "Required command not found: $command" >&2
    exit 127
  }
done

[[ -s "$RESTIC_PASSWORD_FILE" ]] || {
  echo "Restic password file is missing or empty" >&2
  exit 2
}
[[ -d "$VIVARQO_BACKUP_DIR" ]] || {
  echo "Local PostgreSQL backup directory does not exist" >&2
  exit 2
}
mountpoint -q "$VIVARQO_BACKUP_DIR" || {
  echo "Local PostgreSQL backup path is not a mounted filesystem; refusing to back up an unexpected empty host directory" >&2
  exit 2
}
password_mode="$(stat -c '%a' "$RESTIC_PASSWORD_FILE")"
if (( (8#$password_mode & 077) != 0 )); then
  echo "Restic password file must not be accessible by group or other users" >&2
  exit 2
fi
first_archive="$(find "$VIVARQO_BACKUP_DIR" -maxdepth 1 -type f -name 'vivarqo-*.dump' -print -quit)"
[[ -n "$first_archive" ]] || {
  echo "No PostgreSQL dump found; refusing an empty backup" >&2
  exit 3
}

latest_stamp=""
latest_umami_archive=""
umami_verified=0
while IFS= read -r -d '' archive; do
  filename="$(basename "$archive")"
  stamp="$(printf '%s' "$filename" | sed 's/^vivarqo-//; s/\.dump$//')"
  umami_archive="$VIVARQO_BACKUP_DIR/umami-$stamp.dump"
  files_archive="$VIVARQO_BACKUP_DIR/vivarqo-$stamp.files.tar"
  [[ -s "$archive.sha256" && -s "$files_archive" && -s "$files_archive.sha256" ]] || {
    echo "Missing Vivarqo dump or private-files archive/checksum for $archive" >&2
    exit 3
  }
  (
    cd "$VIVARQO_BACKUP_DIR"
    sha256sum --check "$(basename "$archive").sha256"
    sha256sum --check "$(basename "$files_archive").sha256"
    tar -tf "$(basename "$files_archive")" >/dev/null
  )
  pg_restore --list "$archive" >/dev/null
  if [[ -s "$umami_archive" && -s "$umami_archive.sha256" ]]; then
    (cd "$VIVARQO_BACKUP_DIR" && sha256sum --check "$(basename "$umami_archive").sha256")
    pg_restore --list "$umami_archive" >/dev/null
    umami_verified=1
    if [[ -z "$latest_stamp" || "$stamp" > "$latest_stamp" ]]; then
      latest_stamp="$stamp"
      latest_umami_archive="$umami_archive"
    fi
  else
    echo "No Umami archive for $stamp; retaining this legacy application restore set."
  fi
done < <(find "$VIVARQO_BACKUP_DIR" -maxdepth 1 -type f -name 'vivarqo-*.dump' -print0 | sort -z)

(( umami_verified == 1 )) && [[ -s "$latest_umami_archive" ]] || {
  echo "No complete Umami database archive found; refusing an incomplete backup." >&2
  exit 3
}

export RESTIC_PASSWORD_FILE
restic snapshots >/dev/null 2>&1 || {
  echo "Restic repository is not initialized or cannot be reached. Initialize it deliberately with 'restic init'." >&2
  exit 4
}

restic_host="$(printenv RESTIC_HOSTNAME || true)"
[[ -n "$restic_host" ]] || restic_host="vivarqo-production"

# Keep raw analytics out of the long application recovery history.
restic backup "$VIVARQO_BACKUP_DIR" --host "$restic_host" \
  --tag vivarqo --tag postgres --tag private-files \
  --exclude 'umami-*.dump' --exclude 'umami-*.dump.sha256' --exclude '*.partial'
# Analytics has a separate latest-only restore point. Prune only its dedicated
# analytics tag; legacy combined snapshots remain governed by application retention.
restic backup "$latest_umami_archive" "$latest_umami_archive.sha256" \
  --host "$restic_host" --tag umami --tag analytics
restic forget --host "$restic_host" --tag analytics --keep-last 1 --prune
restic forget --host "$restic_host" --tag vivarqo \
  --keep-daily 7 --keep-weekly 5 --keep-monthly 12 --prune
restic check
