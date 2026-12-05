import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Button, Icon, LoadingState } from "./ui";

type AnimalCategory = "reptiles" | "fish" | "birds" | "dogs_cats";
type ProgressResponse = {
  categories: AnimalCategory[];
  completed: Partial<Record<AnimalCategory, Record<string, boolean>>>;
  dismissedSuggestions: string[];
};

type ChecklistStep = {
  key: string;
  icon: string;
  path: string;
  title: { it: string; en: string };
  description: { it: string; en: string };
  action: { it: string; en: string };
};

const STORAGE_KEY = "vivarqo.onboarding.minimized";

const categoryLabels: Record<AnimalCategory, { it: string; en: string }> = {
  reptiles: { it: "Rettili", en: "Reptiles" },
  fish: { it: "Pesci", en: "Fish" },
  birds: { it: "Uccelli", en: "Birds" },
  dogs_cats: { it: "Cani e gatti", en: "Dogs and cats" },
};

const stepsByCategory: Record<AnimalCategory, ChecklistStep[]> = {
  reptiles: [
    {
      key: "animal", icon: "snake", path: "/animals?create=1&category=reptiles",
      title: { it: "Crea la prima scheda di un rettile", en: "Create your first reptile profile" },
      description: { it: "Scegli specie e sesso, poi aggiungi nome e identificativi. Posizione e dettagli avanzati possono arrivare dopo.", en: "Choose the species and sex, then add a name and identifiers. Location and advanced details can come later." },
      action: { it: "Crea scheda", en: "Create profile" },
    },
    {
      key: "feeding", icon: "feed", path: "/feeding?create=1",
      title: { it: "Registra la prima alimentazione", en: "Record the first feeding" },
      description: { it: "Collega il pasto a uno o più esemplari e registra l'esito per iniziare lo storico.", en: "Link the feeding to one or more animals and record the outcome to start their history." },
      action: { it: "Registra pasto", en: "Record feeding" },
    },
  ],
  fish: [
    {
      key: "aquarium", icon: "box", path: "/aquariums?create=1",
      title: { it: "Crea il primo acquario", en: "Create your first aquarium" },
      description: { it: "Indica nome, tipologia d'acqua e volume della vasca. La popolazione e i registri saranno collegati all'acquario.", en: "Add the tank name, water type and volume. Its population and records will be linked to the aquarium." },
      action: { it: "Crea acquario", en: "Create aquarium" },
    },
    {
      key: "reading", icon: "calendar", path: "/aquariums?reading=1",
      title: { it: "Registra i primi parametri dell'acqua", en: "Record your first water readings" },
      description: { it: "Inserisci manualmente i valori misurati, ad esempio temperatura, pH e nitrati, per iniziare lo storico.", en: "Enter measured values manually, such as temperature, pH and nitrates, to start the history." },
      action: { it: "Registra misurazione", en: "Record readings" },
    },
  ],
  birds: [
    {
      key: "aviary", icon: "leaf", path: "/aviaries?create=1",
      title: { it: "Configura la prima voliera", en: "Set up your first aviary" },
      description: { it: "Definisci nome, ambiente e capienza. Potrai poi assegnare gli uccelli registrati nel tuo account.", en: "Set its name, environment and capacity. You can then assign the birds registered in your account." },
      action: { it: "Crea voliera", en: "Create aviary" },
    },
    {
      key: "bird", icon: "checkCircle", path: "/animals?create=1&category=birds",
      title: { it: "Registra il primo uccello", en: "Add your first bird" },
      description: { it: "Crea la scheda individuale: anello, identificativi e dati CITES possono essere completati anche in seguito.", en: "Create its individual profile. Ring, identifiers and CITES details can also be completed later." },
      action: { it: "Aggiungi uccello", en: "Add bird" },
    },
    {
      key: "assignment", icon: "leaf", path: "/aviaries?assign=1",
      title: { it: "Assegna l'uccello alla voliera", en: "Assign the bird to an aviary" },
      description: { it: "Collega la scheda individuale allo spazio e inizia a gestire assegnazioni e capienza.", en: "Connect the individual profile to the space and start managing assignments and capacity." },
      action: { it: "Apri assegnazioni", en: "Open assignments" },
    },
  ],
  dogs_cats: [
    {
      key: "animal", icon: "checkCircle", path: "/animals?create=1&category=dogs_cats",
      title: { it: "Crea la prima scheda di un cane o gatto", en: "Create your first dog or cat profile" },
      description: { it: "Scegli cane o gatto e inserisci i dati principali. Microchip, veterinario e informazioni sanitarie possono essere aggiunti dopo.", en: "Choose dog or cat and enter the basic details. Microchip, vet and medical information can be added later." },
      action: { it: "Crea profilo", en: "Create profile" },
    },
    {
      key: "care", icon: "calendar", path: "/companion-care?create=1",
      title: { it: "Registra il primo evento sanitario", en: "Record the first health event" },
      description: { it: "Aggiungi una vaccinazione, una visita, una terapia o una prevenzione antiparassitaria e, quando serve, la prossima scadenza.", en: "Add a vaccination, vet visit, therapy or parasite-prevention record and its next due date when needed." },
      action: { it: "Registra evento", en: "Record event" },
    },
  ],
};

