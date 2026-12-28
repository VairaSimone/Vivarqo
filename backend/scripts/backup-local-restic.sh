#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${COMPOSE_ENV_FILE:?Set COMPOSE_ENV_FILE}"
: "${COMPOSE_FILE:?Set COMPOSE_FILE}"
: "${VIVARQO_BACKUP_DIR:?Set VIVARQO_BACKUP_DIR}"
: "${RESTIC_REPOSITORY:?Set RESTIC_REPOSITORY to a local repository path}"
: "${RESTIC_PASSWORD_FILE:?Set RESTIC_PASSWORD_FILE}"
: "${RESTIC_HOSTNAME:=vivarqo-production}"
: "${BACKUP_MIN_FREE_KIB:=1048576}"
: "${RESTIC_OFFSITE_REPOSITORY:=}"
: "${RESTIC_OFFSITE_PASSWORD_FILE:=$RESTIC_PASSWORD_FILE}"
: "${REQUIRE_OFFSITE_BACKUP:=false}"

if (( EUID != 0 )); then
  echo "This backup job must run as root through systemd." >&2
  exit 2
fi
if [[ "$REQUIRE_OFFSITE_BACKUP" != "true" && "$REQUIRE_OFFSITE_BACKUP" != "false" ]]; then
  echo "REQUIRE_OFFSITE_BACKUP must be true or false." >&2
  exit 2
fi
if [[ -z "$RESTIC_OFFSITE_REPOSITORY" ]]; then
  if [[ "$REQUIRE_OFFSITE_BACKUP" == "true" ]]; then
    echo "Off-site backup is required, but RESTIC_OFFSITE_REPOSITORY is not configured." >&2
    exit 2
  fi
  echo "WARNING: no off-site Restic repository is configured; this is local recovery only." >&2
