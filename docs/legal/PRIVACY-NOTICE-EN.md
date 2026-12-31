# Privacy Notice — Vivarqo

**Version:** 1.1  
**Last updated:** 31 December 2026

## 1. Data controller and contact details

The data controller is **Simone Vaira**, an individual operating under Italian VAT number **13308020018**.

**Registered address:** Via Varaita 10, 10126 Turin (TO), Italy.  
**Certified email (PEC):** simonevaira@postecertifica.it.  
**Email for privacy communications:** the email contact displayed in Vivarqo's Privacy Center.

Requests concerning personal data may be sent to the PEC address, the privacy email address or through the authenticated in-app Privacy Center.

## 2. Privacy roles

Simone Vaira acts as an independent controller for data relating to Vivarqo account registration and management, authentication, platform security, support, service operation and contractual and billing relationships.

When a customer uses a workspace to record personal information about collaborators, customers, suppliers or other individuals, the customer generally determines the purposes and means of that processing and acts as controller. Vivarqo processes those data on the customer's behalf and in accordance with the customer's instructions, to the extent necessary to provide the service. In those cases, the respective roles and obligations are also governed by the applicable Data Processing Agreement (DPA).

The customer must have a valid legal basis, provide individuals with the required information and enter only data it is authorised to process. The allocation of roles depends on the actual processing activity and not merely on the type of account.

## 3. Categories of personal data processed

- **Account and authentication:** display name, email address, language, time zone, password hash, email-verification status, accepted Terms version and timestamp, session tokens stored as hashes and technical session information. Passwords are not stored in plaintext: the backend uses Argon2id password hashing.
- **Workspace data:** animal and managed-subject profiles, identifiers, species, morphology, lineage, sex, dates, care, feeding, weights, sheds, animal-health information, breeding, incubation, aquariums, aviaries, inventory, activities, reminders, notes, financial entries and collaborator information. Animal-health information is not, in itself, human health data.
- **Documents and media:** PDF files and JPEG, PNG and WebP images, photographs, original filenames, file sizes, categories, notes, expiry dates and storage metadata. Private files are stored in the storage space associated with the IONOS server; the database contains the related references and metadata.
- **Public sharing:** when a user enables a public link to an animal profile, the system may display, according to the fields selected by the user, the animal's name, species, morph, sex, date of birth, photograph and description. The page is accessible to anyone who has the link, and the user can revoke the share.
- **Payments, purchases and support:** Stripe customer and subscription identifiers, plan, status and billing period; for one-time QR layout purchases, the layout identifier, amount and currency, Stripe Checkout Session and PaymentIntent identifiers, transaction status (including pending, paid, expired, failed, refunded or disputed), event dates and references needed to handle refunds and disputes. The email address and the minimum information included in purchase-confirmation communications are also processed. This category also includes names, email addresses, categories and message contents submitted through support forms, as well as privacy requests, case status and communication history. Full card details are handled by the payment provider's checkout and are not stored in the application database.
- **Consumer contract acceptances and declarations:** the version, source and date/time of Terms acceptance; for QR purchases, the linked layout and purchase, any separate request for immediate supply and acknowledgement of loss of withdrawal rights, its exact text/version and timestamp; for online withdrawal, the contract type and reference, description and conclusion date, declared name, verified email, declaration text, server timestamp, case status and receipt/operator communication references. The immediate-supply declaration is a consumer-law declaration, not GDPR consent for analytics or marketing.
- **Notifications and technical data:** push-notification endpoints, technical keys required for encrypted delivery, preferences, categories and delivery attempts; User-Agent, browser and device information, timestamps, request identifiers, security events and diagnostic data. IP addresses may be processed in infrastructure logs; in application session records, the value used is HMAC-hashed.
- **Optional analytics:** if the user gives consent, Umami receives information about approved public pages only, page title, referrer limited to the origin (and path for internal links), approved UTM parameters and selected registration events containing only the selected plan. The IP address and User-Agent are processed to generate a pseudonymous identifier that rotates daily. Name, email, account identifier, workspace data and animal information are not sent.

## 4. Purposes and legal bases

