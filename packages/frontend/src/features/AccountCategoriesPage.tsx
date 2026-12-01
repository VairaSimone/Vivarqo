import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { Alert, Button, Icon, LoadingState, PageHeader } from "../components/ui";

type AnimalCategory = "reptiles" | "fish" | "birds" | "dogs_cats";
type CategoryConfiguration = { categories: AnimalCategory[]; configuredAt: string | null };

const categoryOptions: Array<{
  id: AnimalCategory;
  icon: "snake" | "fish" | "bird" | "paw";
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  menuItems: Record<Locale, string[]>;
}> = [
  {
    id: "reptiles", icon: "snake",
    title: { it: "Rettili", en: "Reptiles" },
    description: { it: "Aggiunge al menu le aree Riproduzione e Genetica.", en: "Adds the Reproduction and Genetics areas to the menu." },
    menuItems: { it: ["Riproduzione", "Genetica"], en: ["Reproduction", "Genetics"] }
  },
  {
    id: "fish", icon: "fish",
    title: { it: "Pesci", en: "Fish" },
    description: { it: "Aggiunge al menu la sezione Acquari.", en: "Adds the Aquariums section to the menu." },
    menuItems: { it: ["Acquari"], en: ["Aquariums"] }
  },
  {
    id: "birds", icon: "bird",
    title: { it: "Uccelli", en: "Birds" },
    description: { it: "Aggiunge al menu la sezione Voliere.", en: "Adds the Aviaries section to the menu." },
    menuItems: { it: ["Voliere"], en: ["Aviaries"] }
  },
  {
    id: "dogs_cats", icon: "paw",
    title: { it: "Cani e gatti", en: "Dogs and cats" },
    description: { it: "Aggiunge al menu le aree Cura e salute e Riproduzione.", en: "Adds the Companion care and Reproduction areas to the menu." },
    menuItems: { it: ["Cura e salute", "Riproduzione"], en: ["Companion care", "Reproduction"] }
  }
];

const sharedMenuItems: Record<Locale, string[]> = {
  it: ["Oggi", "Calendario", "Attività", "Animali", "Alimentazioni", "Inventario", "Documenti", "Registro economico", "Importazione", "Esportazione"],
  en: ["Today", "Calendar", "Tasks", "Animals", "Feeding", "Inventory", "Documents", "Finance", "Import", "Export"]
};

function normalizeCategories(values: string[]): AnimalCategory[] {
  return categoryOptions.map(({ id }) => id).filter((id) => values.includes(id));
}

function sameCategories(left: AnimalCategory[], right: AnimalCategory[]): boolean {
  return left.length === right.length && left.every((category) => right.includes(category));
}

