import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Button, Icon, LoadingState } from "../components/ui";

type AnimalCategory = "reptiles" | "fish" | "birds" | "dogs_cats";
type ConfigurationResponse = { categories: AnimalCategory[]; configuredAt: string | null };
type CategoryCopy = {
  id: AnimalCategory;
  emoji: string;
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  modules: Record<Locale, string[]>;
  scopeNote?: Record<Locale, string>;
};

const categories: CategoryCopy[] = [
  {
    id: "reptiles",
    emoji: "🐍",
    title: { it: "Rettili", en: "Reptiles" },
    description: { it: "Serpenti, gechi, pogone e tartarughe", en: "Snakes, geckos, bearded dragons and tortoises" },
    modules: {
      it: [
        "Schede individuali, fotografie, identificativi e cronologia",
        "Registri di alimentazione, pesi, mute e note",
        "Cicli riproduttivi, eventi, covate, uova e incubazione",
        "Gruppi di piccoli e conversione in schede individuali",
        "Caratteri genetici, genealogia e calcoli degli accoppiamenti",
        "Organizzazione visiva di stanze, rack, ripiani, terrari e collocazioni"
      ],
      en: [
        "Individual profiles, photos, identifiers and history",
        "Feeding, weight, shedding and notes registers",
        "Breeding cycles, events, clutches, eggs and incubation",
        "Offspring groups and conversion into individual profiles",
        "Genetic traits, pedigrees and pairing calculations",
        "Visual organisation of rooms, racks, shelves, enclosures and animal locations"
      ]
    },
    scopeNote: {
      it: "Non sono ancora disponibili letture automatiche di temperatura e umidità tramite sensori collegati.",
      en: "Automatic temperature and humidity readings from connected sensors are not available yet."
    }
  },
  {
    id: "fish",
    emoji: "🐠",
    title: { it: "Pesci", en: "Fish" },
    description: { it: "Acquari, popolazioni e gestione dell'acqua", en: "Aquariums, populations and water management" },
    modules: {
      it: [
        "Creazione e gestione degli acquari, volume e tipologia d'acqua",
        "Misurazioni, storico, grafici e intervalli personalizzati per i parametri dell'acqua",
        "Popolazioni, movimenti e registri di alimentazione",
        "Cambi d'acqua, manutenzione dei filtri e dosaggi dei prodotti",
        "Quarantene, trattamenti e gestione sanitaria",
        "Riproduzioni, lotti di avannotti, crescita, perdite e conversione in schede individuali"
      ],
      en: [
        "Create and manage aquariums, volume and water type",
        "Water measurements, history, charts and custom parameter ranges",
        "Populations, movements and feeding records",
        "Water changes, filter maintenance and product dosages",
        "Quarantines, treatments and health management",
        "Breeding, fry batches, growth, losses and conversion into individual profiles"
      ]
    },
    scopeNote: {
      it: "Le misurazioni e le soglie sono gestite tramite dati inseriti nell'app: non è previsto il collegamento automatico a centraline o sensori.",
      en: "Measurements and thresholds use data entered in the app; automatic connections to controllers or sensors are not included."
    }
  },
  {
    id: "birds",
    emoji: "🦜",
    title: { it: "Uccelli", en: "Birds" },
    description: { it: "Uccelli, voliere, identificazione e riproduzione", en: "Birds, aviaries, identification and breeding" },
    modules: {
      it: [
        "Creazione delle voliere, capienza e assegnazione degli uccelli",
        "Schede individuali, anelli identificativi e dati CITES",
        "Coppie riproduttive collegate ai rispettivi cicli",
        "Eventi riproduttivi, covate, uova, incubazione e piccoli",
        "Manutenzioni, spostamenti, note e storico delle voliere",
        "Registri comuni di alimentazione, pesi e documenti"
      ],
      en: [
        "Create aviaries, define capacity and assign birds",
        "Individual profiles, identification rings and CITES details",
        "Breeding pairs linked to their respective cycles",
        "Breeding events, clutches, eggs, incubation and offspring",
        "Aviary maintenance, movements, notes and history",
        "Shared feeding, weight and document registers"
      ]
    }
  },
  {
    id: "dogs_cats",
    emoji: "🐕",
    title: { it: "Cani e gatti", en: "Dogs and cats" },
    description: { it: "Anagrafica, salute e percorsi riproduttivi", en: "Profiles, health and reproductive records" },
    modules: {
      it: [
        "Schede individuali, microchip, veterinario e informazioni sanitarie",
        "Vaccinazioni, farmaci, visite, prevenzione parassiti e interventi",
        "Terapie, promemoria, pesi e andamento nel tempo",
        "Diario, documenti sanitari e scadenze",
        "Accoppiamenti, gravidanza, parto e cucciolate",
        "Schede dei cuccioli, pesi, tappe di crescita ed eventi"
      ],
      en: [
        "Individual profiles, microchips, veterinarian and health information",
        "Vaccinations, medication, visits, parasite prevention and procedures",
        "Treatments, reminders, weights and trends over time",
        "Diary, medical documents and due dates",
        "Mating, pregnancy, delivery and litters",
        "Puppy profiles, weights, development milestones and events"
      ]
    }
  }
];

