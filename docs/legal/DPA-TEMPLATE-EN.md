# Data processing agreement (DPA) template — Vivarqo

**Version:** 0.1-review · **Date:** 10 December 2026  
**Status:** contract template to be completed and signed; it is not an agreement currently in force.

> This template applies only where the customer acts as controller and Vivarqo processes personal data on the customer's behalf. It does not replace a role assessment for each processing activity. Before use, identify the customer/controller, the Vivarqo operator, the annexes and the actual sub-processors.

## 1. Parties and scope

**Controller / Customer:** [legal or full name, legal form, address, tax/VAT number and privacy contact].

**Processor / Vivarqo operator:** [legal or full name, legal form, address, tax/VAT number and privacy contact]. These details must match the actual service operator; they are not pre-filled because they are not available in the repository.

This agreement governs the processing of personal data carried out by the Processor on behalf of the Controller when providing the Vivarqo workspace. It does not govern processing for which Vivarqo determines purposes and means independently, such as its own account management, platform security, support, billing and legal obligations.

## 2. Subject matter, duration and nature of processing

Processing includes hosting, organising, consulting, storing, handling, exporting, deleting and making available data entered by the Controller and its authorised users, for the duration of the service and in accordance with the Controller's documented instructions.

The actual operations depend on the enabled modules and features. The Processor does not use workspace data for advertising, data sales or commercial profiling.

## 3. Data types and data subjects

Potential data categories include identification and contact details, professional information, records and notes, documents, images, inventory and transaction data, and information relating to collaborators, customers, suppliers or other individuals entered by the Controller.

Data subjects may include the Controller's staff and collaborators, customers, suppliers, contacts and other people whose data are entered into the workspace. Animal information is not, by itself, personal data, although it may be associated with an identifiable individual.

The Controller must not enter special-category personal data or human health data unless strictly necessary, lawful and agreed in writing with the Processor in advance.

## 4. Documented instructions

The Processor shall process personal data only:
- to provide the service features requested by the Controller;
- in accordance with the Controller's documented instructions, including those in the service contract and workspace settings;
- to comply with legal obligations applicable to the Processor, informing the Controller before processing unless prohibited by law;
- for security, abuse prevention and the defence of rights, to the extent permitted and documented.

The Processor shall inform the Controller if, in its opinion, an instruction infringes the GDPR or other applicable data-protection law, and may suspend the relevant processing pending clarification.

## 5. Confidentiality and authorised persons

The Processor shall ensure that authorised persons are bound by confidentiality, receive appropriate instructions and access data only to the extent necessary for their duties. Administrative access must be restricted, authenticated and revoked when no longer necessary.

## 6. Security measures

Documented technical and organisational measures in the application architecture include:
- Argon2id password hashing and opaque tokens stored as hashes;
- HttpOnly/SameSite cookies, Secure cookies in production, session revocation and expiry;
- CSRF protection, authorisation checks and rate limiting;
- workspace separation and ownership checks;
- private files with random keys, format/size validation and authenticated downloads;
- secret access through file-mounted container secrets rather than hardcoded source values;
- PostgreSQL backups and tools for encrypted off-site backup, whose actual activation must be verified in the infrastructure;
- a service worker that does not cache private API data.

Infrastructure-dependent controls — disk encryption, bucket protection, S3 versioning/replication, off-site restore, firewall, logging and monitoring — must be verified in the deployment. This list describes application and documented configuration capabilities; it does not certify that every infrastructure control is active.

## 7. Sub-processors

The Controller grants general authorisation to use the sub-processors listed in Annex B, subject to verification and updates to the list. The Processor shall impose substantially equivalent data-protection obligations on sub-processors and remains responsible to the Controller for their obligations, subject to Article 28 GDPR.

The current repository does not identify the VPS provider, actual S3 provider or Restic repository destination. These entities must not be treated as approved sub-processors until their legal names, countries, services and applicable agreements have been established.

The Controller shall be informed of proposed changes to the list with reasonable advance notice, so that it may raise reasoned objections.

## 8. International transfers

The Processor shall not transfer data outside the EEA except on documented instructions and under a mechanism permitted by Chapter V GDPR. Before activation, processing locations, contracting entities, remote access, sub-processors, adequacy decisions or appropriate safeguards and, where needed, transfer impact assessments must be recorded.

This template does not state that all data remain in the EU; actual regions must be verified.

## 9. Assistance with data-subject rights

Taking into account the nature of the processing, the Processor shall assist the Controller, to the extent reasonably and technically possible, with appropriate measures to respond to requests for access, rectification, erasure, restriction, portability and objection. The Processor shall forward requests it receives directly where they concern workspace data and shall not respond on the merits without instructions, unless legally required.

## 10. Personal data breaches

The Processor shall notify the Controller without undue delay after becoming aware of a personal data breach affecting processing carried out on the Controller's behalf, providing available information to support the Controller's assessment of notification and communication duties. The operational channel, contacts and maximum operating timeframe must be completed in Annex C; a 24-hour initial notice after reasonable confirmation of an incident is proposed for review, with subsequent updates.

The Controller remains responsible for assessing and, where required by Article 33 GDPR, notifying the supervisory authority without undue delay and, where feasible, within 72 hours after becoming aware of the breach, and for communicating with affected individuals where Article 34 applies.

## 11. DPIA, supervisory authority and audits

The Processor shall assist the Controller, within the limits of available information, with data protection impact assessments, prior consultations and supervisory-authority requests. It shall make available information necessary to demonstrate compliance with Article 28 and allow reasonable audits on notice, subject to confidentiality, data minimisation and measures protecting other customers' security.

## 12. Return and deletion

Upon termination of the service, the Controller may export data using the functions available before account closure. The Processor shall delete or return personal data processed on behalf of the Controller according to the Controller's documented choice, unless legal obligations require retention.

Deletion from primary systems and object storage must be coordinated with backup retention. Data in backup copies may not be removed immediately and shall be overwritten or deleted according to the retention window documented in Annex C. The Processor must prevent deleted data from being reintroduced into active systems, except during controlled disaster recovery followed by reapplication of recorded deletions.

## 13. Precedence and signatures

This DPA supplements Vivarqo's Terms for the processing activities described. In the event of conflict concerning instructions and protection of data processed on behalf of the Controller, this agreement prevails for the specific processing activity.

**Controller / Customer**  
Name and title: [TO COMPLETE]  
Date and signature: [TO COMPLETE]

**Processor / Vivarqo operator**  
Name and title: [TO COMPLETE]  
Date and signature: [TO COMPLETE]

---

## Annex A — Processing description

- Subject matter: provision of the Vivarqo workspace and selected features.
- Duration: contract term plus the export, deletion and backup windows set out in the privacy notice and retention policy.
- Data subjects: collaborators, customers, suppliers and other individuals whose data the Controller enters.
- Data: identification data, contact details, professional information, notes, documents, images and records entered by the Controller.
- Operations: collection, recording, organisation, storage, consultation, modification, export, disclosure to authorised sub-processors and deletion.

## Annex B — Sub-processors

Use `docs/legal/SUBPROCESSORS.md`. Before signing, complete each provider's full legal name, country, role, service, data categories, processing locations, DPA and transfer mechanism.

## Annex C — Security, incidents and retention

Use `docs/legal/DATA-RETENTION-AND-ERASURE.md` and `docs/legal/INCIDENT-RESPONSE.md`, after approving and implementing all items marked as proposals or requiring verification.
