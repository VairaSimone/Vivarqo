#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${RESTIC_REPOSITORY:?Set RESTIC_REPOSITORY}"
: "${RESTIC_PASSWORD_FILE:?Set RESTIC_PASSWORD_FILE}"
: "${RESTIC_SNAPSHOT:?Set RESTIC_SNAPSHOT to an explicit snapshot ID}"
: "${VIVARQO_BACKUP_DIR:?Set VIVARQO_BACKUP_DIR to the original absolute backup path}"
: "${VIVARQO_RESTORE_ROOT:?Set VIVARQO_RESTORE_ROOT to a new empty restore directory}"

for command in restic find sha256sum pg_restore tar; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "Required command not found: $command" >&2
    exit 127
  }
done

[[ -s "$RESTIC_PASSWORD_FILE" ]] || {
  echo "Restic password file is missing or empty" >&2
  exit 2
}
[[ "$VIVARQO_BACKUP_DIR" == /* && "$VIVARQO_BACKUP_DIR" != "/" ]] || {
  echo "VIVARQO_BACKUP_DIR must be an absolute non-root path" >&2
  exit 2
}
[[ "$VIVARQO_RESTORE_ROOT" == /* && "$VIVARQO_RESTORE_ROOT" != "/" ]] || {
  echo "VIVARQO_RESTORE_ROOT must be an absolute non-root path" >&2
  exit 2
}
mkdir -p "$VIVARQO_RESTORE_ROOT"
[[ -d "$VIVARQO_RESTORE_ROOT" && ! -L "$VIVARQO_RESTORE_ROOT" ]] || {
  echo "Restore root must be a real directory, not a symlink" >&2
  exit 2
}
if [[ -n "$(find "$VIVARQO_RESTORE_ROOT" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
  echo "Restore root is not empty; refusing to overwrite existing files" >&2
  exit 2
fi

export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
restic ls "$RESTIC_SNAPSHOT" "$VIVARQO_BACKUP_DIR" >/dev/null

echo "Restoring snapshot $RESTIC_SNAPSHOT into $VIVARQO_RESTORE_ROOT"
restic restore "$RESTIC_SNAPSHOT" --target "$VIVARQO_RESTORE_ROOT" --include "$VIVARQO_BACKUP_DIR"

restored_backup_dir="${VIVARQO_RESTORE_ROOT}${VIVARQO_BACKUP_DIR}"
[[ -d "$restored_backup_dir" ]] || {
  echo "Expected backup directory was not restored: $restored_backup_dir" >&2
  exit 3
}

mapfile -d '' archives < <(find "$restored_backup_dir" -maxdepth 1 -type f -name 'vivarqo-*.dump' -print0)
(("${#archives[@]}" > 0)) || {
  echo "Snapshot contains no PostgreSQL dumps" >&2
  exit 3
}

for archive in "${archives[@]}"; do
  files_archive="${archive%.dump}.files.tar.gz"
  [[ -s "${archive}.sha256" && -s "$files_archive" && -s "${files_archive}.sha256" ]] || {
    echo "Database dump and private-file archive must both exist with checksum sidecars: $archive" >&2
    exit 3
  }
  (
    cd "$(dirname "$archive")"
    sha256sum --check "$(basename "$archive").sha256"
    sha256sum --check "$(basename "$files_archive").sha256"
    tar -tzf "$(basename "$files_archive")" >/dev/null
  )
  pg_restore --list "$archive" >/dev/null
  echo "Verified PostgreSQL + private-file restore candidate: $archive"
done

echo "PostgreSQL dump and private-file archive restored and verified. No database or live volume was modified."
echo "Create a NEW empty PostgreSQL database and a NEW empty private-data volume. Restore the selected dump with pg_restore and extract the matching .files.tar.gz into the private-data volume."
