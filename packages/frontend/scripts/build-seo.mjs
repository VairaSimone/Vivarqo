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

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function replaceMeta(html, attribute, key, value) {
  const pattern = new RegExp('<meta\\\\s+' + attribute + '="' + key + '"\\\\s+content="[^"]*"\\\\s*/?>');
  const replacement = '<meta ' + attribute + '="' + key + '" content="' + escapeAttribute(value) + '" />';
  if (!pattern.test(html)) throw new Error("Missing meta tag: " + attribute + "=" + key);
  return html.replace(pattern, replacement);
}

function replaceLink(html, rel, href, hreflang) {
  const pattern = hreflang
    ? new RegExp('<link\\\\s+rel="alternate"\\\\s+hreflang="' + hreflang + '"\\\\s+href="[^"]*"\\\\s*/?>')
    : new RegExp('<link\\\\s+rel="' + rel + '"\\\\s+href="[^"]*"\\\\s*/?>');
  const replacement = hreflang
    ? '<link rel="alternate" hreflang="' + hreflang + '" href="' + escapeAttribute(href) + '" />'
    : '<link rel="' + rel + '" href="' + escapeAttribute(href) + '" />';
  if (!pattern.test(html)) throw new Error("Missing link tag: " + rel + (hreflang ? "/" + hreflang : ""));
  return html.replace(pattern, replacement);
}

function fillTemplate(template, locale, metadata, markup) {
  const structuredData = JSON.stringify(metadata.structuredData).replaceAll("<", "\\\\u003c");
  let html = template
    .replace('<html lang="it">', '<html lang="' + locale + '">')
    .replace("__VIVARQO_DESCRIPTION__", escapeAttribute(metadata.description))
    .replace("__VIVARQO_SOCIAL_TITLE__", escapeAttribute(metadata.socialTitle))
    .replace("__VIVARQO_SOCIAL_DESCRIPTION__", escapeAttribute(metadata.socialDescription))
    .replace("__VIVARQO_SOCIAL_LOCALE__", escapeAttribute(metadata.socialLocale))
    .replaceAll("__VIVARQO_CANONICAL__", escapeAttribute(metadata.canonicalUrl))
    .replaceAll("__VIVARQO_HREFLANG_IT__", escapeAttribute(metadata.italianAlternateUrl))
    .replaceAll("__VIVARQO_HREFLANG_EN__", escapeAttribute(metadata.englishAlternateUrl))
    .replace("__VIVARQO_MANIFEST__", escapeAttribute(metadata.manifestUrl))
    .replace("__VIVARQO_TITLE__", escapeAttribute(metadata.title))
    .replace("__VIVARQO_JSON_LD__", structuredData);
  const marker = bodyStart + bodyEnd;
  if (!html.includes(marker)) throw new Error("Missing pre-rendered body placeholder");
  html = html.replace(marker, bodyStart + markup + bodyEnd);
  if (html.includes("__VIVARQO_")) throw new Error("Unresolved SEO placeholder in index.html");
  return html;
}

function replaceBody(html, markup) {
  const start = html.indexOf(bodyStart);
  const end = html.indexOf(bodyEnd, start + bodyStart.length);
  if (start < 0 || end < 0) throw new Error("Could not find pre-rendered body markers in built HTML");
  return html.slice(0, start) + bodyStart + markup + html.slice(end);
}

function buildEnglishHtml(italianHtml, italianMetadata, englishMetadata, englishMarkup) {
  let html = italianHtml.replace('<html lang="it">', '<html lang="en">');
  html = html.replace("<title>" + italianMetadata.title + "</title>", "<title>" + englishMetadata.title + "</title>");
  html = replaceMeta(html, "name", "description", englishMetadata.description);
  html = replaceMeta(html, "property", "og:title", englishMetadata.socialTitle);
  html = replaceMeta(html, "property", "og:description", englishMetadata.socialDescription);
  html = replaceMeta(html, "property", "og:locale", englishMetadata.socialLocale);
  html = replaceMeta(html, "property", "og:url", englishMetadata.canonicalUrl);
  html = replaceMeta(html, "name", "twitter:title", englishMetadata.socialTitle);
  html = replaceMeta(html, "name", "twitter:description", englishMetadata.socialDescription);
  html = replaceLink(html, "canonical", englishMetadata.canonicalUrl);
  html = replaceLink(html, "alternate", englishMetadata.italianAlternateUrl, "it");
  html = replaceLink(html, "alternate", englishMetadata.englishAlternateUrl, "en");
  html = replaceLink(html, "alternate", englishMetadata.italianAlternateUrl, "x-default");
  html = html.replace('<link rel="manifest" href="/manifest.webmanifest" />', '<link rel="manifest" href="/manifest.en.webmanifest" />');
  const jsonLdPattern = new RegExp('<script id="seo-structured-data" type="application/ld\\\\+json">[\\\\s\\\\S]*?<\\\\/script>');
  const jsonLd = '<script id="seo-structured-data" type="application/ld+json">' + JSON.stringify(englishMetadata.structuredData).replaceAll("<", "\\\\u003c") + "</script>";
  if (!jsonLdPattern.test(html)) throw new Error("Missing structured data script in built HTML");
  html = html.replace(jsonLdPattern, jsonLd);
  return replaceBody(html, englishMarkup);
}

