#!/usr/bin/env bash
set -Eeuo pipefail

secrets_dir="${1:-/etc/vivarqo/prod/secrets}"
if (( EUID != 0 )); then
  echo "Run this script with sudo/root so secret ownership and permissions can be set." >&2
  exit 2
fi
command -v openssl >/dev/null 2>&1 || { echo "openssl is required" >&2; exit 127; }
getent group docker >/dev/null 2>&1 || {
  echo "The docker group must exist before provisioning Compose file-backed secrets." >&2
  exit 1
}
[[ -d "$secrets_dir" && ! -L "$secrets_dir" ]] || {
  echo "The existing secrets directory must exist and must not be a symlink: $secrets_dir" >&2
  exit 2
}
[[ "$(stat -c '%u' "$secrets_dir")" == "0" && "$(stat -c '%G' "$secrets_dir")" == "docker" && "$(stat -c '%a' "$secrets_dir")" == "710" ]] || {
  echo "Secrets directory must remain root:docker mode 0710; refusing to change it automatically." >&2
  exit 2
}

umask 077
create_secret() {
  local name="$1"
  local target="$secrets_dir/$name"
  if [[ -e "$target" ]]; then
    [[ -s "$target" ]] || { echo "Existing secret is empty: $target" >&2; exit 1; }
    echo "Keeping existing $name (permissions unchanged)"
    return
  fi

  local temporary
  temporary="$(mktemp "$secrets_dir/.${name}.XXXXXX")"
  if ! openssl rand -hex 48 > "$temporary"; then
    rm -f -- "$temporary"
    echo "Could not generate $name" >&2
    exit 1
  fi
  chown root:root "$temporary"
  chmod 0444 "$temporary"
  mv -n -- "$temporary" "$target"
  rm -f -- "$temporary"
  [[ -s "$target" ]] || { echo "Could not safely create $target" >&2; exit 1; }
  echo "Generated $name"
}
create_secret umami_db_password
create_secret umami_app_secret
create_secret umami_retention_db_password
echo "Umami Docker secrets are ready. Existing files and permissions were not changed."