const sharedModules: Record<Locale, string[]> = {
  it: [
    "Dashboard Oggi, calendario, attività e promemoria",
    "Schede animali, alimentazioni, pesi e registrazioni di cura",
    "Inventario, scorte e archivio documenti",
    "Registro economico, entrate, uscite e budget",
    "Importazione CSV/XLSX ed esportazione dei dati",
    "Workspace condivisi, inviti, ruoli e permessi"
  ],
  en: [
    "Today dashboard, calendar, tasks and reminders",
    "Animal profiles, feeding, weights and care records",
    "Inventory, supplies and document archive",
    "Financial register, income, expenses and budgets",
    "CSV/XLSX import and data export",
    "Shared workspaces, invitations, roles and permissions"
  ]
};

export function AccountCategoriesPage({ locale, mode = "settings", onComplete }: {
  locale: Locale;
  mode?: "setup" | "settings";
  onComplete: () => void;
}) {
  const english = locale === "en";
  const [selected, setSelected] = useState<AnimalCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const isSetup = mode === "setup";

  useEffect(() => {
    let active = true;
    api.get<ConfigurationResponse>("/onboarding/configuration").then((result) => {
      if (!active) return;
      setSelected(result.categories);
      setLoaded(true);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof ApiError ? reason.message : (english ? "Could not load your configuration." : "Impossibile caricare la configurazione."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [english]);

  const selectedDetails = useMemo(() => categories.filter((category) => selected.includes(category.id)), [selected]);

  function toggle(category: AnimalCategory) {
    setSelected((current) => current.includes(category)
      ? current.filter((value) => value !== category)
      : [...current, category]);
    setError("");
  }

  async function save() {
    if (selected.length === 0) {
      setError(english ? "Choose at least one category to continue." : "Seleziona almeno una categoria per continuare.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.post<ConfigurationResponse>("/onboarding/configuration", { categories: selected });
      onComplete();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (english ? "Could not save your configuration. Try again." : "Impossibile salvare la configurazione. Riprova."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="app-boot"><LoadingState /></div>;

  return (
    <main className={"category-config " + (isSetup ? "category-config-setup" : "category-config-settings")}>
      <header className="category-config-header">
        <span className="category-config-brand">
          <span className="brand-mark"><Icon name="leaf" /></span>
          <strong>Vivarqo</strong>
        </span>
        <span className="category-config-step">
          {isSetup
            ? (english ? "YOUR WORKSPACE" : "IL TUO SPAZIO DI LAVORO")
            : (english ? "ACCOUNT SETTINGS" : "IMPOSTAZIONI ACCOUNT")}
        </span>
      </header>

      <section className="category-config-container">
        <div className="category-config-intro">
          <span className="eyebrow">{isSetup
            ? (english ? "LET'S SET THINGS UP" : "CONFIGURAZIONE INIZIALE")
            : (english ? "WORKSPACE CONFIGURATION" : "CONFIGURAZIONE WORKSPACE")}</span>
          <h1>{isSetup
            ? (english ? "Configure Vivarqo" : "Configura Vivarqo")
            : (english ? "Manage your categories" : "Gestisci le categorie")}</h1>
          <p>{isSetup
            ? (english
              ? "Choose the types of animals you manage. The sections listed below are already available in this version and will appear in your workspace according to your selection."
              : "Scegli le tipologie di animali che gestisci. Le sezioni elencate qui sotto sono già disponibili in questa versione e compariranno nel workspace in base alla tua scelta.")
            : (english
              ? "Choose which animal categories are relevant to this workspace. The available sections are shown below before you save."
              : "Scegli quali categorie animali sono pertinenti al workspace. Le sezioni disponibili sono riepilogate qui sotto prima di salvare.")}</p>
        </div>

        {error && <div className="category-config-feedback"><Alert tone="danger">{error}</Alert></div>}

        <section className="category-config-section" aria-labelledby="category-options-title">
          <div className="category-config-section-heading">
            <div>
              <h2 id="category-options-title">{english ? "Animal categories" : "Categorie animali"}</h2>
              <p>{english
                ? "You can select more than one category. The selection controls which specialised sections appear in the navigation."
                : "Puoi selezionare più categorie. La selezione determina quali sezioni specializzate compaiono nel menu."}</p>
            </div>
            <span className="category-selection-count">{selected.length} / 4</span>
          </div>

          <div className="category-option-grid" aria-label={english ? "Animal categories" : "Categorie animali"}>
            {categories.map((category) => {
              const active = selected.includes(category.id);
              return (
                <label key={category.id} className={"category-option" + (active ? " selected" : "")}>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggle(category.id)}
                    aria-label={(english ? "Select " : "Seleziona ") + category.title[locale]}
                  />
                  <span className="category-option-icon" aria-hidden="true">{category.emoji}</span>
                  <span className="category-option-copy">
                    <strong>{category.title[locale]}</strong>
                    <small>{category.description[locale]}</small>
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        <section className="category-config-section" aria-labelledby="category-availability-title">
          <div className="category-config-section-heading">
            <div>
              <h2 id="category-availability-title">{english ? "What is available in this version" : "Cosa è disponibile in questa versione"}</h2>
              <p>{english
                ? "These are existing workflows, not roadmap previews. Only the sections related to your selected categories are enabled in the workspace menu."
                : "Questi sono flussi già presenti, non anteprime della roadmap. Nel menu del workspace vengono mostrate le sezioni pertinenti alle categorie selezionate."}</p>
            </div>
          </div>

          {selectedDetails.length > 0 ? (
            <div className="category-availability-list">
              {selectedDetails.map((category) => (
                <details className="category-menu-summary" key={category.id} open>
                  <summary>
                    <span>
                      <strong>{category.emoji} {category.title[locale]}</strong>
                      <small>{english ? "Available now" : "Disponibile ora"}</small>
                    </span>
                    <span className="category-summary-count">
                      {category.modules[locale].length} {english ? "sections" : "sezioni"}
                    </span>
                    <Icon name="chevron" size={18} />
                  </summary>
                  <div className="category-menu-summary-content">
                    <ul className="category-menu-list">
                      {category.modules[locale].map((module) => (
                        <li key={module}>
                          <strong>{module}</strong>
                          <span>{english ? "Available now" : "Disponibile ora"}</span>
                        </li>
                      ))}
                    </ul>
                    {category.scopeNote && (
                      <p className="category-scope-note">
                        <strong>{english ? "Not included in this version: " : "Non incluso in questa versione: "}</strong>
                        {category.scopeNote[locale]}
                      </p>
                    )}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <p className="category-minimum-note">
              {english
                ? "Select at least one category to see its available specialised sections."
                : "Seleziona almeno una categoria per vedere le relative sezioni specializzate disponibili."}
            </p>
          )}

          <div className="category-menu-shared">
            <strong>{english ? "Available for every workspace" : "Disponibile per ogni workspace"}</strong>
            <span>{sharedModules[locale].join(" · ")}</span>
          </div>

          <p className="category-removal-note">
            <Icon name="info" size={18} />
            <span>{english
              ? "Changing categories updates the specialised navigation. It does not delete or convert existing records. Features not listed above should not be considered available in this version."
              : "Cambiare categoria aggiorna la navigazione specializzata. Non cancella né converte i dati già registrati. Le funzionalità non elencate qui sopra non vanno considerate disponibili in questa versione."}</span>
          </p>
        </section>

        {!loaded && <div className="category-config-feedback"><Alert tone="warning">{english ? "The current configuration could not be confirmed. Review your selection before saving." : "Non è stato possibile verificare la configurazione attuale. Controlla la selezione prima di salvare."}</Alert></div>}

        <div className="category-config-actions">
          <span>{english
            ? "You can change this selection later from Settings. The specialised sections in the menu follow the saved categories."
            : "Potrai modificare questa scelta in seguito dalle Impostazioni. Le sezioni specializzate del menu seguono le categorie salvate."}</span>
          <Button onClick={() => void save()} disabled={saving || selected.length === 0}>
            {saving ? (english ? "Saving…" : "Salvataggio…") : (english ? "Confirm selection" : "Conferma selezione")}
            {!saving && <Icon name="arrow" size={15} />}
          </Button>
        </div>
      </section>
    </main>
  );
}
