# Umami Analytics — Vivarqo operations

**Version:** 1.0 · **Updated:** 12 December 2026

## Architecture

- Upstream image pinned to `ghcr.io/umami-software/umami:3.5.1`.
- Umami runs as its own container and uses a dedicated PostgreSQL database and login role (`vivarqo_umami`) on the existing PostgreSQL server. It does not use the Vivarqo application schema or credentials.
- No host port is published for Umami or PostgreSQL. The dashboard is reverse-proxied by Caddy at `https://stats.vivarqo.it`; the browser tracker is served first-party through Vivarqo's Nginx path `/umami/`.
- Umami is connected only to the internal Docker `frontend` and `database` networks. Telemetry and update checks are disabled. `SALT_ROTATION=day` rotates the pseudonymous visitor identifier daily; `TRUSTED_PROXIES=private` trusts the proxy address ranges configured as private by Umami.
- The Umami image is configured with an externally mounted stable `APP_SECRET` and database password. Do not rotate `umami_app_secret` casually: it invalidates existing Umami sessions.

## First production activation

1. Before deployment, create DNS record `stats.vivarqo.it` pointing to the production VPS. Configure AAAA only if IPv6 routing and firewall access are actually working.
2. On the VPS, in `/opt/vivarqo/app`, run:
   ```bash
   sudo bash backend/scripts/init-umami-secrets.sh /etc/vivarqo/prod/secrets
   ```
   Existing secrets are retained. The script creates only missing `umami_db_password`, `umami_app_secret` and `umami_retention_db_password` files.
3. In `.env.production`, set:
   ```env
   UMAMI_DOMAIN=stats.vivarqo.it
   UMAMI_DATABASE_NAME=vivarqo_umami
   UMAMI_DATABASE_USER=vivarqo_umami
   UMAMI_RETENTION_DATABASE_USER=vivarqo_umami_retention
   UMAMI_RETENTION_DAYS=365
   UMAMI_RETENTION_BATCH_SIZE=5000
   UMAMI_WEBSITE_ID=
   ```
4. Merge the reviewed feature branch into `main`, then use the manual GitHub Actions workflow to deploy its full commit SHA. The workflow provisions the database, creates a pre-deploy backup and starts Umami with Caddy.
5. Open `https://stats.vivarqo.it`. The initial Umami administrator is `admin` / `umami`; change the password immediately and store it in a password manager.
6. Create a website for the canonical public domain `vivarqo.it` in Umami. Copy the generated Website ID into `UMAMI_WEBSITE_ID` in the VPS's `.env.production`.
7. Trigger another deployment. Vite embeds the Website ID at build time; a container restart alone is not enough.
8. Test the banner choice and the preference control on `/legal/cookies`. Verify that no `/umami/` requests occur before opting in, that public pageviews and selected signup events arrive after opting in, and that requests stop after withdrawal.

## Events currently collected

Pageviews are manually sent only for this exact route allowlist:
- `/`
- `/help`
- `/login`
- `/register`
- `/legal/privacy`
- `/legal/cookies`
- `/legal/terms`
- `/legal/accessibility`

The frontend filters query strings to the UTM allowlist (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`). The referrer is reduced to an origin for external sites and to origin plus path for internal navigation. Custom events:
- `signup_cta_clicked` with the selected plan.
- `registration_submitted` with the selected plan, emitted only after the registration API call succeeds.

No user email, display name, account ID, workspace record, animal name, health record, document, or billing identifier is sent. Authenticated application routes, public animal QR pages and token-based authentication/reset pages are intentionally excluded.

## Backup and restore

The backup container creates a matched staging set using the same timestamp: `vivarqo-<timestamp>.dump`, `umami-<timestamp>.dump`, `vivarqo-<timestamp>.files.tar`, plus SHA-256 sidecars. The host Restic job stores the Vivarqo dump and private-file archive in the normal application history (7 daily, 5 weekly and 12 monthly snapshots), excluding Umami dumps. It stores the Umami dump separately and keeps only the latest successfully verified analytics snapshot. A failed cleanup or upload does not prune the previous valid Umami snapshot. Umami data are in PostgreSQL, not a Docker volume. Restore takes an application snapshot and, optionally, the latest-only Umami snapshot independently; legacy combined snapshots remain readable.

To restore the current analytics database together with an application snapshot, list both groups:
```bash
sudo bash -c 'set -a; . /etc/vivarqo/local-backup.env; set +a; restic snapshots --tag vivarqo'
sudo bash -c 'set -a; . /etc/vivarqo/local-backup.env; set +a; restic snapshots --tag umami'
```
Set `RESTIC_SNAPSHOT` to the chosen application snapshot ID and `RESTIC_UMAMI_SNAPSHOT` to the latest Umami snapshot ID before invoking `restore-postgres-restic.sh`. The two snapshots are independent, so the analytics snapshot may be newer than the application recovery point. If `RESTIC_UMAMI_SNAPSHOT` is omitted, the script can still verify a legacy combined snapshot that contains its matching Umami dump.

## Retention and privacy operations

The deployment configures a daily 365-day retention job for the Umami 3.5.1 PostgreSQL schema. It deletes expired website events and event properties, session data and links, revenue/heatmap records, session replays and saved replay references, old error events/issues, rate-limit buckets and sessions with no remaining dependent records. Deletion is performed in bounded batches (default 5,000 rows per table and pass); each statement commits separately so a failure is retryable. The job fails closed if the Umami analytics schema is partial or has drifted. A dedicated database role can read/delete only the allowlisted analytics tables; it cannot insert, update, truncate, create or administer objects.

Before declaring the policy effective, the controller must approve the 365-day period and obtain professional privacy review. The live database is cleaned before each daily Umami dump. Restic keeps only the newest verified Umami snapshot, separately from application recovery history. The old analytics snapshot is pruned only after its replacement is uploaded successfully; therefore, when cleanup or backup fails, the last valid recovery point can temporarily retain records older than 365 days. Withdrawal of consent stops future collection but does not erase the visitor's historical records immediately; those records expire under this schedule. Umami dashboard statistics are queried from retained source data rather than maintained as an independent permanent analytics archive.

Also verify the hosting provider, physical region, access to logs and data-processing terms before finalising the privacy documentation.

Umami does not use browser cookies for its normal tracking flow, but this alone does not determine the applicable legal requirements. The tracker is kept opt-in in Vivarqo. Review the live build, requests, reverse proxy and consent behaviour before considering this integration operational.

## Upgrades

Upgrade only after reviewing the upstream release notes and checking compatibility with PostgreSQL, tracker protocol, environment variables and schema migrations. Pin the exact image tag, update the Compose validation assertion, test on staging, confirm a Restic backup, then deploy. Do not switch to `latest`.
