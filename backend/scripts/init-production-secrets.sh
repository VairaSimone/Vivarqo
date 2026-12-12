#!/usr/bin/env bash
set -Eeuo pipefail

secrets_dir="${1:-/etc/vivarqo/secrets}"
umask 077
mkdir -p "$secrets_dir"
command -v openssl >/dev/null 2>&1 || { echo "openssl is required" >&2; exit 127; }
getent group docker >/dev/null 2>&1 || {
  echo "The docker group must exist before provisioning Compose file-backed secrets." >&2
  exit 1
}
chown root:docker "$secrets_dir"
chmod 0710 "$secrets_dir"

create_random_secret() {
  local name="$1"
  local target="$secrets_dir/$name"
  if [[ ! -e "$target" ]]; then
    openssl rand -hex 48 > "$target"
    # New Docker-mounted application secrets must be readable by the service uid.
    chown root:root "$target"
    chmod 0444 "$target"
    echo "Generated $name"
  else
    [[ -s "$target" ]] || { echo "Existing secret is empty: $target" >&2; exit 1; }
    # Never rewrite permissions or ACLs of existing production secrets.
    echo "Keeping existing $name (permissions unchanged)"
  fi
}

create_random_secret postgres_admin_password
create_random_secret postgres_app_password
create_random_secret postgres_backup_password
create_random_secret umami_db_password
create_random_secret umami_app_secret
create_random_secret csrf_secret
# These random placeholders keep optional S3 Compose secrets present in local-storage mode.
create_random_secret s3_access_key_id
create_random_secret s3_secret_access_key

# Used only by the host-side Restic repository; never mounted into app containers.
restic_password="$secrets_dir/restic_repository_password"
if [[ ! -e "$restic_password" ]]; then
  openssl rand -hex 48 > "$restic_password"
  echo "Generated restic_repository_password"
else
  echo "Keeping existing restic_repository_password"
fi
chown root:root "$restic_password"
chmod 0600 "$restic_password"

cat <<EOF
Created/verified application, Umami and CSRF secrets in: $secrets_dir
Provision only the selected email provider secret in this directory via your secret manager:
  brevo_api_key (when EMAIL_PROVIDER=brevo)
  resend_api_key (when EMAIL_PROVIDER=resend)
Also provision:
  stripe_secret_key
  stripe_webhook_secret
  vapid_private_key

The S3 key files are generated placeholders for the optional S3 driver and are ignored
when PRIVATE_STORAGE_DRIVER=local. Replace them with real provider keys only if
you deliberately switch the deployment to S3.

Docker-mounted app secrets use mode 0444. The Restic repository password is
mode 0600 and is read only by the root-owned host backup service. Keep the
secrets directory root:docker mode 0710 so the Docker Compose deploy user can
resolve file-backed secrets. Membership in the docker group is effectively
root access; restrict it to trusted administrators. Store a secure offline copy of
restic_repository_password: without it, encrypted local snapshots cannot be
restored. Do not commit this directory or put secret values in an environment file.
Use distinct secret directories for staging and production.
EOF
