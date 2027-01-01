import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

function uniqueSitemapUrls(xml, origin) {
  const urls = [];
  let cursor = 0;
  while (true) {
    const start = xml.indexOf("<loc>", cursor);
    if (start < 0) break;
    const end = xml.indexOf("</loc>", start + 5);
    if (end < 0) throw new Error("Malformed sitemap: a loc element is not closed");
    const url = xml.slice(start + 5, end).trim();
    if (url && !urls.includes(url)) urls.push(url);
    cursor = end + 6;
  }
  if (urls.length === 0) throw new Error("The sitemap does not contain any URLs");
  for (const url of urls) {
    const parsed = new URL(url);
    if (parsed.origin !== origin || parsed.protocol !== "https:") {
      throw new Error("Sitemap URL is outside the configured HTTPS host: " + url);
    }
  }
  return urls;
}

export async function submitIndexNow(originValue) {
  const origin = new URL(originValue).origin;
  const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const keyPath = resolve(repoRoot, "packages/frontend/public/indexnow-key.txt");
  const key = (await readFile(keyPath, "utf8")).trim();
  if (!/^[a-f0-9]{32}$/.test(key)) throw new Error("IndexNow key file is missing or malformed");

  const sitemapResponse = await fetch(origin + "/sitemap.xml", { headers: { accept: "application/xml,text/xml" } });
  if (!sitemapResponse.ok) throw new Error("Could not download sitemap: HTTP " + sitemapResponse.status);
  const urls = uniqueSitemapUrls(await sitemapResponse.text(), origin);

  const response = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      host: new URL(origin).host,
      key,
      keyLocation: origin + "/indexnow-key.txt",
      urlList: urls,
    }),
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error("IndexNow rejected the URL submission (HTTP " + response.status + "): " + details);
  }
  return { submitted: urls.length, status: response.status };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const origin = process.argv[2] || process.env.VIVARQO_PUBLIC_ORIGIN || "https://vivarqo.it";
  try {
    const result = await submitIndexNow(origin);
    console.log("IndexNow accepted " + result.submitted + " public URLs (HTTP " + result.status + ").");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "IndexNow submission failed");
    process.exitCode = 1;
  }
}