export function AccountCategoriesPage({ locale, mode = "settings", onComplete, onSaved }: {
  locale: Locale;
  mode?: "setup" | "settings";
  onComplete?: () => void;
  onSaved?: () => void;
}) {
  const english = locale === "en";
  const isSetup = mode === "setup";
  const [selected, setSelected] = useState<AnimalCategory[]>([]);
  const [original, setOriginal] = useState<AnimalCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setError("");

    api.get<CategoryConfiguration>("/onboarding/configuration").then((configuration) => {
      if (!active) return;
      const current = normalizeCategories(configuration.categories);
      setSelected(current);
      setOriginal(current);
      setLoaded(true);
    }).catch((reason: unknown) => {
      if (!active) return;
      setLoadFailed(true);
      setError(reason instanceof ApiError
        ? reason.message
        : (english ? "Could not load the current configuration." : "Impossibile caricare la configurazione attuale."));
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => { active = false; };
  }, [loadAttempt]);

  const selectedDetails = useMemo(
    () => categoryOptions.filter((category) => selected.includes(category.id)),
    [selected]
  );
  const removedDetails = useMemo(
    () => categoryOptions.filter((category) => original.includes(category.id) && !selected.includes(category.id)),
    [original, selected]
  );
  const dirty = !sameCategories(selected, original);
  const minimumMissing = selected.length === 0;

  function toggle(category: AnimalCategory) {
    setSelected((current) => current.includes(category)
      ? current.filter((value) => value !== category)
      : [...current, category]);
    setSaved(false);
    setError("");
  }

  async function save() {
    if (!loaded || loadFailed || saving) return;
    if (minimumMissing) {
      setError(english ? "Select at least one category to continue." : "Seleziona almeno una categoria per continuare.");
      return;
    }
    if (!isSetup && !dirty) return;

    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const result = await api.post<CategoryConfiguration>("/onboarding/configuration", { categories: selected });
      const persisted = normalizeCategories(result.categories);
      setSelected(persisted);
      setOriginal(persisted);
      setSaved(true);
      if (isSetup) onComplete?.();
      else onSaved?.();
    } catch (reason) {
      setError(reason instanceof ApiError
        ? reason.message
        : (english ? "Could not save your configuration. Your selection is still here; try again." : "Impossibile salvare la configurazione. La selezione è rimasta invariata: riprova."));
    } finally {
      setSaving(false);
    }
  }

  const pageTitle = isSetup
    ? (english ? "Configure your workspace" : "Configura il tuo workspace")
    : (english ? "Animal categories" : "Categorie animali");
  const pageDescription = isSetup
    ? (english
      ? "Choose which animal areas belong in your workspace. This changes the workspace configuration and menu, not the animal records or history you have already saved."
      : "Scegli quali aree animali includere nel workspace. La scelta configura il menu e l’account, ma non modifica le schede degli animali o i registri già salvati.")
    : (english
      ? "Choose which animal-specific areas appear in the workspace menu. Existing animal records and history are kept when a category is removed."
      : "Scegli quali aree specifiche mostrare nel menu del workspace. Rimuovere una categoria non elimina le schede degli animali né i registri esistenti.");

  const content = <>
    {error && <div className="category-config-feedback">
      <Alert tone="danger">{error}</Alert>
      {loadFailed && <Button variant="secondary" size="sm" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
        <Icon name="refresh" size={16} />{english ? "Retry loading" : "Riprova a caricare"}
      </Button>}
    </div>}

    <section className="category-config-section" aria-labelledby="category-options-title">
      <div className="category-config-section-heading">
        <div>
          <h2 id="category-options-title">{english ? "Choose your animal areas" : "Scegli le categorie da gestire"}</h2>
          <p>{english ? "You can select more than one." : "Puoi selezionarne più di una."}</p>
        </div>
        <span className="category-selection-count" aria-live="polite">{selected.length} / {categoryOptions.length}</span>
      </div>

      <div className="category-option-grid">
        {categoryOptions.map((category) => {
          const active = selected.includes(category.id);
          return <label className={"category-option" + (active ? " selected" : "")} key={category.id}>
            <input
              type="checkbox"
              checked={active}
              onChange={() => toggle(category.id)}
              disabled={!loaded || loadFailed || saving}
            />
            <span className="category-option-icon" aria-hidden="true"><Icon name={category.icon} size={25} /></span>
            <span className="category-option-copy">
              <strong>{category.title[locale]}</strong>
              <small>{category.description[locale]}</small>
            </span>
          </label>;
        })}
      </div>
      <p className={"category-minimum-note" + (minimumMissing ? " is-warning" : "")}>
        {minimumMissing
          ? (english ? "At least one category is required." : "Devi selezionare almeno una categoria.")
          : (english ? "At least one category must remain selected." : "Deve rimanere selezionata almeno una categoria.")}
      </p>
    </section>

    <details className="category-menu-summary">
      <summary>
        <span>
          <strong>{english ? "Menu areas included" : "Voci che compariranno nel menu"}</strong>
          <small>{english ? "Preview based on the current selection" : "Anteprima basata sulla selezione attuale"}</small>
        </span>
        <span className="category-summary-count">{selected.length} / {categoryOptions.length}</span>
        <Icon name="chevron" size={18} />
      </summary>
      <div className="category-menu-summary-content">
        {selectedDetails.length > 0 ? <ul className="category-menu-list">
          {selectedDetails.map((category) => <li key={category.id}>
            <strong>{category.title[locale]}</strong>
            <span>{category.menuItems[locale].join(" · ")}</span>
          </li>)}
        </ul> : <p>{english ? "Select a category to preview its menu entries." : "Seleziona una categoria per vedere le relative voci di menu."}</p>}
        <p className="category-menu-shared">
          <strong>{english ? "Always available" : "Sempre disponibili"}</strong>
          <span>{sharedMenuItems[locale].join(" · ")}</span>
        </p>
      </div>
    </details>

    {removedDetails.length > 0 && <p className="category-removal-note">
      <Icon name="info" size={18} />
      <span>{english
        ? <>Removing {removedDetails.map((category) => category.title.en).join(", ")} hides their specific menu entries. Animal records and history remain stored in your account; selecting the category again restores those entries.</>
        : <>Disattivando {removedDetails.map((category) => category.title.it).join(", ")} nascondi le relative voci dal menu. Le schede degli animali e i registri restano memorizzati nell’account; selezionando di nuovo la categoria, le voci ricompaiono.</>}</span>
    </p>}

    <p className="category-config-footnote">
      {english
        ? "This selection organizes account categories and menu visibility. It does not mean every specialized workflow in those areas is already available."
        : "La selezione organizza le categorie dell’account e la visibilità del menu: non significa che ogni flusso specialistico di queste aree sia già disponibile."}
    </p>

    {saved && <div className="category-config-saved" role="status">
      <Icon name="checkCircle" size={18} />
      <strong>{english ? "Saved" : "Salvato"}</strong>
      <span>{english ? "Your menu will reflect the updated categories." : "Il menu verrà aggiornato con le categorie selezionate."}</span>
    </div>}

    <div className="category-config-actions">
      <span>{isSetup
        ? (english ? "You can change these categories later in Settings." : "Potrai modificare queste categorie in seguito dalle Impostazioni.")
        : (english ? "Changes affect the workspace menu, not stored records." : "Le modifiche riguardano il menu del workspace, non i dati già registrati.")}</span>
      <Button
        onClick={() => void save()}
        disabled={!loaded || loadFailed || saving || minimumMissing || (!isSetup && !dirty)}
      >
        {saving
          ? (english ? "Saving…" : "Salvataggio…")
          : (isSetup ? (english ? "Continue" : "Continua") : (english ? "Save changes" : "Salva modifiche"))}
        {!saving && <Icon name="arrow" size={16} />}
      </Button>
    </div>
  </>;

  if (loading) {
    return isSetup
      ? <main className="category-config category-config-setup"><div className="app-boot"><LoadingState /></div></main>
      : <div className="category-config category-config-settings"><LoadingState /></div>;
  }

  if (isSetup) {
    return <main className="category-config category-config-setup">
      <header className="category-config-header">
        <span className="category-config-brand"><span className="brand-mark"><Icon name="brand" size={22} /></span><strong>Vivarqo</strong></span>
        <span className="category-config-step">{english ? "WORKSPACE SETUP" : "CONFIGURAZIONE WORKSPACE"}</span>
      </header>
      <div className="category-config-container">
        <header className="category-config-intro">
          <span className="eyebrow">{english ? "ONE WORKSPACE, YOUR ANIMAL AREAS" : "UN WORKSPACE, LE TUE CATEGORIE"}</span>
          <h1>{pageTitle}</h1>
          <p>{pageDescription}</p>
        </header>
        {content}
      </div>
    </main>;
  }

  return <div className="category-config category-config-settings">
    <PageHeader
      eyebrow={english ? "WORKSPACE SETTINGS" : "IMPOSTAZIONI WORKSPACE"}
      title={pageTitle}
      description={pageDescription}
    />
    {content}
  </div>;
}
