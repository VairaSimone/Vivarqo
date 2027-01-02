import type { Locale } from "./domain";

export const PUBLIC_SITE_ORIGIN = "https://vivarqo.it";

export type PublicMetadata = {
  title: string;
  description: string;
  socialTitle: string;
  socialDescription: string;
  socialLocale: string;
  manifestUrl: string;
  canonicalUrl: string | null;
  italianAlternateUrl: string | null;
  englishAlternateUrl: string | null;
  robots: string;
  structuredData: Record<string, unknown> | null;
  indexable: boolean;
};

type PathMetadata = { title: string; description: string };

const legalMetadata: Record<string, Record<Locale, PathMetadata>> = {
  "/legal/privacy": {
    it: { title: "Informativa privacy | Vivarqo", description: "Informazioni sul trattamento dei dati personali quando utilizzi Vivarqo, sui tuoi diritti e sui contatti privacy." },
    en: { title: "Privacy notice | Vivarqo", description: "Information about personal data processing when using Vivarqo, your rights and privacy contacts." },
  },
  "/legal/cookies": {
    it: { title: "Informativa cookie | Vivarqo", description: "Informazioni sui cookie e sulle tecnologie utilizzate dal sito e dall'applicazione Vivarqo." },
    en: { title: "Cookie notice | Vivarqo", description: "Information about cookies and technologies used by the Vivarqo website and application." },
  },
  "/legal/terms": {
    it: { title: "Termini e condizioni | Vivarqo", description: "Termini e condizioni per la registrazione e l'utilizzo del gestionale Vivarqo." },
    en: { title: "Terms and conditions | Vivarqo", description: "Terms and conditions for registering for and using the Vivarqo management software." },
  },
  "/legal/accessibility": {
    it: { title: "Dichiarazione di accessibilità | Vivarqo", description: "Informazioni sull'accessibilità del sito e dell'applicazione Vivarqo e su come inviare segnalazioni." },
    en: { title: "Accessibility statement | Vivarqo", description: "Information about accessibility of the Vivarqo website and application and how to report an issue." },
  },
};

const homeMetadata: Record<Locale, PathMetadata> = {
  it: {
    title: "Vivarqo — Gestionale per allevatori e appassionati",
    description: "Gestionale per allevatori e appassionati: gestisci rettili, pesci, uccelli, cani e gatti con schede, alimentazioni, cure, riproduzione e promemoria.",
  },
  en: {
    title: "Vivarqo — Animal breeding and care management software",
    description: "Manage reptiles, fish, birds, dogs and cats with animal profiles, feeding, care, breeding, reminders and documents in Vivarqo."
  },
};

const helpMetadata: Record<Locale, PathMetadata> = {
  it: {
    title: "Centro assistenza Vivarqo | Guide e supporto",
    description: "Guide e risposte per usare Vivarqo: schede animali, alimentazione, cura, riproduzione, inventario, notifiche e importazione dati.",
  },
  en: {
    title: "Vivarqo help centre | Guides and support",
    description: "Guides and answers about using Vivarqo for animal profiles, feeding, care, breeding, inventory, notifications and data imports.",
  },
};

