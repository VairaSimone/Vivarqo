# Privacy notice — Vivarqo

**Version:** 1.0-review  
**Updated:** 10 December 2026  
**Status:** complete review draft; not effective until approved and the controller's identity details are completed.

> **Details to complete before publication:** controller's full legal name or natural-person name, legal form, complete geographic address, tax code and VAT number where applicable, any PEC/certified email address, any required telephone contact, the actual service providers and processing regions. These facts are not contained in the repository and have not been fabricated.

## 1. Controller and contact

The controller is the legal entity or natural person operating Vivarqo. Before final publication, insert the operator's legal name or full name, legal form, registered office or professional address, tax code, VAT number where applicable and contact details. Identify a Data Protection Officer only if formally appointed or legally required.

The public privacy contact is configured through `PRIVACY_CONTACT_EMAIL` and displayed in the application. General support is available through the public Help Center form. The privacy mailbox does not replace the controller's legal identity and geographic contact details.

## 2. Privacy roles

Vivarqo acts as an **independent controller** for account, authentication, platform security, support, service operation and billing data for which it determines purposes and means.

Where a customer uses a workspace to record personal data about its staff, clients, suppliers or other individuals, the customer determines the purposes and Vivarqo processes those data to provide the service, under documented instructions and a data processing agreement (DPA). The actual role depends on each processing activity. Customers must ensure they have an appropriate legal basis and privacy notice for the individuals whose data they enter.

## 3. Categories of data

- **Account and authentication:** display name, email, language, time zone, password hash, email-verification status, accepted Terms version and timestamp, session tokens stored as hashes and technical session data. Passwords are hashed using Argon2id and are not stored in plaintext.
- **Workspace data:** animal and other managed-subject profiles, identifiers, species, lineage, care, feeding, weights, sheds, animal-health records, breeding, incubation, inventory, activities, notes, financial entries, documents, photographs, logs and collaborator data.
- **Documents and media:** PDF, JPEG, PNG and WebP files, metadata, original filename, size, category, notes, expiry dates and storage references. The default production configuration stores files under random keys in persistent private storage managed by the VPS (Docker volume); the database stores references and metadata. The S3 driver is optional.
- **Payments and support:** Stripe customer and subscription identifiers, plan, status and billing period; name, email and messages submitted through support forms; privacy requests and their case history. Full card details are collected by the payment provider's checkout and are not intended to be stored in the application database.
- **Technical data:** user-agent, HMAC hash of the IP address in session records, timestamps, request identifiers, security events, notification attempts and strictly necessary diagnostic data.
- **Optional website analytics:** if you consent, Umami receives visits to public pages only, page titles, referrers limited to the origin (and path for internal links), approved UTM parameters and selected registration-funnel events containing only the selected plan. To generate a pseudonymous session identifier that rotates daily, Umami processes the IP address together with the User-Agent; the IP is not stored as an analytics field. Approximate browser, operating system, device and geographic-area information may be derived. Name, email, account ID, workspace data and animal information are not sent.

Animal-health records are not, by themselves, human health data. Users must not enter human health data, special-category data or unnecessary third-party data in free-text fields.

## 4. Purposes and legal bases

| Purpose | Indicative legal basis to validate for each actual activity |
|---|---|
| Registration, email verification, authentication, workspace, documents, imports/exports and requested features | Performance of a contract or pre-contractual steps |
| Payments, subscriptions and charge management | Performance of a contract |
| Administrative, tax and accounting obligations | Legal obligation |
| Security, abuse prevention, rate limiting, incident management and continuity | Documented and balanced legitimate interests |
| Push notifications requested by a user | User-requested feature and browser/application preferences |
| Optional public-page analytics through Umami | Optional, withdrawable consent, following an affirmative choice in the cookie preferences panel |
| Support and data-subject requests | Contract, legal obligation or documented legitimate interests, as applicable |

The repository does not configure newsletters, advertising or commercial profiling. Umami analytics are not used for advertising or commercial profiling and remain disabled until optional consent is given. The choice can be withdrawn at any time; withdrawal stops future collection but does not erase data already collected. Generic privacy consent is not used as the legal basis for processing necessary to provide the service. The controller must validate the legal basis for each processing activity.

## 5. Required and optional data

Email, credentials and account-essential data are required for registration, verification and access. Data required by a feature are requested when a user chooses to use it. Without essential data, the relevant feature or contract cannot be provided; optional fields may be left blank.

Users must upload only data they are authorised to process and must not enter unnecessary third-party data or confidential information in public fields.

## 6. Recipients and service providers

Data may be processed by authorised personnel and technical providers to the extent necessary. The architecture includes a Docker-managed API, worker and PostgreSQL, persistent private files on the VPS, transactional email, Stripe payments, encrypted Restic backups kept on the same VPS and browser push services. Optional website analytics are handled by Umami self-hosted on the same VPS, using a separate PostgreSQL database; this does not add a third-party analytics SaaS provider. The S3 driver is optional and is not active in the default configuration.

The repository does not yet identify the VPS/hosting company or the DNS operator. Their legal names and countries must be added to the sub-processor register before final publication. If S3 is enabled in the future, that provider must also be identified.

