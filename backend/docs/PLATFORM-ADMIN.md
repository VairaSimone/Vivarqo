# Platform administrators

Platform administration is deliberately separate from collaborator roles inside a user's workspace.

## Bootstrap the first administrator

Create a normal Vivarqo account first, verify its email, then run this command on the application host with the API's production environment and database credentials loaded:

```bash
pnpm --filter @vivarqo/api admin:set -- admin@example.com admin
```

The account must exist, be active and have a verified email. This command is intended for an operator with shell/database access; there is no public registration or profile setting that can grant platform-admin privileges.

Grant another administrator by running the same command with their verified account email. Revoke a role with:

```bash
pnpm --filter @vivarqo/api admin:set -- admin@example.com user
```

The command is serialized in PostgreSQL, writes an audit event and refuses to demote the last active platform administrator. A deleted or blocked account cannot be promoted.

## Support console

Platform administrators can open **Amministrazione piattaforma** from the app navigation. The console lists accounts and lets administrators inspect animal profiles and recent care, health, document metadata, inventory, task and finance records. Viewing a user's support detail is recorded in the audit log.

Administrators can grant/revoke the platform role and block/unblock non-admin accounts. Blocking revokes all current sessions; a blocked account cannot sign in. An administrator must first be demoted before the account can be blocked.

The support console does not expose passwords, session tokens, authentication tokens, private object-storage keys or raw document files. Account data remains owned by the original user; the console is a read-only support view apart from the explicit role and account-status actions.

## Entitlements

Platform administrators do not require a subscription, have no animal/document/storage quotas, and see every paid QR layout as unlocked. This does not alter Stripe payment history or mark a subscription as paid.

## Platform announcements

The support console includes a campaign composer for service announcements by email, push notification, or both. Administrators can filter by account language, subscription status, whether the account has animal profiles, email verification, registration date, and whether platform administrators should be included.

The audience preview counts active, non-deleted accounts eligible for the selected channel. Blocked/deleted accounts are always excluded. Email is queued only for verified addresses with service email enabled; push is queued only for accounts with push enabled and at least one registered device. The delivery workers re-check channel preferences, account status and push quiet hours before delivery.

Each campaign stores Italian and English copy and is queued for background processing in batches of 100 accounts. Batch progress and delivery-queue counts are visible in the recent-campaign list. The campaign creation and audience filters are recorded in the platform audit log. Campaigns are announcements/service communications, not a bulk marketing or newsletter system.