else
  case "$RESTIC_OFFSITE_REPOSITORY" in
    s3:*|sftp:*|rest:*|rclone:*) ;;
    *)
      echo "RESTIC_OFFSITE_REPOSITORY must use a supported remote backend (s3:, sftp:, rest: or rclone:)." >&2
      exit 2
      ;;
  esac
  [[ "$RESTIC_OFFSITE_REPOSITORY" != "$RESTIC_REPOSITORY" ]] || {
    echo "The off-site repository must differ from the local Restic repository." >&2
    exit 2
  }
  [[ -s "$RESTIC_OFFSITE_PASSWORD_FILE" ]] || {
    echo "Off-site Restic password file is missing or empty." >&2
    exit 2
  }
  offsite_password_mode="$(stat -c '%a' "$RESTIC_OFFSITE_PASSWORD_FILE")"
  offsite_password_owner="$(stat -c '%u' "$RESTIC_OFFSITE_PASSWORD_FILE")"
  if [[ "$offsite_password_owner" != "0" ]] || (( (8#$offsite_password_mode & 077) != 0 )); then
    echo "Off-site Restic password file must be root-owned and inaccessible to group/other users (use root:root mode 0600)." >&2
    exit 2
  fi
fi
for command in docker restic sha256sum find df du realpath stat flock install awk tail seq sleep tar sed sort; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "Required command not found: $command" >&2
    exit 127
  }
done

[[ "$COMPOSE_ENV_FILE" == /* && -f "$COMPOSE_ENV_FILE" ]] || {
  echo "COMPOSE_ENV_FILE must be an existing absolute file." >&2
  exit 2
}
[[ "$COMPOSE_FILE" == /* && -f "$COMPOSE_FILE" ]] || {
  echo "COMPOSE_FILE must be an existing absolute file." >&2
  exit 2
}
[[ "$VIVARQO_BACKUP_DIR" == /* && "$VIVARQO_BACKUP_DIR" != "/" ]] || {
  echo "VIVARQO_BACKUP_DIR must be an absolute non-root path." >&2
  exit 2
}
[[ "$RESTIC_REPOSITORY" == /* && "$RESTIC_REPOSITORY" != "/" ]] || {
  echo "RESTIC_REPOSITORY must be an absolute non-root path." >&2
  exit 2
}
[[ -s "$RESTIC_PASSWORD_FILE" ]] || {
  echo "Restic repository password file is missing or empty." >&2
  exit 2
}
password_mode="$(stat -c '%a' "$RESTIC_PASSWORD_FILE")"
password_owner="$(stat -c '%u' "$RESTIC_PASSWORD_FILE")"
if [[ "$password_owner" != "0" ]] || (( (8#$password_mode & 077) != 0 )); then
  echo "Restic password file must be root-owned and inaccessible to group/other users (use root:root mode 0600)." >&2
  exit 2
fi
case "$BACKUP_MIN_FREE_KIB" in
  ""|*[!0-9]*) echo "BACKUP_MIN_FREE_KIB must be a positive integer." >&2; exit 2 ;;
esac
(( BACKUP_MIN_FREE_KIB >= 102400 )) || {
  echo "BACKUP_MIN_FREE_KIB must be at least 100 MiB." >&2
  exit 2
}

install -d -o root -g root -m 0700 "$VIVARQO_BACKUP_DIR" "$RESTIC_REPOSITORY" /var/cache/vivarqo-restic
chmod 0700 "$VIVARQO_BACKUP_DIR" "$RESTIC_REPOSITORY" /var/cache/vivarqo-restic
[[ -d "$RESTIC_REPOSITORY" && ! -L "$RESTIC_REPOSITORY" ]] || {
  echo "Restic repository path must be a real directory, not a symlink." >&2
  exit 2
}
bash "$(dirname "$COMPOSE_FILE")/../../scripts/verify-production-backup-dir.sh" "$VIVARQO_BACKUP_DIR"

backup_real="$(realpath -e "$VIVARQO_BACKUP_DIR")"
repository_real="$(realpath -e "$RESTIC_REPOSITORY")"
docker_root="$(docker info --format '{{.DockerRootDir}}')"
docker_real="$(realpath -e "$docker_root")"
repository_owner="$(stat -c '%u' "$repository_real")"
repository_mode="$(stat -c '%a' "$repository_real")"
[[ "$repository_owner" == "0" && "$repository_mode" == "700" ]] || {
  echo "Restic repository directory must be root-owned with exact mode 0700." >&2
  exit 2
}
case "$repository_real/" in
  "$backup_real/"*)
    echo "Restic repository must not be inside the temporary backup directory." >&2
    exit 2
    ;;
esac
case "$backup_real/" in
  "$repository_real/"*)
    echo "Temporary backup directory must not be inside the Restic repository." >&2
    exit 2
    ;;
esac
case "$repository_real/" in
  "$docker_real/"*)
    echo "Restic repository must not be inside Docker's data root ($docker_real)." >&2
    exit 2
    ;;
esac
case "$docker_real/" in
  "$repository_real/"*)
    echo "Restic repository must not contain Docker's data root ($docker_real)." >&2
    exit 2
    ;;
esac

exec 9>/run/lock/vivarqo-local-backup.lock
if ! flock -n 9; then
  echo "Another Vivarqo local backup is already running." >&2
  exit 75
fi

compose=(docker compose --env-file "$COMPOSE_ENV_FILE" -f "$COMPOSE_FILE")
"${compose[@]}" config --quiet
compose_backup_dir="$(awk -F= '$1 == "VIVARQO_BACKUP_DIR" { print substr($0, index($0, "=") + 1) }' "$COMPOSE_ENV_FILE" | tail -n 1)"
[[ -n "$compose_backup_dir" && "$compose_backup_dir" == "$VIVARQO_BACKUP_DIR" ]] || {
  echo "VIVARQO_BACKUP_DIR in $COMPOSE_ENV_FILE must exactly match /etc/vivarqo/local-backup.env." >&2
  exit 2
}
"${compose[@]}" up -d --no-build --no-recreate postgres

database_ready=0
for attempt in $(seq 1 60); do
  if "${compose[@]}" exec -T postgres pg_isready >/dev/null 2>&1; then
    database_ready=1
    break
  fi
  sleep 5
done
if [[ "$database_ready" != "1" ]]; then
  echo "PostgreSQL did not become ready; local backup aborted." >&2
  "${compose[@]}" logs --tail=100 postgres
  exit 3
fi

# Refresh the narrowly scoped grants after Umami has applied its migrations.
# First-deploy databases may still be empty; the next daily run grants existing tables.
docker compose --env-file "$COMPOSE_ENV_FILE" -f "$COMPOSE_FILE" \
  --profile manual-umami-init run --rm --no-deps umami-db-init
docker compose --env-file "$COMPOSE_ENV_FILE" -f "$COMPOSE_FILE" \
  --profile manual-umami-retention run --rm --no-deps umami-retention

# Discard only abandoned partial files from an interrupted previous run.
find "$VIVARQO_BACKUP_DIR" -maxdepth 1 -type f \
  \( -name 'vivarqo-*.partial' -o -name 'umami-*.partial' \) -delete
docker compose --env-file "$COMPOSE_ENV_FILE" -f "$COMPOSE_FILE" run --rm --no-deps backup

# The postgres:18-alpine backup container validates both custom-format dumps
# with pg_restore before publishing them. The host rechecks their SHA-256 files
# and the private-files tar, so it does not need PostgreSQL client binaries.
umami_verified=0
latest_stamp=""
latest_umami_archive=""
while IFS= read -r -d '' archive; do
  filename="$(basename "$archive")"
  stamp="$(printf '%s' "$filename" | sed 's/^vivarqo-//; s/\.dump$//')"
  umami_archive="$VIVARQO_BACKUP_DIR/umami-$stamp.dump"
  files_archive="$VIVARQO_BACKUP_DIR/vivarqo-$stamp.files.tar"
  [[ -s "$archive" && -s "$archive.sha256" && -s "$files_archive" && -s "$files_archive.sha256" ]] || {
    echo "Incomplete Vivarqo DB or private-files backup set for $archive" >&2
    exit 4
  }
  (
    cd "$VIVARQO_BACKUP_DIR"
    sha256sum --check "$(basename "$archive").sha256"
    sha256sum --check "$(basename "$files_archive").sha256"
    tar -tf "$(basename "$files_archive")" >/dev/null
  )
  if [[ -s "$umami_archive" && -s "$umami_archive.sha256" ]]; then
    (cd "$VIVARQO_BACKUP_DIR" && sha256sum --check "$(basename "$umami_archive").sha256")
    umami_verified=1
    if [[ -z "$latest_stamp" || "$stamp" > "$latest_stamp" ]]; then
      latest_stamp="$stamp"
      latest_umami_archive="$umami_archive"
    fi
  else
    echo "Umami archive missing for $stamp; legacy application archive remains eligible for restore."
  fi
done < <(find "$VIVARQO_BACKUP_DIR" -maxdepth 1 -type f -name 'vivarqo-*.dump' -print0 | sort -z)
(( umami_verified == 1 )) || {
  echo "No complete Umami database archive was found; refusing to create a new backup snapshot." >&2
  exit 4
}

# Restic stores encrypted, deduplicated snapshots locally. Require free space
# for a conservative second copy of the staged data plus the configured reserve.
staged_kib="$(du -sk "$VIVARQO_BACKUP_DIR" | awk '{print $1}')"
available_kib="$(df -Pk "$RESTIC_REPOSITORY" | awk 'NR == 2 {print $4}')"
[[ "$staged_kib" =~ ^[0-9]+$ && "$available_kib" =~ ^[0-9]+$ ]] || {
  echo "Could not determine local backup/repository free space." >&2
  exit 5
}
required_kib=$((staged_kib + BACKUP_MIN_FREE_KIB))
if (( available_kib < required_kib )); then
  echo "Insufficient space for encrypted local snapshot: available ${available_kib} KiB; required at least ${required_kib} KiB." >&2
  exit 5
fi

export RESTIC_PASSWORD_FILE RESTIC_REPOSITORY
export RESTIC_CACHE_DIR=/var/cache/vivarqo-restic
restic snapshots >/dev/null 2>&1 || {
  echo "Local Restic repository is not initialized or cannot be read. Initialize it deliberately with 'restic init'." >&2
  exit 6
}

# The long application recovery history must not contain raw Umami exports.
restic backup "$VIVARQO_BACKUP_DIR" --host "$RESTIC_HOSTNAME" \
  --tag vivarqo --tag postgres --tag private-files \
  --exclude 'umami-*.dump' --exclude 'umami-*.dump.sha256' --exclude '*.partial'
# Keep only the latest successfully uploaded analytics dump. Prune the dedicated
# analytics tag only: legacy combined snapshots also carry vivarqo and must retain
# their application recovery points under the normal application policy.
restic backup "$latest_umami_archive" "$latest_umami_archive.sha256" \
  --host "$RESTIC_HOSTNAME" --tag umami --tag analytics
restic forget --host "$RESTIC_HOSTNAME" --tag analytics --keep-last 1 --prune
restic forget --host "$RESTIC_HOSTNAME" --tag vivarqo \
  --keep-daily 7 --keep-weekly 5 --keep-monthly 12 --prune
restic check

# Mirror the same verified DB + private-file recovery set to an independent
# Restic repository. A remote failure is fatal when REQUIRE_OFFSITE_BACKUP=true.
if [[ -n "$RESTIC_OFFSITE_REPOSITORY" ]]; then
  offsite_restic_env=(
    "RESTIC_REPOSITORY=$RESTIC_OFFSITE_REPOSITORY"
    "RESTIC_PASSWORD_FILE=$RESTIC_OFFSITE_PASSWORD_FILE"
    "RESTIC_CACHE_DIR=$RESTIC_CACHE_DIR"
  )
  env "${offsite_restic_env[@]}" restic snapshots >/dev/null 2>&1 || {
    echo "Off-site Restic repository is not initialized or cannot be read. Initialize it deliberately with 'restic init'." >&2
    exit 7
  }
  env "${offsite_restic_env[@]}" restic backup "$VIVARQO_BACKUP_DIR" --host "$RESTIC_HOSTNAME" \
    --tag vivarqo --tag postgres --tag private-files \
    --exclude 'umami-*.dump' --exclude 'umami-*.dump.sha256' --exclude '*.partial'
  env "${offsite_restic_env[@]}" restic backup "$latest_umami_archive" "$latest_umami_archive.sha256" \
    --host "$RESTIC_HOSTNAME" --tag umami --tag analytics
  env "${offsite_restic_env[@]}" restic forget --host "$RESTIC_HOSTNAME" --tag analytics --keep-last 1 --prune
  env "${offsite_restic_env[@]}" restic forget --host "$RESTIC_HOSTNAME" --tag vivarqo \
    --keep-daily 7 --keep-weekly 5 --keep-monthly 12 --prune
  env "${offsite_restic_env[@]}" restic check
  echo "Independent off-site DB, private-files and analytics snapshots verified."
fi

# Remove plaintext staging archives only after the encrypted snapshot and
# repository check have succeeded. On failure, leave them for a safe retry.
find "$VIVARQO_BACKUP_DIR" -maxdepth 1 -type f \
  \( -name 'vivarqo-*.dump' -o -name 'vivarqo-*.dump.sha256' \
     -o -name 'umami-*.dump' -o -name 'umami-*.dump.sha256' \
     -o -name 'vivarqo-*.files.tar' -o -name 'vivarqo-*.files.tar.sha256' \) \
  -delete

echo "Vivarqo local application history and latest-only Umami analytics snapshot encrypted and verified in $RESTIC_REPOSITORY"
