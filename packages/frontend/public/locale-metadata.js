(() => {
  const path = window.location.pathname;
  const queryLocale = new URLSearchParams(window.location.search).get("locale");
  const isEnglishPath = path === "/en" || path.startsWith("/en/");
  const locale = isEnglishPath || queryLocale === "en" ? "en" : "it";
  const values = locale === "en" ? {
    title: "Vivarqo — Animal breeding and care management software",
    description: "Manage reptiles, fish, birds, dogs and cats with animal profiles, feeding, care, breeding, reminders and documents in Vivarqo.",
    socialTitle: "Vivarqo — Less paperwork. More control.",
    socialDescription: "Manage animal profiles, feeding, care, breeding and daily tasks in one place.",
    socialLocale: "en_GB",
    manifest: "/manifest.en.webmanifest"
  } : {
    title: "Vivarqo — Gestionale per allevatori e appassionati",
    description: "Gestionale per allevatori e appassionati: gestisci rettili, pesci, uccelli, cani e gatti con schede, alimentazioni, cure, riproduzione e promemoria.",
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
  const manifest = document.head.querySelector('link[rel="manifest"]');
  if (manifest) manifest.href = values.manifest;
})();