function readMinimized(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === "true"; } catch { return false; }
}

export function OnboardingChecklist({ locale, onNavigate }: { locale: Locale; onNavigate: (path: string) => void }) {
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [dismissing, setDismissing] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(readMinimized);
  const [dismissError, setDismissError] = useState(false);
  const english = locale === "en";

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setFailed(false);
    try {
      const result = await api.get<ProgressResponse>("/onboarding/progress", { signal });
      if (!signal?.aborted) setProgress(result);
    } catch {
      if (!signal?.aborted) setFailed(true);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  function toggleMinimized(next: boolean) {
    setMinimized(next);
    try { window.localStorage.setItem(STORAGE_KEY, String(next)); } catch { /* Keep the current session preference. */ }
  }

  async function dismiss(key: string) {
    setDismissing(key);
    setDismissError(false);
    try {
      await api.post("/onboarding/suggestions/" + encodeURIComponent(key) + "/dismiss");
      setProgress((previous) => previous ? { ...previous, dismissedSuggestions: [...new Set([...previous.dismissedSuggestions, key])] } : previous);
    } catch {
      setDismissError(true);
    } finally {
      setDismissing(null);
    }
  }

  if (loading && !progress) return <section className="onboarding-checklist panel" aria-label={english ? "Getting started" : "Primi passi"}><LoadingState label={english ? "Checking your progress…" : "Controllo dei tuoi progressi…"} /></section>;
  if (failed || !progress) return <section className="onboarding-checklist panel" aria-label={english ? "Getting started" : "Primi passi"}>
    <p className="onboarding-checklist-description">{english ? "We couldn't load your progress. Your records are safe; try again." : "Non siamo riusciti a caricare i progressi. I tuoi dati sono al sicuro: riprova."}</p>
    <Button size="sm" variant="secondary" onClick={() => void refresh()}><Icon name="refresh" size={14} />{english ? "Retry" : "Riprova"}</Button>
  </section>;

  // Be defensive at this rendering boundary: a malformed/stale API response
  // must not take down the entire dashboard.
  const categories = (Array.isArray(progress.categories) ? progress.categories : [])
    .filter((category): category is AnimalCategory => category in stepsByCategory);
  const isComplete = (category: AnimalCategory, key: string) => progress.completed[category]?.[key] === true;
  const totalCount = categories.reduce((count, category) => count + stepsByCategory[category].length, 0);
  const completedCount = categories.reduce((count, category) => count + stepsByCategory[category].filter((item) => isComplete(category, item.key)).length, 0);
  const nextSteps = categories.flatMap((category) => {
    const tasks = stepsByCategory[category];
    const doneCount = tasks.filter((item) => isComplete(category, item.key)).length;
    const next = tasks.find((item) => !isComplete(category, item.key));
    return next ? [{ category, item: next, doneCount, total: tasks.length }] : [];
  });

  const candidates: Array<{ key: string; icon: string; category: AnimalCategory; title: { it: string; en: string }; body: { it: string; en: string }; path: string; action: { it: string; en: string }; show: boolean }> = [
    {
      key: "animal-care", icon: "weight", category: "reptiles",
      title: { it: "Aggiungi una pesata", en: "Record a weight" },
      body: { it: "Hai già inserito rettili: registra un peso per iniziare a seguirne la crescita.", en: "You have added reptiles. Record a weight to start tracking growth." },
      path: "/animals?weigh=1", action: { it: "Registra peso", en: "Record weight" },
      show: isComplete("reptiles", "animal") && !isComplete("reptiles", "weight"),
    },
    {
      key: "clutch-eggs", icon: "egg", category: "reptiles",
      title: { it: "Completa il registro delle uova", en: "Complete the egg records" },
      body: { it: "Hai già creato una covata: aggiungi le uova per seguirne stato e incubazione.", en: "You created a clutch. Add its eggs to track their status and incubation." },
      path: "/reproduction", action: { it: "Apri riproduzione", en: "Open breeding" },
      show: isComplete("reptiles", "clutch") && !isComplete("reptiles", "egg"),
    },
    {
      key: "fish-population", icon: "box", category: "fish",
      title: { it: "Registra la popolazione dell'acquario", en: "Record the aquarium population" },
      body: { it: "La vasca e le prime misurazioni sono pronte. Aggiungi le specie e le quantità presenti.", en: "Your tank and first readings are ready. Add the species and quantities it contains." },
      path: "/aquariums?section=population", action: { it: "Apri popolazione", en: "Open population" },
      show: isComplete("fish", "aquarium") && isComplete("fish", "reading") && !isComplete("fish", "population"),
    },
    {
      key: "birds-pairing", icon: "leaf", category: "birds",
      title: { it: "Scopri le coppie riproduttive", en: "Explore breeding pairs" },
      body: { it: "Hai configurato una voliera e assegnato gli uccelli. Puoi registrare le coppie e collegarle ai cicli riproduttivi.", en: "You set up an aviary and assigned birds. You can record pairs and link them to reproduction cycles." },
      path: "/aviaries?section=pairs", action: { it: "Apri coppie", en: "Open pairs" },
      show: isComplete("birds", "assignment") && !isComplete("birds", "pair"),
    },
    {
      key: "companion-reproduction", icon: "checkCircle", category: "dogs_cats",
      title: { it: "Esplora la riproduzione", en: "Explore reproduction" },
      body: { it: "La gestione sanitaria è avviata. Se allevi cani o gatti, puoi registrare accoppiamenti, gravidanze e cucciolate.", en: "Health tracking is set up. If you breed dogs or cats, you can record matings, pregnancies and litters." },
      path: "/companion-reproduction", action: { it: "Apri riproduzione", en: "Open reproduction" },
      show: isComplete("dogs_cats", "care") && !isComplete("dogs_cats", "reproduction"),
    },
  ];
  const suggestions = candidates.filter((item) => item.show && !progress.dismissedSuggestions.includes(item.key));

  return <>
    {nextSteps.length > 0 && <section className="onboarding-checklist panel" aria-labelledby="onboarding-checklist-title">
      <div className="onboarding-checklist-heading">
        <div>
          <span className="eyebrow">{english ? "YOUR FIRST STEPS" : "PER INIZIARE"}</span>
          <h2 id="onboarding-checklist-title">{english ? "Set up your workspace" : "Configura il tuo spazio"}</h2>
          <p>{english ? "The next action is tailored to each category enabled in your account." : "Il prossimo passo cambia in base a ciascuna categoria abilitata nel tuo account."}</p>
        </div>
        <div className="onboarding-checklist-heading-actions">
          <div className="onboarding-checklist-progress" aria-label={english ? completedCount + " of " + totalCount + " completed" : completedCount + " di " + totalCount + " completati"}><strong>{completedCount}/{totalCount}</strong><span>{english ? "completed" : "completati"}</span></div>
          <Button size="sm" variant="ghost" onClick={() => toggleMinimized(!minimized)} aria-expanded={!minimized} aria-controls="onboarding-checklist-content"><Icon name={minimized ? "chevron" : "minus"} size={15} />{minimized ? (english ? "Expand" : "Espandi") : (english ? "Minimize" : "Riduci")}</Button>
        </div>
      </div>
      {!minimized && <div id="onboarding-checklist-content">
        <div className="onboarding-checklist-track" role="progressbar" aria-label={english ? "Getting started progress" : "Primi passi completati"} aria-valuemin={0} aria-valuemax={totalCount} aria-valuenow={completedCount}><span style={{ width: (totalCount ? completedCount / totalCount * 100 : 0) + "%" }} /></div>
        <ol className="onboarding-checklist-items">
          {nextSteps.map(({ category, item, doneCount, total }) => (
            <li key={category + ":" + item.key}>
              <span className="onboarding-checklist-icon"><Icon name={item.icon} size={18} /></span>
              <div className="onboarding-checklist-copy">
                <small className="onboarding-checklist-category">{english ? categoryLabels[category].en : categoryLabels[category].it} · {doneCount}/{total}</small>
                <strong>{english ? item.title.en : item.title.it}</strong>
                <p>{english ? item.description.en : item.description.it}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => onNavigate(item.path)}>{english ? item.action.en : item.action.it}<Icon name="arrow" size={14} /></Button>
              {item.key === "animal" && <Button size="sm" variant="ghost" onClick={() => onNavigate("/imports")}>{english ? "Import from file" : "Importa da file"}</Button>}
            </li>
          ))}
        </ol>
        <p className="onboarding-checklist-footnote">{english ? "You can continue using Vivarqo without completing every suggestion. Existing records are not changed." : "Puoi continuare a usare Vivarqo senza completare ogni suggerimento. I dati esistenti non vengono modificati."}</p>
      </div>}
    </section>}
    {suggestions.length > 0 && <section className="onboarding-contextual" aria-label={english ? "Contextual suggestions" : "Suggerimenti contestuali"}>
      {suggestions.map((item) => <article className="onboarding-contextual-card panel" key={item.key}>
        <span className="onboarding-checklist-icon"><Icon name={item.icon} size={18} /></span>
        <div className="onboarding-checklist-copy"><small className="onboarding-checklist-category">{english ? categoryLabels[item.category].en : categoryLabels[item.category].it}</small><strong>{english ? item.title.en : item.title.it}</strong><p>{english ? item.body.en : item.body.it}</p></div>
        <Button size="sm" onClick={() => onNavigate(item.path)}>{english ? item.action.en : item.action.it}<Icon name="arrow" size={14} /></Button>
        <button className="onboarding-suggestion-dismiss" type="button" disabled={dismissing === item.key} onClick={() => void dismiss(item.key)} aria-label={english ? "Dismiss suggestion" : "Nascondi suggerimento"}><Icon name="close" size={16} /></button>
      </article>)}
      {dismissError && <p className="muted-note" role="alert">{english ? "Couldn't dismiss the suggestion. Please try again." : "Non è stato possibile nascondere il suggerimento. Riprova."}</p>}
    </section>}
  </>;
}