| Purpose | Legal basis |
|---|---|
| Registration, email verification, authentication, accounts, workspaces and requested features | Performance of a contract or pre-contractual steps requested by the individual, Article 6(1)(b) GDPR |
| Payments, subscriptions and one-time QR layout purchases | Performance of a contract, Article 6(1)(b) GDPR |
| Online withdrawal declarations and digital-supply/Terms acceptance evidence | Performance of a contract, Article 6(1)(b); legal obligation, Article 6(1)(c), and establishment/exercise/defence of legal claims, Article 6(1)(f), where applicable and limited to what is necessary |
| Invoicing and administrative, tax and accounting obligations | Legal obligation, Article 6(1)(c) GDPR |
| Fraud prevention, payment-dispute handling and the establishment, exercise or defence of legal claims | Controller's legitimate interests, Article 6(1)(f) GDPR, limited to what is necessary and subject to balancing |
| Security, abuse prevention, account protection, incident management and service continuity | Controller's legitimate interests, Article 6(1)(f) GDPR |
| Support and privacy requests | Contract performance, legal obligation or legitimate interests in documented request handling, as applicable |
| Push notifications requested by the user | Delivery of the requested feature and user preferences, together with browser/device permission |
| Aggregate analytics on public pages through Umami | Optional and withdrawable consent, Article 6(1)(a) GDPR |

The Umami tracker is not loaded before the user makes an affirmative choice. Consent to analytics can be withdrawn at any time; withdrawal stops future collection but does not automatically erase data already collected. Newsletters, behavioural advertising and commercial profiling are not configured.

## 5. Provision of personal data

Identity and contact data required for registration and access are necessary to create and use an account. Data requested for a specific feature are necessary to provide that feature. Failure to provide mandatory data may prevent registration, performance of the contract or use of the requested feature; optional fields may be left blank.

Users must enter only data they are authorised to process and should avoid entering human health data, special categories of personal data or unnecessary third-party information in free-text fields.

## 6. Public sharing of profiles

The sharing feature allows users to create a public link to an animal profile and choose which fields to display. Anyone with the link can view the selected data without signing in. Shared pages are marked not to be indexed by search engines, but this setting does not guarantee confidentiality or prevent recipients from copying or forwarding the link.

The user who enables sharing is responsible for selecting the published data and must ensure that they are entitled and have a legal basis to make those data accessible. The link can be disabled through the sharing-management features. The link may also be represented by a QR code printed on a label: anyone scanning that code can reach the same public page and view the fields enabled by the user. Printing and physically distributing the label do not make the share private.

## 7. Recipients and service providers

The VPS infrastructure and application hosting provider is **IONOS SE**. Application containers, the PostgreSQL database, private files, the Umami service and configured Restic backups are hosted on IONOS infrastructure. The physical server location depends on the data centre associated with the IONOS service purchased by the controller.

For subscriptions and one-time QR layout purchases, Vivarqo uses **Stripe Checkout**; the Stripe portal is also available for subscription management. Stripe receives the data needed to create the payment session, verify payment and, where enabled, handle receipts, refunds and disputes. Data entered into the Stripe-hosted flow are processed under that service's notices and terms. Stripe's privacy role may vary according to the specific operation and purposes involved.

Transactional emails (such as email verification, account recovery and service communications) are sent through the provider configured for Vivarqo: **Brevo** in the deployment's default configuration; the software also supports **Resend** if selected. The provider receives the data needed to send the message, such as email address, sender, subject and message content.

Push notifications are delivered through the push services associated with the browser and operating system selected by the user. Those services may receive the device endpoint and encrypted payload required for delivery. Application-generated push messages do not include animal names, custom titles or health details.

Umami analytics are self-hosted on IONOS infrastructure and use a separate PostgreSQL database; no external analytics SaaS provider is configured. Access to data is limited to authorised personnel and providers that need it to deliver the services.

## 8. Processing locations and international transfers

Application data, databases, private files and backups are stored on IONOS infrastructure in the location associated with the server selected by the controller in its IONOS account. The physical location and any technical access from other locations depend on the product, data centre and contractual terms actually enabled.

Stripe, the configured email provider and browser push services process data under their respective terms, privacy notices and locations. Processing or transfers outside the European Economic Area may occur in connection with those services. Where required by the GDPR, such transfers are based on an adequacy decision or appropriate safeguards, including standard contractual clauses and any applicable supplementary measures.

Individuals may ask the controller for further information about providers, processing locations and safeguards applied to transfers.

## 9. Retention periods

