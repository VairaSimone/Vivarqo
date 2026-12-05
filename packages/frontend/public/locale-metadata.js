(() => {
  const locale = (navigator.language || "").toLowerCase().startsWith("en") ? "en" : "it";
  const values = locale === "en" ? {
    title: "Vivarqo — Animal Breeding and Care Management",
    description: "Manage animal profiles, feeding, care, breeding, tasks and documents in one workspace with Vivarqo.",
    socialTitle: "Vivarqo — Less admin. More control.",
    socialDescription: "Manage animal profiles, feeding, care, breeding and daily tasks in one place.",
    socialLocale: "en_GB",
    manifest: "/manifest.en.webmanifest"
  } : {
    title: "Vivarqo — Il gestionale per chi alleva e gestisce animali",
    description: "Vivarqo è il gestionale per allevatori e appassionati: organizza schede animali, alimentazioni, cure, riproduzione, attività e documenti in un unico spazio.",
    socialTitle: "Vivarqo — Meno fogli. Più controllo.",
    socialDescription: "Schede, alimentazioni, cure, riproduzioni e attività: organizza tutto in un unico spazio.",
    socialLocale: "it_IT",
    manifest: "/manifest.webmanifest"
  };
  document.documentElement.lang = locale;
  document.title = values.title;
  const setMeta = (selector, content) => {
    const element = document.head.querySelector(selector);
    if (element) element.setAttribute("content", content);
  };
  setMeta('meta[name="description"]', values.description);
  setMeta('meta[property="og:title"]', values.socialTitle);
  setMeta('meta[property="og:description"]', values.socialDescription);
  setMeta('meta[property="og:locale"]', values.socialLocale);
  let manifest = document.head.querySelector('link[rel="manifest"]');
  if (!manifest) {
    manifest = document.createElement("link");
    manifest.rel = "manifest";
    document.head.appendChild(manifest);
  }
  manifest.href = values.manifest;
})();
