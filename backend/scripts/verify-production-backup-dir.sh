#!/usr/bin/env bash
set -Eeuo pipefail

backup_dir="${1:-}"
if [[ -z "$backup_dir" ]]; then
  echo "Usage: sudo backend/scripts/verify-production-backup-dir.sh /var/backups/vivarqo" >&2
  exit 2
fi
if [[ "$backup_dir" != /* || "$backup_dir" == "/" ]]; then
  echo "Backup directory must be an absolute non-root path." >&2
  exit 2
fi
for command in docker realpath stat; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "$command is required on the production Docker host." >&2
    exit 127
  }
done
[[ -d "$backup_dir" && ! -L "$backup_dir" ]] || {
  echo "Backup path must be an existing real directory, not a symlink: $backup_dir" >&2
  exit 2
}

backup_real="$(realpath -e -- "$backup_dir")"
docker_root="$(docker info --format '{{.DockerRootDir}}')"
[[ -d "$docker_root" ]] || {
  echo "Docker data root is unavailable; cannot validate backup path." >&2
  exit 1
}
docker_real="$(realpath -e -- "$docker_root")"

case "$backup_real/" in
  "$docker_real/"*)
    echo "Backup directory must not be inside Docker's data root ($docker_real)." >&2
    exit 1
    ;;
esac
case "$docker_real/" in
  "$backup_real/"*)
    echo "Backup directory must not contain Docker's data root ($docker_real)." >&2
    exit 1
    ;;
esac

owner="$(stat -c '%u' "$backup_real")"
mode="$(stat -c '%a' "$backup_real")"
[[ "$owner" == "0" ]] || {
  echo "Backup directory must be owned by root (uid 0)." >&2
  exit 1
}
if (( (8#$mode & 077) != 0 )); then
  echo "Backup directory permissions are too broad (mode $mode); require 0700." >&2
  exit 1
fi

backup_device="$(stat -c '%d' "$backup_real")"
docker_device="$(stat -c '%d' "$docker_real")"
printf 'Verified backup directory: %s (mode %s, uid %s).\n' "$backup_real" "$mode" "$owner"
if [[ "$backup_device" == "$docker_device" ]]; then
  echo "Notice: backup and Docker data share the same filesystem. This is local recovery only, not protection from disk/VPS loss."
else
  echo "Backup path is on a different filesystem from Docker data, but it is still on this host."
fi