The email provider is selected through `EMAIL_PROVIDER`: production Compose defaults to Brevo, while the code also supports Resend. The actual provider depends on server configuration. Stripe handles checkout and the subscription portal; its privacy role and applicable contracting entity must be verified in the Stripe account. Sentry is optional and must not be described as active unless `SENTRY_DSN` is configured. Prometheus and Alertmanager are not currently included in production infrastructure.

Browser push services may receive endpoints and encrypted payloads to deliver notifications; the actual recipient depends on the browser and device. Application payloads omit animal names, custom titles and health details.

Umami is reached by the application through a same-origin path and by administrators through a dedicated subdomain. Its tracker loads only after consent and collects only public pages and the events described in section 3. The IP address is processed to calculate the pseudonymous session identifier and may also appear in technical infrastructure logs. The VPS/hosting company and physical region have not yet been identified and must be verified: the absence of an external analytics provider does not mean that hosting involves no data processing or responsibility.

## 7. Processing locations and international transfers

The database, private files and backups are stored in the configured VPS infrastructure; its provider, physical region and any support access must be verified against the provider contract and control panel. Email, Stripe, DNS and push services depend on their respective configurations and contracts. We do not claim that all data remains in the European Economic Area without verifying all providers and subprocessors.

Before activation, processing locations, contracting entities, sub-processors and transfers outside the EEA must be verified. Where required, transfers must rely on an adequacy decision or appropriate safeguards, such as standard contractual clauses, together with an assessment of applicable supplementary measures.

## 8. Retention periods

- Application sessions: 30 days of inactivity, with an absolute 90-day limit; expired sessions are removed by the retention worker.
- Email-verification tokens: 24 hours; password-reset tokens: 60 minutes. Expired or consumed tokens are removed by the worker.
- CSRF cookies: 24 hours.
- ZIP exports: 24-hour expiry; the worker removes the private object and its record after expiry.
- Imports and their previews/reports: an expiry is recorded on the job and the worker deletes expired jobs; the specific period is set when the job is created.
- Completed, failed or obsolete Web Push delivery attempts: 90 days.
- Umami analytics: the database is cleaned daily and retains the latest 365 days of events and analytics data. The analytics dump is separate from application backups and is kept in a single Restic snapshot, replaced after the new backup has been verified. If cleanup or backup fails, the last valid snapshot may temporarily contain data older than 365 days. This configuration remains subject to production activation and the controller's approval.
- Production backups: encrypted Restic snapshots with retention of 7 daily, 5 weekly and 12 monthly snapshots when the systemd timer is enabled. Each snapshot includes Vivarqo and Umami PostgreSQL dumps and private files. Analytics data deleted from the primary database may remain in backups until the relevant snapshot expires.
- Privacy requests, server logs, payment-provider accounting records and the technical tombstone created on account deletion: separate criteria which the controller must approve and configure before claiming complete erasure from all systems.

The Restic repository is stored on the same VPS filesystem: it is not an off-site copy and does not protect against loss of the disk or host. Backups may contain data already deleted from primary systems until the copies expire. If the S3 driver is enabled, object protection requires a separate backup procedure.

## 9. Data-subject rights

Subject to the GDPR, individuals may request access, rectification, erasure, restriction, portability and objection; they may also withdraw consent where processing is based on consent, without affecting the lawfulness of prior processing. A complaint may be lodged with the Italian Data Protection Authority or the competent supervisory authority.

Requests may be sent to the privacy contact or through the authenticated in-app Privacy Center. Requests are tracked by status and history. The controller normally responds within one month; in complex cases the period may be extended by a further two months, with notice within the first month. Proportionate additional information may be requested to verify identity.

## 10. Account deletion

Account deletion requires the current password and an explicit confirmation. The backend first attempts to cancel the Stripe subscription, removes private files and deletes the main workspace records, sessions, notifications and document references; it then replaces the account identity with a pseudonymised technical record. If private-file deletion or subscription cancellation fails, the operation is not completed.

Backups and third-party archives are not rewritten instantly by live account deletion; they follow their respective retention windows and provider rules. Documents subject to legal retention duties may be kept to the strictly necessary extent.

## 11. Security and automated decisions

Application code includes Argon2id password hashing, random tokens stored as hashes, HttpOnly/SameSite cookies and Secure cookies in production, CSRF protection, authorisation checks, rate limiting, file-type and size-limited uploads, and authenticated access to private files. The service worker caches the application shell and static assets and does not intercept API routes or the metrics endpoint.

Disk encryption, S3 replication, Prometheus/Alertmanager monitoring or a particular VPS provider are not represented as active controls: those measures depend on infrastructure configuration and must be verified on the live server. The service does not use automated decision-making or profiling producing legal or similarly significant effects on users.

## 12. Children and updates

Vivarqo is a management service intended for people able to enter contractual obligations and is not designed for children. The operator must define access conditions for any underage users before launch.

The notice version and update date appear in its heading. Material changes will be communicated through appropriate means.

## 13. References

Regulation (EU) 2016/679 (GDPR), Italian Personal Data Protection Code and applicable electronic-communications legislation. This notice must be checked against actual processing activities and provider agreements.
