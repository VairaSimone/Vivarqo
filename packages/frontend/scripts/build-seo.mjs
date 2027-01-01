import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build, createServer } from "vite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const indexPath = resolve(frontendRoot, "index.html");
const distPath = resolve(frontendRoot, "dist");
const bodyStart = "<!--VIVARQO_SEO_BODY_START-->";
const bodyEnd = "<!--VIVARQO_SEO_BODY_END-->";
const publicRoutes = ["/help", "/legal/privacy", "/legal/cookies", "/legal/terms", "/legal/accessibility"];

function xmlEscape(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function generateSitemap(publicMetadataForLocale) {
  const routes = ["/", ...publicRoutes];
  const entries = routes.flatMap((route) => {
    const italianPath = route;
    const englishPath = route === "/" ? "/en/" : "/en" + route + "/";
    return ["it", "en"].map((locale) => {
      const metadata = publicMetadataForLocale(locale, locale === "en" ? englishPath : italianPath);
      if (!metadata.indexable || !metadata.canonicalUrl || !metadata.italianAlternateUrl || !metadata.englishAlternateUrl) {
        throw new Error("Cannot include a non-indexable route in sitemap: " + locale + route);
      }
      return [
        "  <url>",
        "    <loc>" + xmlEscape(metadata.canonicalUrl) + "</loc>",
        '    <xhtml:link rel="alternate" hreflang="it" href="' + xmlEscape(metadata.italianAlternateUrl) + '" />',
        '    <xhtml:link rel="alternate" hreflang="en" href="' + xmlEscape(metadata.englishAlternateUrl) + '" />',
        '    <xhtml:link rel="alternate" hreflang="x-default" href="' + xmlEscape(metadata.italianAlternateUrl) + '" />',
        "  </url>",
      ].join(String.fromCharCode(10));
    });
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    "</urlset>",
    "",
  ].join(String.fromCharCode(10));
}

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function replaceOpeningTag(html, prefix, replacement) {
  const start = html.indexOf(prefix);
  if (start < 0) throw new Error("Missing HTML element: " + prefix);
  const end = html.indexOf(">", start);
  if (end < 0) throw new Error("Malformed HTML element: " + prefix);
  return html.slice(0, start) + replacement + html.slice(end + 1);
}

function removeElement(html, prefix, closingTag) {
  const start = html.indexOf(prefix);
  if (start < 0) return html;
  const end = html.indexOf(closingTag, start);
  if (end < 0) throw new Error("Malformed HTML element: " + prefix);
  return html.slice(0, start) + html.slice(end + closingTag.length);
}

function setMeta(html, attribute, key, value) {
  const prefix = '<meta ' + attribute + '="' + key + '"';
  return replaceOpeningTag(html, prefix, '<meta ' + attribute + '="' + key + '" content="' + escapeAttribute(value) + '" />');
}

function setLink(html, prefix, replacement) {
  return replaceOpeningTag(html, prefix, replacement);
}

function replaceBody(html, markup) {
  const start = html.indexOf(bodyStart);
  const end = html.indexOf(bodyEnd, start + bodyStart.length);
  if (start < 0 || end < 0) throw new Error("Could not find pre-rendered body markers");
  return html.slice(0, start) + bodyStart + markup + html.slice(end);
}

function renderIndexTemplate(template, metadata, markup) {
  let html = template;
  html = html.replace('<html lang="it">', '<html lang="it">');
  html = setMeta(html, "name", "description", metadata.description);
  html = setMeta(html, "name", "robots", metadata.robots);
  html = setMeta(html, "property", "og:title", metadata.socialTitle);
  html = setMeta(html, "property", "og:description", metadata.socialDescription);
  html = setMeta(html, "property", "og:locale", metadata.socialLocale);
  html = setMeta(html, "property", "og:url", metadata.canonicalUrl);
  html = setMeta(html, "name", "twitter:title", metadata.socialTitle);
  html = setMeta(html, "name", "twitter:description", metadata.socialDescription);
  html = html.replace("__VIVARQO_TITLE__", escapeAttribute(metadata.title));
  html = html.replace("__VIVARQO_DESCRIPTION__", escapeAttribute(metadata.description));
  html = html.replace("__VIVARQO_SOCIAL_TITLE__", escapeAttribute(metadata.socialTitle));
  html = html.replace("__VIVARQO_SOCIAL_DESCRIPTION__", escapeAttribute(metadata.socialDescription));
  html = html.replace("__VIVARQO_SOCIAL_LOCALE__", escapeAttribute(metadata.socialLocale));
  html = html.replaceAll("__VIVARQO_CANONICAL__", escapeAttribute(metadata.canonicalUrl));
  html = html.replaceAll("__VIVARQO_HREFLANG_IT__", escapeAttribute(metadata.italianAlternateUrl));
  html = html.replaceAll("__VIVARQO_HREFLANG_EN__", escapeAttribute(metadata.englishAlternateUrl));
  html = html.replace("__VIVARQO_MANIFEST__", metadata.manifestUrl);
  html = html.replace("__VIVARQO_JSON_LD__", JSON.stringify(metadata.structuredData).replaceAll("<", "\\u003c"));
  html = replaceBody(html, markup);
  if (html.includes("__VIVARQO_")) throw new Error("Unresolved SEO placeholder in index.html");
  return html;
}

function applyPageMetadata(baseHtml, locale, metadata, markup) {
  let html = baseHtml;
  html = html.replace('<html lang="it">', '<html lang="' + locale + '">');
  const titleStart = html.indexOf("<title>");
  const titleEnd = html.indexOf("</title>", titleStart);
  if (titleStart < 0 || titleEnd < 0) throw new Error("Missing document title");
  html = html.slice(0, titleStart) + "<title>" + escapeAttribute(metadata.title) + "</title>" + html.slice(titleEnd + 8);

  html = setMeta(html, "name", "description", metadata.description);
  html = setMeta(html, "name", "robots", metadata.robots);
  html = setMeta(html, "property", "og:title", metadata.socialTitle);
  html = setMeta(html, "property", "og:description", metadata.socialDescription);
  html = setMeta(html, "property", "og:locale", metadata.socialLocale);
  html = setMeta(html, "property", "og:url", metadata.canonicalUrl ?? "https://vivarqo.it" + (locale === "en" ? "/en" : ""));
  html = setMeta(html, "name", "twitter:title", metadata.socialTitle);
  html = setMeta(html, "name", "twitter:description", metadata.socialDescription);

  if (metadata.canonicalUrl && metadata.italianAlternateUrl && metadata.englishAlternateUrl) {
    html = setLink(html, '<link rel="canonical"', '<link rel="canonical" href="' + metadata.canonicalUrl + '" />');
    html = setLink(html, '<link rel="alternate" hreflang="it"', '<link rel="alternate" hreflang="it" href="' + metadata.italianAlternateUrl + '" />');
    html = setLink(html, '<link rel="alternate" hreflang="en"', '<link rel="alternate" hreflang="en" href="' + metadata.englishAlternateUrl + '" />');
    html = setLink(html, '<link rel="alternate" hreflang="x-default"', '<link rel="alternate" hreflang="x-default" href="' + metadata.italianAlternateUrl + '" />');
  } else {
    html = removeElement(html, '<link rel="canonical"', ">");
    html = removeElement(html, '<link rel="alternate" hreflang="it"', ">");
    html = removeElement(html, '<link rel="alternate" hreflang="en"', ">");
    html = removeElement(html, '<link rel="alternate" hreflang="x-default"', ">");
  }

  html = setLink(html, '<link rel="manifest"', '<link rel="manifest" href="' + metadata.manifestUrl + '" />');
  if (metadata.structuredData) {
    const script = '<script id="seo-structured-data" type="application/ld+json">' + JSON.stringify(metadata.structuredData).replaceAll("<", "\\u003c") + "</script>";
    const start = html.indexOf('<script id="seo-structured-data"');
    const end = html.indexOf("</script>", start);
    if (start < 0 || end < 0) throw new Error("Missing structured data script");
    html = html.slice(0, start) + script + html.slice(end + 9);
  } else {
    html = removeElement(html, '<script id="seo-structured-data"', "</script>");
  }
  return replaceBody(html, markup);
}

function createPrivateAppShell(baseHtml) {
  let html = baseHtml;
  html = html.replace('<html lang="it">', '<html lang="it">');
  html = setMeta(html, "name", "robots", "noindex,nofollow");
  html = setMeta(html, "name", "description", "Area applicativa riservata di Vivarqo.");
  html = setMeta(html, "property", "og:title", "Vivarqo");
  html = setMeta(html, "property", "og:description", "Area applicativa riservata di Vivarqo.");
  const titleStart = html.indexOf("<title>");
  const titleEnd = html.indexOf("</title>", titleStart);
  if (titleStart < 0 || titleEnd < 0) throw new Error("Missing document title in private app shell");
  html = html.slice(0, titleStart) + "<title>Vivarqo</title>" + html.slice(titleEnd + 8);
  html = removeElement(html, '<link rel="canonical"', ">");
  html = removeElement(html, '<link rel="alternate" hreflang="it"', ">");
  html = removeElement(html, '<link rel="alternate" hreflang="en"', ">");
  html = removeElement(html, '<link rel="alternate" hreflang="x-default"', ">");
  html = removeElement(html, '<script id="seo-structured-data"', "</script>");
  return replaceBody(html, "");
}

function verifyOutput(html, locale, metadata, expectedHeading) {
  const required = [
    '<html lang="' + locale + '">',
    "<title>" + metadata.title + "</title>",
    expectedHeading,
    'rel="canonical" href="' + metadata.canonicalUrl + '"',
    'hreflang="it"',
  ];
  for (const value of required) {
    if (!html.includes(value)) throw new Error("Static SEO page validation failed for " + locale + ": " + value);
  }
  if (html.includes("__VIVARQO_")) throw new Error("Unresolved SEO placeholder in static output");
}

const originalTemplate = await readFile(indexPath, "utf8");
const ssrServer = await createServer({
  root: frontendRoot,
  configFile: resolve(frontendRoot, "vite.config.ts"),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

let LandingPage;
let LegalPage;
let HelpCenterPage;
let publicMetadataForLocale;
try {
  ({ LandingPage } = await ssrServer.ssrLoadModule("/src/features/LandingPage.tsx"));
  ({ LegalPage } = await ssrServer.ssrLoadModule("/src/features/LegalPage.tsx"));
  ({ HelpCenterPage } = await ssrServer.ssrLoadModule("/src/features/HelpCenterPage.tsx"));
  ({ publicMetadataForLocale } = await ssrServer.ssrLoadModule("/src/lib/public-metadata.ts"));
} finally {
  await ssrServer.close();
}

const render = (element) => renderToStaticMarkup(element);
const renderLanding = (locale) => render(createElement(LandingPage, {
  locale,
  onNavigate: () => undefined,
  onLocaleChange: () => undefined,
}));
const renderPublicRoute = (route, locale) => route === "/help"
  ? render(createElement(HelpCenterPage, { locale, navigate: () => undefined, publicMode: true }))
  : render(createElement(LegalPage, { path: route, locale, navigate: () => undefined }));

const italianMetadata = publicMetadataForLocale("it", "/");
const englishMetadata = publicMetadataForLocale("en", "/en/");
const italianMarkup = renderLanding("it");
const italianSource = renderIndexTemplate(originalTemplate, italianMetadata, italianMarkup);

try {
  await writeFile(indexPath, italianSource, "utf8");
  await build({
    configFile: resolve(frontendRoot, "vite.config.ts"),
    root: frontendRoot,
  });

  const baseHtml = await readFile(resolve(distPath, "index.html"), "utf8");
  const englishMarkup = renderLanding("en");
  const englishHtml = applyPageMetadata(baseHtml, "en", englishMetadata, englishMarkup);
  await mkdir(resolve(distPath, "en"), { recursive: true });
  await writeFile(resolve(distPath, "en", "index.html"), englishHtml, "utf8");

  const staticPages = [];
  for (const route of publicRoutes) {
    for (const locale of ["it", "en"]) {
      const languageRoute = locale === "en" ? "/en" + route : route;
      const metadata = publicMetadataForLocale(locale, languageRoute);
      const markup = renderPublicRoute(route, locale);
      const pageHtml = applyPageMetadata(baseHtml, locale, metadata, markup);
      const outputDirectory = resolve(distPath, locale === "en" ? "en" + route : route.slice(1));
      await mkdir(outputDirectory, { recursive: true });
      await writeFile(resolve(outputDirectory, "index.html"), pageHtml, "utf8");
      staticPages.push({ locale, route, html: pageHtml, metadata });
    }
  }

  const appHtml = createPrivateAppShell(baseHtml);
  await writeFile(resolve(distPath, "app.html"), appHtml, "utf8");

  const sitemap = generateSitemap(publicMetadataForLocale);
  await writeFile(resolve(distPath, "sitemap.xml"), sitemap, "utf8");
  const robots = await readFile(resolve(distPath, "robots.txt"), "utf8");
  const indexNowKey = await readFile(resolve(distPath, "indexnow-key.txt"), "utf8");
  const sitemapUrlCount = (sitemap.match(/<loc>/g) ?? []).length;
  if (sitemapUrlCount !== (publicRoutes.length + 1) * 2) {
    throw new Error("Generated sitemap has an unexpected number of public URLs");
  }
  if (!sitemap.includes("https://vivarqo.it/") || !sitemap.includes("https://vivarqo.it/en/")) {
    throw new Error("Generated sitemap does not contain both landing page locales");
  }
  if (!sitemap.includes("https://vivarqo.it/en/legal/privacy/")) {
    throw new Error("Generated sitemap is missing localized public routes");
  }
  if (!robots.includes("https://vivarqo.it/sitemap.xml")) throw new Error("robots.txt does not advertise sitemap.xml");
  if (!/^[a-f0-9]{32}$/.test(indexNowKey)) throw new Error("IndexNow key file is missing or malformed");

  verifyOutput(baseHtml, "it", italianMetadata, "Il gestionale per allevatori.");
  verifyOutput(englishHtml, "en", englishMetadata, "Animal breeding and care.");
  for (const page of staticPages) {
    if (!page.html.includes('rel="canonical" href="' + page.metadata.canonicalUrl + '"')) {
      throw new Error("Missing route canonical for " + page.locale + page.route);
    }
    if (!page.html.includes(page.metadata.title)) throw new Error("Missing route-specific title for " + page.locale + page.route);
  }
  if (!appHtml.includes('name="robots" content="noindex,nofollow"') || appHtml.includes('rel="canonical"')) {
    throw new Error("Private application fallback must be noindex and must not declare a canonical URL");
  }
  console.log("SEO build verified: prerendered IT/EN landing, help and legal pages; route canonicals/hreflang; SoftwareApplication JSON-LD; noindex app fallback; sitemap, robots.txt and IndexNow key.");
} finally {
  await writeFile(indexPath, originalTemplate, "utf8");
}
