# Vivarqo subscription plans

## Public pricing

- Free: €0.
- Premium monthly: €4.99, recurring every month.
- Premium annual: €49.99, recurring every year.

The free plan keeps core animal-care, feeding, shedding, weight, calendar, reminders, reproduction, inventory, finance, import/export and QR/public-share workflows available. Its initial quotas are 15 animals, 30 active documents and 512 MiB of **combined private storage**.

Premium removes the animal-count and document-count quotas, but it does not provide unlimited storage: the default allowance is **2 GiB per account**. Premium also includes up to **2 additional active collaborators**. Unexpired pending invitations reserve a collaborator slot, so an owner cannot send unlimited invitations and let all of them join later.

Private-storage usage is the sum of:
- Active document file sizes.
- Main animal photos.
- Egg photos.

Replacing a photo subtracts the old file before checking the new one; deleting a photo frees its recorded size immediately. A soft-deleted document continues to consume storage until the background deletion worker confirms that the private object has been removed. Existing photos created before size tracking are measured from local storage or with an S3-compatible HEAD request and their byte size is persisted before quota checks. Temporary generated export archives are not part of the account allowance because they expire automatically.

The 512 MiB Free allowance is shared across documents and photos. The 30-document quota and the 10 MiB per-document upload ceiling remain independent; photo uploads have a 5 MiB per-image ceiling. Feeding, weight, shed, health, reproduction, reminder, finance and other business-history records remain unlimited and do not consume private-file storage.

Quotas are enforced by the API, not by the frontend. Set `BILLING_FREE_MAX_ANIMALS`, `BILLING_FREE_MAX_DOCUMENTS`, `BILLING_FREE_MAX_STORAGE_BYTES`, `BILLING_PREMIUM_MAX_STORAGE_BYTES` and `BILLING_PREMIUM_MAX_COLLABORATORS` to adjust the product limits. A storage value of zero means unlimited; the Premium default should remain 2147483648 (2 GiB). A collaborator value of zero disables invitations. Keep `BILLING_ACCESS_MODE=unrestricted`: subscription-required mode is a separate global access switch and is not appropriate for the free-first product model.

## Stripe setup

Create a Vivarqo Premium product in the Stripe Dashboard and create two recurring EUR prices:

1. €4.99 with interval `month`.
2. €49.99 with interval `year`.

Copy the resulting Price IDs into the runtime environment:

- `STRIPE_PRICE_MONTHLY_ID=price_...`
- `STRIPE_PRICE_ANNUAL_ID=price_...`

Use Test Mode Price IDs and Test Mode credentials in staging. Use Live Mode IDs and credentials only in production. Never commit Stripe secret keys or webhook signing secrets.

Configure a Stripe webhook pointing to `/api/v1/webhooks/stripe` and subscribe to:

- `checkout.session.completed`
- `checkout.session.expired`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `charge.refunded`
- `charge.dispute.created`
- `charge.dispute.closed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

Configure the Stripe Customer Portal so customers can update payment methods and cancel subscriptions. The application grants Premium only after a verified subscription event supplies a recognized Price ID and a valid paid-through period.

The deployed API validates that both recurring Price IDs are configured. Checkout accepts only `monthly` or `annual`; it never accepts an arbitrary client-supplied Stripe Price ID.


## QR print templates — one-time purchases

The Minimal QR download is free and includes the "By Vivarqo.it" signature. Ten additional print layouts are sold as one-time purchases through Stripe Checkout (EUR, card payment): Classic €1.49, Registry €1.49, Breeder €1.99, Botanical €1.99, Terracotta €1.99, Specimen €1.99, Aquatic €2.29, Vintage €2.29, Nocturne €2.49 and Fair / Expo €4.99. Prices are defined server-side in the QR template catalogue; the browser never chooses a Stripe amount or Price ID.

A paid template is unlocked for the purchasing account only after a signed Stripe webhook confirms a paid one-time Checkout session whose account, template, currency and amount match the server catalogue. The entitlement is account-wide, not animal-specific: the `qr_template_purchases` record is associated with `user_id` and `template_id`, with no `animal_id`, so one confirmed purchase can be used to print labels for every animal in that account, including animals added later. From each animal profile, the user independently chooses the layout, visible identity fields, print dimensions and number of copies; changing the choice for one print does not consume another purchase. Fair / Expo is a separate full-page design: one animal per A4 or A3 portrait page, with the public description and only the identity fields enabled on that animal's public profile. The animal photo is printed only if the public-share allowlist includes `photo`; the QR must point to an active public profile and internal sign-in-only QR links are blocked for this format. The whitelisted `qr_template_kind=public` return context restores the public-share QR; arbitrary return query parameters are rejected. The browser redirect never grants access; after returning, the client queries the authenticated `checkout-status` endpoint and reopens the QR picker. The return URL preserves whether checkout started from the internal QR or the public-share QR; public returns reload the existing share URL and its field allowlist rather than switching to an internal QR. When webhook delivery is delayed, the UI stays in a processing state and keeps polling instead of claiming success.

Every attempt is stored as a separate purchase row. The account purchase history includes pending, paid, expired, failed, refunded and disputed records. A full refund (`charge.refunded`) revokes the associated unlock; partial refunds do not. The refunded template can be purchased again. A new dispute (`charge.dispute.created`) suspends the associated entitlement; `charge.dispute.closed` restores it when the merchant wins, or revokes it when the dispute is lost. Enable these events on the Stripe webhook in addition to all Checkout and subscription/invoice events.

After a paid webhook, Vivarqo queues a transactional confirmation email through its existing email outbox, including template, amount and payment reference, provided the account email is verified. The Checkout PaymentIntent also receives `receipt_email`; Stripe's successful-payment receipt setting must be enabled in the Stripe Dashboard for Stripe to send its own receipt. Delivery of Vivarqo emails remains subject to the configured email provider/outbox worker.

**Tax / VAT treatment for Italian transactions.** The operator has stated that they apply the Italian *regime forfetario*. For transactions territorially relevant in Italy and covered by that regime, VAT is not charged to the customer as a separate VAT amount; this is not a reduced 0% VAT rate. The legal reference is Article 1(58)(a) of Law 190/2014 through 31 December 2026 and Article 234(1)(a) of Legislative Decree 117/2026 from 1 January 2027. Checkout charges the fixed EUR catalogue amount and does not use `automatic_tax` or Stripe Tax. **Important: the current QR Checkout does not collect or validate billing country and does not technically block purchases from consumers outside Italy.** No foreign VAT is calculated automatically. The QR offer is intended for transactions territorially relevant in Italy; do not market or accept cross-border consumer sales until the digital-supply classification, place-of-supply rules, applicable EU threshold/OSS obligations and technical country/tax controls have been checked with the tax adviser. Define the required fiscal document/receipt process separately; a Stripe payment receipt is not automatically an invoice or a certified Italian commercial receipt.

The editor additionally supports five high-contrast colour palettes, a custom heading and footer line, and independent toggles for the Vivarqo signature, public/internal scope and scan instruction. The QR symbol remains square, dark and surrounded by its four-module quiet zone; custom palettes never place artwork over the code.

Classic QR labels are generated locally in the browser as vector SVG. The dialog supports custom dimensions from 30 × 30 mm to 120 × 120 mm and prints multiple labels on A4 with crop marks. Fair / Expo uses a dedicated print document with one full-page A4 or A3 portrait flyer per animal; the browser print dialog can save the entire batch as a single PDF. Neither format is a server-generated PDF. Expo accepts only active public animal links and prints a photo only through the public photo endpoint when `photo` is enabled. Private identifiers, notes, health records and location data are not included in Expo flyers. Validate final sizes, margins, contrast and scan reliability with physical prints and the target printer before commercial release.