- **Workspace data, documents and photographs:** for the duration of the account and according to the operations requested by the user, subject to legal obligations and data needed to protect rights.
- **Application sessions:** 30 days of inactivity, with an absolute limit of 90 days.
- **Email-verification tokens:** 24 hours.
- **Password-reset tokens:** 60 minutes.
- **CSRF cookies:** 24 hours.
- **ZIP exports:** 24 hours; after expiry, the worker removes the private file and its record.
- **Imports and previews/reports:** until the expiry recorded on the job; the period depends on the type of import and feature used.
- **Completed, failed or obsolete push-delivery attempts:** 90 days. Push subscriptions remain linked to the account until the user disables them, removes the device or the endpoint becomes invalid.
- **Umami analytics:** scheduled cleanup configured for a 365-day retention period. The related dump is stored in a separate Restic analytics snapshot, retaining the latest verified snapshot; if cleanup or creation of a new backup fails, the last valid snapshot may temporarily contain older data.
- **Application Restic backups:** configured retention of 7 daily, 5 weekly and 12 monthly snapshots. Backups are encrypted and stored on the same IONOS server and VPS filesystem; they are not an off-site copy. Data deleted from primary systems may remain in backups until the snapshots expire or are replaced.
- **Privacy requests:** for as long as necessary to handle them, demonstrate the actions taken and protect the rights of the controller and individuals.
- **Technical and security logs:** according to security, diagnostic and service-continuity needs and the infrastructure's log-rotation settings.
- **Commercial and contractual evidence (QR purchases, Terms acceptances, withdrawal declarations and Premium contracts):** while the relationship is active, minimum information needed to verify the contract, acceptance, payment and handling of refunds, disputes and contractual rights is retained. When an account is deleted, this evidence is detached from the account and tombstone; temporary Checkout URLs and return paths are also cleared from QR purchase records. The branch applies a technical expiry of ten years from account deletion and the worker removes detached rows after that expiry. This is a conservative technical limit that must be checked against the accounting, tax and legal-claims obligations that actually apply; it does not mean every Stripe technical identifier must be retained for ten years. Withdrawal declarations with status `received` or `processing` and their related QR/Premium contract records remain retained beyond expiry until the case reaches a terminal status.
- **Accounting and tax data:** for the periods required by applicable law.

## 10. Data-subject rights

Subject to the conditions and limits set out in the GDPR, individuals may request access to their personal data, rectification, erasure, restriction of processing and data portability, and may object to processing based on legitimate interests. Where processing is based on consent, individuals may withdraw it at any time without affecting the lawfulness of processing before withdrawal.

Requests may be sent to the certified email address (PEC) **simonevaira@postecertifica.it**, to the privacy email address shown on this page or through Vivarqo's authenticated Privacy Center. The controller responds without undue delay and normally within one month of receipt. In complex cases or where there are numerous requests, the period may be extended by a further two months; the individual will be informed within the first month and given the reasons for the extension.

Where there are reasonable doubts, the controller may request additional information strictly necessary to verify the identity of the requester. Individuals also have the right to lodge a complaint with the **Italian Data Protection Authority** (https://www.garanteprivacy.it) or the competent supervisory authority.

## 11. Account and data deletion

Account deletion requires authentication with the current password and explicit confirmation. The backend first attempts to cancel the Stripe subscription; if the provider does not confirm cancellation, the procedure is stopped. The procedure then removes private files and the main management records, sessions, tokens, notifications, push subscriptions and document references. Minimum evidence of QR purchases, Terms acceptance, withdrawal declarations and Premium contracts is detached from the account and tombstone; temporary Checkout URLs and return paths are also cleared from QR purchase records. The branch applies a technical expiry of ten years from account deletion and the worker removes detached rows after that expiry. The period and individual fields retained must be confirmed against the specific accounting, tax and legal-claims obligations that apply. The pseudonymised user record (tombstone) does not yet have a documented automatic expiry.

If file deletion or subscription cancellation fails, the procedure is not considered complete and must be retried or handled through support.

Deletion from primary systems does not immediately modify existing backups or independent provider archives. Backup copies follow the retention periods stated above; data that must be retained for tax, accounting or legal-claim purposes may be kept for the strictly necessary period.

## 12. Security of processing

The service applies technical and organisational measures appropriate to the nature of the data and the risks of processing. Measures implemented in the software include Argon2id password hashing, hashed token storage, HttpOnly and Secure session cookies in production, CSRF protection, authorisation checks, request rate limiting, uploaded-file validation and authenticated access to private documents.

Restic backups are encrypted. This encryption applies to backup copies and does not automatically mean that the live server disk or volumes are encrypted. Access to infrastructure and data is restricted to authorised persons.

## 13. Children and updates to this notice

Vivarqo is a management service intended for people able to validly enter into the contractual obligations associated with its use and is not specifically designed for children. Persons who lack the required legal capacity may use the service only with the assistance or authorisation of their legal representative, where required.

This notice may be updated when features, processing activities or service providers change. The version and update date are shown at the beginning of the page. Users will be informed of material changes through appropriate means and, where required, renewed consent will be requested.