export function localeFromPathname(pathname: string): Locale | null {
  const path = pathname.split(/[?#]/, 1)[0] || "/";
  const match = /^\/(it|en)(?=\/|$)/.exec(path);
  if (!match) return null;
  return match[1] === "en" ? "en" : "it";
}

function normalizedPath(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0] || "/";
  const withoutLocale = path.replace(/^\/(?:it|en)(?=\/|$)/, "");
  if (!withoutLocale || withoutLocale === "/") return "/";
  return withoutLocale.replace(/\/$/, "") || "/";
}

function localizedUrl(locale: Locale, route: string): string {
  const prefix = locale === "en" ? "/en" : "";
  return PUBLIC_SITE_ORIGIN + prefix + (route === "/" ? "/" : route + "/");
}

export function publicMetadataForLocale(
  locale: Locale,
  pathname = "/",
  authenticated = false,
): PublicMetadata {
  const route = normalizedPath(pathname);
  const animalShare = route.startsWith("/public/animals/");
  const pathCopy = route === "/"
    ? homeMetadata[locale]
    : route === "/help"
      ? helpMetadata[locale]
      : legalMetadata[route]?.[locale];
  const indexable = Boolean(pathCopy) && !animalShare && !(authenticated && route === "/");
  const title = pathCopy?.title ?? (animalShare
    ? (locale === "it" ? "Scheda animale condivisa | Vivarqo" : "Shared animal profile | Vivarqo")
    : "Vivarqo");
  const description = pathCopy?.description ?? (animalShare
    ? (locale === "it" ? "Scheda pubblica condivisa tramite Vivarqo." : "Public animal profile shared through Vivarqo.")
    : (locale === "it" ? "Applicazione per la gestione di animali, cure e allevamento." : "Application for animal care and breeding management."));
  const canonicalUrl = indexable ? localizedUrl(locale, route) : null;
  const italianAlternateUrl = indexable ? localizedUrl("it", route) : null;
  const englishAlternateUrl = indexable ? localizedUrl("en", route) : null;
  const structuredData = indexable && route === "/" ? {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Vivarqo",
    url: canonicalUrl,
    description,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Animal breeding and care management",
    operatingSystem: "Web",
    inLanguage: locale === "it" ? "it-IT" : "en",
    offers: [
      { "@type": "Offer", name: "Free", price: "0", priceCurrency: "EUR" },
      {
        "@type": "Offer",
        name: "Premium monthly",
        price: "4.99",
        priceCurrency: "EUR",
        priceSpecification: { "@type": "UnitPriceSpecification", price: "4.99", priceCurrency: "EUR", unitText: "MONTH" },
      },
      {
        "@type": "Offer",
        name: "Premium annual",
        price: "49.99",
        priceCurrency: "EUR",
        priceSpecification: { "@type": "UnitPriceSpecification", price: "49.99", priceCurrency: "EUR", unitText: "YEAR" },
      },
    ],
    publisher: { "@type": "Organization", name: "Vivarqo", url: PUBLIC_SITE_ORIGIN },
  } : null;

  return {
    title,
    description,
    socialTitle: route === "/" ? (locale === "it" ? "Vivarqo — Meno fogli. Più controllo." : "Vivarqo — Less paperwork. More control.") : title,
    socialDescription: description,
    socialLocale: locale === "it" ? "it_IT" : "en_GB",
    manifestUrl: locale === "en" ? "/manifest.en.webmanifest" : "/manifest.webmanifest",
    canonicalUrl,
    italianAlternateUrl,
    englishAlternateUrl,
    robots: indexable ? "index,follow,max-image-preview:large" : "noindex,nofollow",
    structuredData,
    indexable,
  };
}

export function applyPublicMetadata(
  locale: Locale,
  target: Document = document,
  pathname = target.defaultView?.location.pathname ?? "/",
  authenticated = false,
): void {
  const values = publicMetadataForLocale(locale, pathname, authenticated);
  target.documentElement.lang = locale;
  target.title = values.title;

  const setMeta = (attribute: "name" | "property", key: string, content: string) => {
    let element = target.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
    if (!element) {
      element = target.createElement("meta");
      element.setAttribute(attribute, key);
      target.head.appendChild(element);
    }
    element.content = content;
  };

  const setLink = (rel: string, href: string, hreflang?: string) => {
    const selector = hreflang
      ? `link[rel="${rel}"][hreflang="${hreflang}"]`
      : `link[rel="${rel}"]`;
    let element = target.head.querySelector<HTMLLinkElement>(selector);
    if (!element) {
      element = target.createElement("link");
      element.rel = rel;
      if (hreflang) element.hreflang = hreflang;
      target.head.appendChild(element);
    }
    element.href = href;
  };

  setMeta("name", "description", values.description);
  setMeta("name", "robots", values.robots);
  setMeta("property", "og:site_name", "Vivarqo");
  setMeta("property", "og:type", "website");
  setMeta("property", "og:title", values.socialTitle);
  setMeta("property", "og:description", values.socialDescription);
  setMeta("property", "og:locale", values.socialLocale);
  setMeta("property", "og:url", values.canonicalUrl ?? (PUBLIC_SITE_ORIGIN + (target.defaultView?.location.pathname ?? "/")));
  setMeta("name", "twitter:card", "summary");
  setMeta("name", "twitter:title", values.socialTitle);
  setMeta("name", "twitter:description", values.socialDescription);

  target.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((element) => element.remove());
  if (values.canonicalUrl && values.italianAlternateUrl && values.englishAlternateUrl) {
    setLink("canonical", values.canonicalUrl);
    setLink("alternate", values.italianAlternateUrl, "it");
    setLink("alternate", values.englishAlternateUrl, "en");
    setLink("alternate", values.italianAlternateUrl, "x-default");
  } else {
    target.head.querySelector('link[rel="canonical"]')?.remove();
    target.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((element) => element.remove());
  }

  let manifest = target.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifest) {
    manifest = target.createElement("link");
    manifest.rel = "manifest";
    target.head.appendChild(manifest);
  }
  manifest.href = values.manifestUrl;

  const existingStructuredData = target.head.querySelector<HTMLScriptElement>("#seo-structured-data");
  if (values.structuredData) {
    const script = existingStructuredData ?? target.createElement("script");
    script.id = "seo-structured-data";
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(values.structuredData);
    if (!existingStructuredData) target.head.appendChild(script);
  } else {
    existingStructuredData?.remove();
  }
}
