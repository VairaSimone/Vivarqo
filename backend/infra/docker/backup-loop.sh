#!/bin/sh
set -eu
echo "Deprecated: production backups are now one-shot jobs scheduled by vivarqo-local-backup.timer." >&2
echo "Use backup-once.sh through the host-side backup-local-restic.sh service." >&2
exit 64
