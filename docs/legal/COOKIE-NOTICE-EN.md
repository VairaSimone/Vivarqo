# Cookies and similar technologies notice — Vivarqo

**Version:** 1.0-review  
**Updated:** 10 December 2026  
**Status:** complete review draft; not effective until the deployed build and domain have been checked.

## 1. Scope and optional-service status

This notice covers cookies and similar technologies, including localStorage, service workers, identifiers and network requests. The application's `OPTIONAL_COOKIE_SERVICES` registry currently contains no optional analytics or marketing services. The banner is informational and records acknowledgment; it does not collect generic consent for tools that are not present.

Actual classification must be checked against the deployed build and domain. Components added outside the repository may change the inventory.

## 2. Session cookie

In production, the session cookie is named `__Host-vivarqo_session`. It is HttpOnly, Secure, SameSite=Lax and restricted to the `/` path. The session expires after 30 days of inactivity, is renewed when less than one week remains and cannot exceed 90 days from creation. The cookie is necessary to authenticate the user and maintain the session.

In local development the name is `vivarqo_session` and the Secure attribute depends on the environment. The cookie contains an opaque random token; the database stores only its hash.

## 3. CSRF cookie

In production, the cookie is named `__Host-vivarqo_csrf`. It is HttpOnly, Secure, SameSite=Lax, restricted to `/` and lasts 24 hours. The corresponding token is returned by the CSRF endpoint and must be sent back in the `X-CSRF-Token` header for browser state-changing requests. It is a security control, not an advertising identifier.

In local development the name is `vivarqo_csrf`.

## 4. Local storage and service worker

The localStorage key `vivarqo:cookie-preferences` stores the notice version, timestamp and banner acknowledgment only. It does not store marketing preferences because no optional services are registered. Clearing browser data removes this entry and may cause the banner to appear again.

The PWA service worker caches the application shell and static assets to support interface loading. The code explicitly excludes `/api/`, `/api` and `/metrics` requests from cache handling; private account data are not stored in the service-worker cache.

## 5. Third parties, analytics and monitoring

The reviewed frontend code does not configure Google Analytics, advertising pixels, tag managers or other optional marketing services. Payments use Stripe Checkout; transactional email uses the configured provider; Web Push uses browser endpoints. These flows are also described in the privacy notice and provider register.

Sentry is optional for server-side error monitoring. Prometheus and Alertmanager are not included in production Compose, and `/metrics` is disabled and blocked by Nginx. If analytics, advertising or non-essential tracking services are added in future, this notice and the banner must be updated and those tools blocked until valid consent is obtained where required.

## 6. Managing preferences

Because the optional-service registry is empty, the interface shows a “Got it” button. This action records acknowledgment only and does not enable optional technologies.

If the registry is populated in future, accept, reject and customise controls must be equally easy to use, optional tools must remain off by default and withdrawal must remain accessible. The notice and preference version must be updated together.

## 7. Checks on the deployed version

The classification above is based on source code and must be checked against the actual deployed build and domain: cookies before and after login, local/session storage, network requests, scripts, CDN, hosting, error monitoring and browser services. Any infrastructure differences override this repository review and require an updated notice.

## 8. Contact

For questions about cookies and similar technologies, use the privacy contact published in the application or the Help Center form.

References: Article 122 of the Italian Personal Data Protection Code, the ePrivacy Directive and the Italian Data Protection Authority's cookie guidelines of 10 June 2021.