function verifyOutput(html, locale, expectedTitle, expectedHeading, canonical) {
  const checks = [
    ["HTML language", 'lang="' + locale + '"'],
    ["page title", "<title>" + expectedTitle + "</title>"],
    ["H1", expectedHeading],
    ["canonical", 'rel="canonical" href="' + canonical + '"'],
    ["structured data", '"@type":"SoftwareApplication"'],
    ["alternate languages", 'hreflang="it"'],
  ];
  for (const [label, expected] of checks) {
    if (!html.includes(expected)) throw new Error("SEO output validation failed (" + label + ", " + locale + ")");
  }
  if (html.includes("__VIVARQO_")) throw new Error("Unresolved SEO placeholder in built HTML");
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
let publicMetadataForLocale;
try {
  ({ LandingPage } = await ssrServer.ssrLoadModule("/src/features/LandingPage.tsx"));
  ({ publicMetadataForLocale } = await ssrServer.ssrLoadModule("/src/lib/public-metadata.ts"));
} finally {
  await ssrServer.close();
}

const renderLanding = (locale) => renderToStaticMarkup(createElement(LandingPage, {
  locale,
  onNavigate: () => undefined,
  onLocaleChange: () => undefined,
}));

const italianMarkup = renderLanding("it");
const englishMarkup = renderLanding("en");
const italianMetadata = publicMetadataForLocale("it", "/");
const englishMetadata = publicMetadataForLocale("en", "/");
const italianSource = fillTemplate(originalTemplate, "it", italianMetadata, italianMarkup);

try {
  await writeFile(indexPath, italianSource, "utf8");
  await build({
    configFile: resolve(frontendRoot, "vite.config.ts"),
    root: frontendRoot,
  });

  const builtItalianHtml = await readFile(resolve(distPath, "index.html"), "utf8");
  const builtEnglishHtml = buildEnglishHtml(builtItalianHtml, italianMetadata, englishMetadata, englishMarkup);
  await mkdir(resolve(distPath, "en"), { recursive: true });
  await writeFile(resolve(distPath, "en", "index.html"), builtEnglishHtml, "utf8");

  const sitemap = await readFile(resolve(distPath, "sitemap.xml"), "utf8");
  const robots = await readFile(resolve(distPath, "robots.txt"), "utf8");
  const indexNowKey = await readFile(resolve(distPath, "indexnow-key.txt"), "utf8");
  if (!sitemap.includes("https://vivarqo.it/") || !sitemap.includes("https://vivarqo.it/en/")) {
    throw new Error("Generated sitemap does not contain both landing page locales");
  }
  if (!robots.includes("https://vivarqo.it/sitemap.xml")) throw new Error("robots.txt does not advertise sitemap.xml");
  if (!/^[a-f0-9]{32}\\s*$/.test(indexNowKey)) throw new Error("IndexNow key file is missing or malformed");

  verifyOutput(builtItalianHtml, "it", italianMetadata.title, "Meno fogli. Più controllo.", italianMetadata.canonicalUrl);
  verifyOutput(builtEnglishHtml, "en", englishMetadata.title, "Less paperwork. More control.", englishMetadata.canonicalUrl);
  console.log("SEO build verified: Italian and English pre-rendered landing pages, canonical/hreflang, SoftwareApplication JSON-LD, sitemap, robots.txt and IndexNow key.");
} finally {
  await writeFile(indexPath, originalTemplate, "utf8");
}
