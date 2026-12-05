import type { Locale } from "./domain";

export type PublicMetadata = {
  title: string;
  description: string;
  socialTitle: string;
  socialDescription: string;
  socialLocale: string;
  manifestUrl: string;
};

const metadata: Record<Locale, PublicMetadata> = {
  it: {
    title: "Vivarqo — Il gestionale per chi alleva e gestisce animali",
    description: "Vivarqo è il gestionale per allevatori e appassionati: organizza schede animali, alimentazioni, cure, riproduzione, attività e documenti in un unico spazio.",
    socialTitle: "Vivarqo — Meno fogli. Più controllo.",
    socialDescription: "Schede, alimentazioni, cure, riproduzioni e attività: organizza tutto in un unico spazio.",
    socialLocale: "it_IT",
    manifestUrl: "/manifest.webmanifest",
  },
  en: {
    title: "Vivarqo — Animal Breeding and Care Management",
    description: "Manage animal profiles, feeding, care, breeding, tasks and documents in one workspace with Vivarqo.",
    socialTitle: "Vivarqo — Less admin. More control.",
    socialDescription: "Manage animal profiles, feeding, care, breeding and daily tasks in one place.",
    socialLocale: "en_GB",
    manifestUrl: "/manifest.en.webmanifest",
  },
};

export function publicMetadataForLocale(locale: Locale): PublicMetadata {
  return metadata[locale];
}

export function applyPublicMetadata(locale: Locale, target: Document = document): void {
  const values = publicMetadataForLocale(locale);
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

  setMeta("name", "description", values.description);
  setMeta("property", "og:title", values.socialTitle);
  setMeta("property", "og:description", values.socialDescription);
  setMeta("property", "og:locale", values.socialLocale);
  setMeta("name", "twitter:title", values.socialTitle);
  setMeta("name", "twitter:description", values.socialDescription);

  let manifest = target.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifest) {
    manifest = target.createElement("link");
    manifest.rel = "manifest";
    target.head.appendChild(manifest);
  }
  manifest.href = values.manifestUrl;
}
