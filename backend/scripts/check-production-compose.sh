#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

for environment_file in .env.production .env.staging; do
  if [[ -e "$environment_file" ]]; then
    echo "$environment_file already exists; refusing to overwrite it during CI validation." >&2
    exit 2
  fi
done

temporary="$(mktemp -d)"
cleanup() {
  rm -f .env.production .env.staging
  rm -rf "$temporary"
}
trap cleanup EXIT

create_environment() {
  local environment="$1"
  local project="$2"
  local domain="$3"
  local node_environment="$4"
  local retention="$5"
  local email_provider="$6"
  local secrets_dir="$temporary/$environment-secrets"
  local backup_dir="$temporary/$environment-backups"

  mkdir -p "$secrets_dir" "$backup_dir"
  chmod 700 "$secrets_dir" "$backup_dir"
  for secret in postgres_admin_password postgres_app_password postgres_backup_password umami_db_password umami_retention_db_password umami_app_secret csrf_secret stripe_secret_key stripe_webhook_secret vapid_private_key s3_access_key_id s3_secret_access_key; do
    printf 'ci-only-secret-value-not-for-use\n' > "$secrets_dir/$secret"
    chmod 0444 "$secrets_dir/$secret"
  done
  printf 'ci-only-email-provider-key\n' > "$secrets_dir/${email_provider}_api_key"
  chmod 0444 "$secrets_dir/${email_provider}_api_key"

  cat > ".env.$environment" <<EOF
VIVARQO_ENV_FILE=../../../.env.$environment
COMPOSE_PROJECT_NAME=$project
VIVARQO_NODE_ENV=$node_environment
VIVARQO_SECRETS_DIR=$secrets_dir
PRIVATE_STORAGE_DRIVER=local
VIVARQO_BACKUP_DIR=$backup_dir
PUBLIC_DOMAIN=$domain
ACME_EMAIL=ops@example.test
APP_ORIGIN=https://$domain
API_ORIGIN=https://$domain
TRUST_PROXY_HOPS=2
DATABASE_NAME=vivarqo_$environment
DATABASE_ADMIN_USER=vivarqo_${environment}_admin
DATABASE_USER=vivarqo_${environment}_app
DATABASE_BACKUP_USER=vivarqo_${environment}_backup
UMAMI_DATABASE_NAME=vivarqo_${environment}_umami
UMAMI_DATABASE_USER=vivarqo_${environment}_umami
UMAMI_RETENTION_DATABASE_USER=vivarqo_${environment}_umami_retention
UMAMI_RETENTION_DAYS=365
UMAMI_RETENTION_BATCH_SIZE=5000
UMAMI_WEBSITE_ID=
UMAMI_DOMAIN=stats-${environment}.example.test
DATABASE_PORT=5432
EMAIL_PROVIDER=$email_provider
EMAIL_FROM=noreply@example.test
STRIPE_PRICE_ID=price_ci_only
VAPID_PUBLIC_KEY=ci-only-public-vapid-key
VAPID_SUBJECT=mailto:push@example.test
S3_ENDPOINT=https://s3.example.test
S3_REGION=eu-west-1
S3_BUCKET=vivarqo-ci-$environment
PRIVATE_STORAGE_PATH=/app/var/private
EXPORT_MAX_ARCHIVE_BYTES=21474836480
EXPORT_MAX_ENTRIES=100000
BACKUP_MIN_FREE_KIB=1048576
EOF
  chmod 600 ".env.$environment"
}

