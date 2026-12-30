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
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

Configure the Stripe Customer Portal so customers can update payment methods and cancel subscriptions. The application grants Premium only after a verified subscription event supplies a recognized Price ID and a valid paid-through period.

The deployed API validates that both recurring Price IDs are configured. Checkout accepts only `monthly` or `annual`; it never accepts an arbitrary client-supplied Stripe Price ID.


## QR print templates — one-time purchases

The Minimal QR download is free and includes the "By Vivarqo.it" signature. Additional print layouts are sold as one-time purchases through Stripe Checkout (EUR, card payment): Classic €1.49, Breeder €1.99, Botanical €1.99 and Registry €1.49. Prices are defined server-side in the QR template catalogue; the browser never chooses a Stripe amount or Price ID.

A paid template is permanently unlocked for the account that completed payment. Access is granted only after a signed Stripe Checkout webhook confirms a paid one-time session whose account, template, currency and amount match the server catalogue. Browser redirects never grant access. Configure the Stripe endpoint to deliver `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`, in addition to the existing subscription and invoice events.

QR labels are generated locally in the browser as SVG. Public-share labels include only fields explicitly enabled in that public share; private notes, health records and location data are not included.
