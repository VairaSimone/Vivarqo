import { useEffect, useState } from "react";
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
};

const categories: CategoryCopy[] = [
  {
    id: "reptiles",
    emoji: "🐍",
    title: { it: "Rettili", en: "Reptiles" },
    description: { it: "Serpenti, gechi, pogone e tartarughe", en: "Snakes, geckos, bearded dragons and tortoises" },
  },
  {
    id: "fish",
    emoji: "🐠",
    title: { it: "Pesci", en: "Fish" },
    description: { it: "Acquari, popolazioni e gestione dell'acqua", en: "Aquariums, populations and water management" },
  },
  {
    id: "birds",
    emoji: "🦜",
    title: { it: "Uccelli", en: "Birds" },
    description: { it: "Uccelli, voliere, identificazione e riproduzione", en: "Birds, aviaries, identification and breeding" },
  },
  {
    id: "dogs_cats",
    emoji: "🐕",
    title: { it: "Cani e gatti", en: "Dogs and cats" },
    description: { it: "Anagrafica, salute e percorsi riproduttivi", en: "Profiles, health and reproductive records" },
  }
];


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
              ? "Choose the types of animals you manage. Your selection determines which sections appear in your workspace navigation."
              : "Scegli le tipologie di animali che gestisci. La selezione determina quali sezioni compaiono nel menu del workspace.")
            : (english
              ? "Choose which animal categories are relevant to this workspace."
              : "Scegli quali categorie animali sono pertinenti al workspace.")}</p>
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