validate_environment() {
  local environment_file="$1"
  local output_file="$2"
  docker compose --profile manual-backup --profile manual-umami-init --profile manual-umami-retention --env-file "$environment_file" -f backend/infra/docker/compose.production.yaml config --format json > "$output_file"
  node - "$output_file" <<'NODE'
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const roleScript = fs.readFileSync("backend/infra/docker/init-app-role.sh", "utf8");
const appRoleFlags = [...roleScript.matchAll(/'(?:CREATE|ALTER) ROLE %I LOGIN PASSWORD %L ([^']+)',\s*\n\s*:'app_user'/g)].map((match) => match[1]);
const backupRoleFlags = [...roleScript.matchAll(/'(?:CREATE|ALTER) ROLE %I LOGIN PASSWORD %L ([^']+)',\s*\n\s*:'backup_user'/g)].map((match) => match[1]);
const hasFlag = (flags, expected) => flags.split(/\s+/).includes(expected);
if (appRoleFlags.length !== 2 || appRoleFlags.some((flags) => !hasFlag(flags, "NOBYPASSRLS") || hasFlag(flags, "BYPASSRLS"))) {
  throw new Error("Application DB role must not bypass row-level security");
}
if (backupRoleFlags.length !== 2 || backupRoleFlags.some((flags) => !hasFlag(flags, "BYPASSRLS") || hasFlag(flags, "NOBYPASSRLS"))) {
  throw new Error("Read-only backup DB role must bypass row-level security so pg_dump cannot omit rows");
}
if (!roleScript.includes("GRANT pg_read_all_data TO :\"backup_user\"")) {
  throw new Error("Backup role must receive read-only access to all database objects");
}
const services = config.services ?? {};
const hasNetwork = (service, network) => Object.prototype.hasOwnProperty.call(service.networks ?? {}, network);
const published = Object.entries(services)
  .filter(([, service]) => (service.ports ?? []).some((port) => port.published))
  .map(([name]) => name);
if (published.length !== 1 || published[0] !== "caddy") {
  throw new Error("Only Caddy may publish host ports; found: " + published.join(", "));
}
for (const name of ["postgres", "umami-db-init", "umami-retention", "migrate", "api", "web", "umami", "worker", "backup"]) {
  if (!services[name]) throw new Error("Missing production service: " + name);
  if ((services[name].ports ?? []).length > 0) {
    throw new Error(name + " must not publish host ports");
  }
}
if (services.umami.image !== "ghcr.io/umami-software/umami:3.5.1") {
  throw new Error("Umami image must be pinned to the reviewed stable release 3.5.1");
}
if (services.umami.environment?.DISABLE_TELEMETRY !== "1" ||
    services.umami.environment?.DISABLE_UPDATES !== "1" ||
    services.umami.environment?.SALT_ROTATION !== "day" ||
    services.umami.environment?.TRUSTED_PROXIES !== "private") {
  throw new Error("Umami privacy and proxy settings are not configured as expected");
}
if (services.umami.environment?.UMAMI_DATABASE_NAME === services.postgres.environment?.POSTGRES_DB ||
    services.umami.environment?.UMAMI_DATABASE_NAME !== services.backup.environment?.UMAMI_DATABASE_NAME ||
    services["umami-db-init"].environment?.UMAMI_DATABASE_NAME !== services.umami.environment?.UMAMI_DATABASE_NAME ||
    services["umami-db-init"].environment?.UMAMI_DATABASE_USER !== services.umami.environment?.UMAMI_DATABASE_USER) {
  throw new Error("Umami runtime, bootstrap and backup must point to the same isolated database");
}
if (!hasNetwork(services.umami, "frontend") || !hasNetwork(services.umami, "database") ||
    hasNetwork(services.umami, "egress") || hasNetwork(services["umami-db-init"], "egress")) {
  throw new Error("Umami must use only internal frontend/database networks and have no direct egress");
}
if (!(services["umami-db-init"].profiles ?? []).includes("manual-umami-init") ||
    !(services["umami-retention"].profiles ?? []).includes("manual-umami-retention") ||
    !(services.backup.profiles ?? []).includes("manual-backup")) {
  throw new Error("Umami DB bootstrap, retention and backup must remain explicit one-shot profile services");
}
if (services["umami-retention"].environment?.UMAMI_RETENTION_DAYS !== "365" ||
    services["umami-retention"].environment?.UMAMI_RETENTION_BATCH_SIZE !== "5000" ||
    services["umami-retention"].environment?.UMAMI_RETENTION_DATABASE_USER !== services["umami-db-init"].environment?.UMAMI_RETENTION_DATABASE_USER ||
    services["umami-retention"].environment?.UMAMI_DATABASE_NAME !== services.umami.environment?.UMAMI_DATABASE_NAME) {
  throw new Error("Umami retention must use the dedicated role, isolated database, 365-day window and 5000-row batches");
}
if (!hasNetwork(services["umami-retention"], "database") ||
    hasNetwork(services["umami-retention"], "egress") ||
    (services["umami-retention"].ports ?? []).length > 0) {
  throw new Error("Umami retention must be an internal-only one-shot database service");
}
const retentionSecrets = (services["umami-retention"].secrets ?? []).map((secret) => typeof secret === "string" ? secret : secret.source);
const initSecrets = (services["umami-db-init"].secrets ?? []).map((secret) => typeof secret === "string" ? secret : secret.source);
if (!retentionSecrets.includes("umami_retention_db_password") ||
    !initSecrets.includes("umami_retention_db_password") ||
    services["umami-db-init"].environment?.UMAMI_RETENTION_DATABASE_PASSWORD_FILE !== "/run/secrets/umami_retention_db_password" ||
    services["umami-retention"].environment?.UMAMI_RETENTION_DATABASE_PASSWORD_FILE !== "/run/secrets/umami_retention_db_password") {
  throw new Error("Umami bootstrap and retention must mount the dedicated retention database secret");
}
const umamiSecrets = (services.umami.secrets ?? []).map((secret) => typeof secret === "string" ? secret : secret.source);
if (!umamiSecrets.includes("umami_db_password") || !umamiSecrets.includes("umami_app_secret")) {
  throw new Error("Umami must read its database password and APP_SECRET from Docker secrets");
}
if (services.backup.environment?.UMAMI_DATABASE_NAME !== services.umami.environment?.UMAMI_DATABASE_NAME) {
  throw new Error("Backup must include the same Umami database used by the runtime");
}
if (services.api.environment?.METRICS_ENABLED !== "false") {
  throw new Error("Production and staging Compose must keep Prometheus metrics explicitly disabled until monitoring infrastructure is provisioned");
}
const nginx = fs.readFileSync("backend/infra/nginx/frontend.conf", "utf8");
const metricsBlock = nginx.split("location = /metrics {")[1]?.split("}")[0] ?? "";
if (!metricsBlock.includes("return 404;") || metricsBlock.includes("proxy_pass")) {
  throw new Error("The public Nginx entry point must return 404 for /metrics without proxying it to the API");
}
const healthcheck = JSON.stringify(services.postgres.healthcheck ?? {});
if (!healthcheck.includes("$POSTGRES_USER") || !healthcheck.includes("$POSTGRES_DB")) {
  throw new Error("PostgreSQL healthcheck must defer variable expansion to the container");
}
const networks = config.networks ?? {};
if (networks.database?.internal !== true || networks.frontend?.internal !== true || networks.backend?.internal !== true) {
  throw new Error("Database, frontend and web/API backend Docker networks must be internal");
}
if (networks.egress?.internal === true) {
  throw new Error("The dedicated provider egress network must allow outbound connections");
}
if (!hasNetwork(services.api, "egress") || !hasNetwork(services.worker, "egress")) {
  throw new Error("Only API and worker need the outbound provider egress network");
}
if (hasNetwork(services.web, "egress") || hasNetwork(services.postgres, "egress") || hasNetwork(services.backup, "egress") || hasNetwork(services.umami, "egress") || hasNetwork(services["umami-db-init"], "egress")) {
  throw new Error("Web, PostgreSQL and backup must not have direct outbound network access");
}
if (services.api.environment?.DATABASE_USER === services.migrate.environment?.DATABASE_USER) {
  throw new Error("API and migration services must use different PostgreSQL roles");
}
if (services.api.environment?.DATABASE_PASSWORD_FILE !== "/run/secrets/postgres_app_password") {
  throw new Error("API must use the application database password secret");
}
if (services.worker.environment?.DATABASE_PASSWORD_FILE !== "/run/secrets/postgres_app_password") {
  throw new Error("Worker must use the application database password secret");
}
if (services.migrate.environment?.DATABASE_PASSWORD_FILE !== "/run/secrets/postgres_admin_password") {
  throw new Error("Migrations must use the separate database administration secret");
}
if (services.backup.environment?.PRIVATE_STORAGE_DRIVER !== "local" ||
    services.api.environment?.PRIVATE_STORAGE_DRIVER !== "local" ||
    services.worker.environment?.PRIVATE_STORAGE_DRIVER !== "local") {
  throw new Error("Production/staging CI must validate local private storage as the default");
}
const backupVolumes = services.backup.volumes ?? [];
if (!backupVolumes.some((volume) =>
  volume.type === "volume" && volume.target === "/private-data" && volume.read_only === true
)) {
  throw new Error("Backup must mount the persistent private-data volume read-only");
}
if (!backupVolumes.some((volume) =>
  volume.type === "bind" && volume.target === "/backups"
)) {
  throw new Error("Backup must write its verified archive pair to the configured host directory");
}
if (services.backup.restart !== "no") {
  throw new Error("The backup container must be one-shot; systemd owns its schedule");
}
if (!(services.backup.profiles ?? []).includes("manual-backup")) {
  throw new Error("The one-shot backup service must only start when explicitly invoked by the host backup job");
}
if (services.backup.environment?.POSTGRES_USER === services.postgres.environment?.POSTGRES_USER) {
  throw new Error("Backup must not use the PostgreSQL administration role");
}
if (services.backup.environment?.POSTGRES_PASSWORD_FILE !== "/run/secrets/postgres_backup_password") {
  throw new Error("Backup must use its own read-only database secret");
}
if (services.postgres.environment?.DATABASE_BACKUP_USER === services.postgres.environment?.POSTGRES_USER) {
  throw new Error("Backup database role must differ from the administration role");
}
if (services.worker.healthcheck?.disable !== true || services.migrate.healthcheck?.disable !== true) {
  throw new Error("Worker and one-shot migrations must not inherit the API HTTP healthcheck");
}
const emailProvider = services.api.environment?.EMAIL_PROVIDER;
if (emailProvider !== "brevo" && emailProvider !== "resend") {
  throw new Error("Production email provider must be explicitly selected as brevo or resend");
}
const selectedEmailSecret = config.secrets?.email_provider_api_key?.file;
if (typeof selectedEmailSecret !== "string" || !selectedEmailSecret.endsWith(`/${emailProvider}_api_key`)) {
  throw new Error("Compose must map only the selected email provider key to email_provider_api_key");
}
for (const serviceName of ["migrate", "api", "worker"]) {
  const service = services[serviceName];
  if (service.environment?.EMAIL_PROVIDER_API_KEY_FILE !== "/run/secrets/email_provider_api_key") {
    throw new Error(`${serviceName} must read the single selected email provider secret`);
  }
  if (service.environment?.BREVO_API_KEY_FILE || service.environment?.RESEND_API_KEY_FILE) {
    throw new Error(`${serviceName} must not receive provider-specific secret file paths`);
  }
  const mountedSecrets = (service.secrets ?? []).map((secret) => typeof secret === "string" ? secret : secret.source);
  if (!mountedSecrets.includes("email_provider_api_key") || mountedSecrets.includes("brevo_api_key") || mountedSecrets.includes("resend_api_key")) {
    throw new Error(`${serviceName} must mount only the shared selected email provider secret`);
  }
}
for (const name of [
  "postgres_admin_password", "postgres_app_password", "postgres_backup_password", "umami_db_password", "umami_retention_db_password", "umami_app_secret", "csrf_secret", "email_provider_api_key",
  "stripe_secret_key", "stripe_webhook_secret", "vapid_private_key",
  "s3_access_key_id", "s3_secret_access_key",
]) {
  if (!config.secrets?.[name]?.file) throw new Error("Missing file-backed Docker secret: " + name);
}
console.log("Network, exposed ports, DB roles, healthcheck and secrets validated.");
NODE
}

create_environment production vivarqo-ci vivarqo.example.test production 30 brevo
validate_environment .env.production "$temporary/production-compose.json"

create_environment staging vivarqo-ci-staging staging.vivarqo.example.test staging 14 resend
validate_environment .env.staging "$temporary/staging-compose.json"

echo "Production and staging Docker Compose configurations are valid."
