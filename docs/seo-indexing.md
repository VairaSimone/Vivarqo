# Search indexing and SEO deployment

The production site uses `https://vivarqo.it` as its canonical origin. The SEO build emits an Italian landing page at `/` and an English landing page at `/en/`, with reciprocal `hreflang` alternates. Both are rendered to HTML during the frontend build, so crawlers receive the landing content before running JavaScript.

## Search Console

1. Add the **Domain** property `vivarqo.it` in [Google Search Console](https://search.google.com/search-console).
2. Publish Google's TXT verification record at the DNS zone apex (`@` or the DNS provider's empty host field), unless Search Console explicitly provides a different host.
3. After verification, submit `https://vivarqo.it/sitemap.xml`.
4. Use URL Inspection on `https://vivarqo.it/` and `https://vivarqo.it/en/`; request indexing after the production deployment is live.
5. Review Page indexing and Crawl stats after Google has had time to crawl the site. Submission is a discovery hint, not a guarantee of indexing or ranking.

## Bing and IndexNow

1. Add and verify `vivarqo.it` in [Bing Webmaster Tools](https://www.bing.com/webmasters/).
2. Submit `https://vivarqo.it/sitemap.xml`.
3. Every successful production deployment submits the current sitemap URLs to the IndexNow endpoint. The public verification key is served at `https://vivarqo.it/indexnow-key.txt`; it is not a secret.

The post-deploy IndexNow step is best-effort: a temporary IndexNow outage must not roll back or fail a completed production deployment.

## URL indexing policy

- The public landing page, help centre and legal documents are indexable. The sitemap is generated during the frontend build from the same public-route registry used to pre-render those pages, in both languages.
- Localized public URLs use `/en/` for English and the root path for Italian.
- Authentication, account, billing and workspace routes are excluded from the sitemap and receive `noindex,nofollow`.
- Public animal-share links also receive `noindex,nofollow` and are intentionally excluded from the sitemap. A share link is public for people who have it, but should not automatically expose owner-managed animal information to search engines.
- API and operational endpoints are disallowed in `robots.txt`.

## Important

Do not add private dashboard routes or per-user animal-share URLs to the sitemap. When a new public marketing/help/legal page is introduced, add it to `publicRoutes` in `packages/frontend/scripts/build-seo.mjs`, add its route-specific metadata to `packages/frontend/src/lib/public-metadata.ts`, and add a test for its indexability. The build then emits the sitemap automatically.
