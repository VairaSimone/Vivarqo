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
   sudo bash backend/scripts/init-production-secrets.sh /etc/vivarqo/prod/secrets
   ```
   Existing secrets are retained. The script creates only missing `umami_db_password` and `umami_app_secret` files.
3. In `.env.production`, set:
   ```env
   UMAMI_DOMAIN=stats.vivarqo.it
   UMAMI_DATABASE_NAME=vivarqo_umami
   UMAMI_DATABASE_USER=vivarqo_umami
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

The existing backup profile now produces a matched set using the same timestamp:
- `vivarqo-<timestamp>.dump`
- `umami-<timestamp>.dump`
- `vivarqo-<timestamp>.files.tar`
- SHA-256 sidecars for all three.

The local Restic pipeline validates both PostgreSQL dumps and the private-file archive before encryption. The daily retention policy remains 7 daily, 5 weekly and 12 monthly snapshots. The Umami DB is not backed up as a Docker volume: its content is in PostgreSQL. The restore verification script accepts legacy snapshots from before Umami existed, and validates Umami archives when present.

## Retention and privacy operations

The self-hosted Umami installation has no automatic analytics retention configured by this deployment. Unless a separate retention job is approved and implemented, analytics data remain in the database until manually deleted. Deleting rows from the live database does not immediately purge Restic snapshots; historical events may remain until relevant snapshots expire.

Before finalising the privacy documentation:
- approve a concrete analytics retention period;
- implement and test the corresponding cleanup procedure for raw event/session data and derived aggregates;
- define how deletion requests or withdrawal relate to previously collected aggregate statistics;
- verify the hosting provider, physical region, access to logs and data-processing terms.

Umami does not use browser cookies for its normal tracking flow, but this alone does not determine the applicable legal requirements. The tracker is kept opt-in in Vivarqo. Review the live build, requests, reverse proxy and consent behaviour before considering this integration operational.

## Upgrades

Upgrade only after reviewing the upstream release notes and checking compatibility with PostgreSQL, tracker protocol, environment variables and schema migrations. Pin the exact image tag, update the Compose validation assertion, test on staging, confirm a Restic backup, then deploy. Do not switch to `latest`.
