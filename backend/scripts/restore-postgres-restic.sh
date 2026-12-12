#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${RESTIC_REPOSITORY:?Set RESTIC_REPOSITORY}"
: "${RESTIC_PASSWORD_FILE:?Set RESTIC_PASSWORD_FILE}"
: "${RESTIC_SNAPSHOT:?Set RESTIC_SNAPSHOT to an application snapshot ID}"
RESTIC_UMAMI_SNAPSHOT="$(printenv RESTIC_UMAMI_SNAPSHOT || true)"
: "${VIVARQO_BACKUP_DIR:?Set VIVARQO_BACKUP_DIR to the original absolute backup path}"
: "${VIVARQO_RESTORE_ROOT:?Set VIVARQO_RESTORE_ROOT to a new empty restore directory}"

for command in restic find sha256sum pg_restore tar wc; do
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
if [[ -n "$RESTIC_UMAMI_SNAPSHOT" ]]; then
  restic ls "$RESTIC_UMAMI_SNAPSHOT" "$VIVARQO_BACKUP_DIR" >/dev/null
fi

echo "Restoring application snapshot $RESTIC_SNAPSHOT into $VIVARQO_RESTORE_ROOT"
restic restore "$RESTIC_SNAPSHOT" --target "$VIVARQO_RESTORE_ROOT" --include "$VIVARQO_BACKUP_DIR"

restored_backup_dir="$VIVARQO_RESTORE_ROOT$VIVARQO_BACKUP_DIR"
if [[ -n "$RESTIC_UMAMI_SNAPSHOT" ]]; then
  # The latest-only analytics point is independent of the selected application
  # recovery point. Replace any legacy Umami dump in the restored application set.
  find "$restored_backup_dir" -maxdepth 1 -type f \
    \( -name 'umami-*.dump' -o -name 'umami-*.dump.sha256' \) -delete
  restic restore "$RESTIC_UMAMI_SNAPSHOT" --target "$VIVARQO_RESTORE_ROOT" --include "$VIVARQO_BACKUP_DIR"
fi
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
  stamp="${archive##*/vivarqo-}"
  stamp="${stamp%.dump}"
  umami_archive="$(dirname "$archive")/umami-$stamp.dump"
  files_archive="${archive%.dump}.files.tar"
  [[ -s "${archive}.sha256" && -s "$files_archive" && -s "${files_archive}.sha256" ]] || {
    echo "Vivarqo DB and private-file archives with checksum sidecars must exist: $archive" >&2
    exit 3
  }
  (
    cd "$(dirname "$archive")"
    sha256sum --check "$(basename "$archive").sha256"
    sha256sum --check "$(basename "$files_archive").sha256"
    tar -tf "$(basename "$files_archive")" >/dev/null
  )
  pg_restore --list "$archive" >/dev/null
  if [[ -s "$umami_archive" && -s "${umami_archive}.sha256" ]]; then
    (
      cd "$(dirname "$archive")"
      sha256sum --check "$(basename "$umami_archive").sha256"
    )
    pg_restore --list "$umami_archive" >/dev/null
    echo "Verified Vivarqo + Umami PostgreSQL and private-file restore candidate: $archive"
  else
    echo "Verified legacy Vivarqo-only PostgreSQL and private-file restore candidate (snapshot predates Umami): $archive"
  fi
done

umami_count="$(find "$restored_backup_dir" -maxdepth 1 -type f -name 'umami-*.dump' -print | wc -l)"
if [[ -n "$RESTIC_UMAMI_SNAPSHOT" && "$umami_count" -ne 1 ]]; then
  echo "The selected latest-only Umami snapshot must restore exactly one analytics dump." >&2
  exit 3
fi
while IFS= read -r -d '' umami_archive; do
  [[ -s "$umami_archive.sha256" ]] || {
    echo "Umami dump checksum is missing: $umami_archive" >&2
    exit 3
  }
  (
    cd "$(dirname "$umami_archive")"
    sha256sum --check "$(basename "$umami_archive").sha256"
  )
  pg_restore --list "$umami_archive" >/dev/null
done < <(find "$restored_backup_dir" -maxdepth 1 -type f -name 'umami-*.dump' -print0)

echo "All available PostgreSQL and private-file archives were restored and verified. No live database or volume was modified."
if [[ -n "$RESTIC_UMAMI_SNAPSHOT" ]]; then
  echo "The separate latest-only Umami analytics snapshot was also verified; it may be newer than the selected application restore point."
fi
echo "Create NEW empty PostgreSQL databases for Vivarqo and, when an Umami dump is present, Umami; also create a NEW empty private-data volume. Restore each dump into its respective database, then extract the matching .files.tar into the private-data volume."
