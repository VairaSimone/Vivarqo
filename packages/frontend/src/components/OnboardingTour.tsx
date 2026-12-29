import { useState } from "react";
import type { Locale } from "../lib/domain";
import { Button, Icon } from "../components/ui";

type AnimalCategory = "reptiles" | "fish" | "birds" | "dogs_cats";

type TourStep = {
  key: string;
  icon: string;
  path: string;
  title: { it: string; en: string };
  description: { it: string; en: string };
  tip: { it: string; en: string };
};

const categorySteps: Record<AnimalCategory, TourStep> = {
  reptiles: {
    key: "reptiles",
    icon: "snake",
    path: "/animals?create=1&category=reptiles",
    title: { it: "Rettili: crea le prime schede", en: "Reptiles: create your first profiles" },
    description: {
      it: "Parti dalle schede degli esemplari. Da lì puoi registrare alimentazioni, pesi, mute e note, e poi organizzare riproduzioni e genetica.",
      en: "Start with individual animal profiles. From there you can record feedings, weights, sheds and notes, then manage breeding and genetics.",
    },
    tip: {
      it: "Per iniziare bastano nome, specie e sesso. Le informazioni più dettagliate possono essere aggiunte in seguito.",
      en: "A name, species and sex are enough to get started. You can add the more detailed information later.",
    },
  },
  fish: {
    key: "fish",
    icon: "box",
    path: "/aquariums?create=1",
    title: { it: "Pesci: configura il primo acquario", en: "Fish: set up your first aquarium" },
    description: {
      it: "Crea una vasca indicando nome, tipologia d'acqua e volume. In seguito potrai inserire manualmente i parametri, gestire la popolazione e registrare manutenzioni e riproduzioni.",
      en: "Create a tank with its name, water type and volume. Then you can enter water readings manually, manage its population, and record maintenance and breeding.",
    },
    tip: {
      it: "Le misurazioni vengono inserite nel gestionale: non è richiesta né prevista una lettura automatica da sensori.",
      en: "Measurements are entered in the app; automatic sensor readings are not required or included.",
    },
  },
  birds: {
    key: "birds",
    icon: "leaf",
    path: "/aviaries?create=1",
    title: { it: "Uccelli: prepara la prima voliera", en: "Birds: set up your first aviary" },
    description: {
      it: "Crea lo spazio, registra gli uccelli nella sezione Animali e assegnali alla voliera. Potrai poi seguire capienza, manutenzione, spostamenti e coppie riproduttive.",
      en: "Create the space, add bird profiles in Animals and assign them to the aviary. You can then track capacity, maintenance, movements and breeding pairs.",
    },
    tip: {
      it: "La voliera è lo spazio di gestione; ogni uccello mantiene comunque la propria scheda individuale.",
      en: "The aviary is the managed space; each bird still keeps its own individual profile.",
    },
  },
  dogs_cats: {
    key: "dogs_cats",
    icon: "checkCircle",
    path: "/animals?create=1&category=dogs_cats",
    title: { it: "Cani e gatti: crea il primo profilo", en: "Dogs and cats: create your first profile" },
    description: {
      it: "Registra il cane o il gatto. Nella sezione Cura e salute potrai aggiungere vaccinazioni, visite, terapie, antiparassitari, peso e relative scadenze.",
      en: "Add the dog or cat profile. In Health & care you can record vaccinations, visits, therapies, parasite prevention, weight and due dates.",
    },
    tip: {
      it: "Puoi registrare anche veterinario, microchip, allergie e condizioni croniche nella scheda sanitaria.",
      en: "You can also keep the vet contact, microchip, allergies and chronic conditions in the medical profile.",
    },
  },
};

const categoryLabels: Record<AnimalCategory, { it: string; en: string }> = {
  reptiles: { it: "Rettili", en: "Reptiles" },
  fish: { it: "Pesci", en: "Fish" },
  birds: { it: "Uccelli", en: "Birds" },
  dogs_cats: { it: "Cani e gatti", en: "Dogs and cats" },
};

const finalStep: TourStep = {
  key: "today",
  icon: "calendar",
  path: "/today",
  title: { it: "Tieni sotto controllo le priorità", en: "Keep track of your priorities" },
  description: {
    it: "La pagina Oggi raccoglie attività, promemoria e aggiornamenti recenti. Il calendario e le altre sezioni restano disponibili dalla navigazione.",
    en: "The Today page brings together tasks, reminders and recent updates. The calendar and the other sections remain available from the navigation.",
  },
  tip: {
    it: "La checklist in dashboard ti propone il prossimo passo per ciascuna categoria abilitata.",
    en: "The dashboard checklist suggests the next step for every enabled category.",
  },
};

const setupStep: TourStep = {
  key: "setup",
  icon: "leaf",
  path: "/settings/categories",
  title: { it: "Scegli le categorie da gestire", en: "Choose the categories you manage" },
  description: {
    it: "Abilita soltanto le categorie che ti servono. La navigazione e i suggerimenti iniziali si adatteranno alla tua scelta.",
    en: "Enable only the categories you need. Navigation and getting-started suggestions will adapt to your selection.",
  },
  tip: {
    it: "Puoi modificare la selezione in qualsiasi momento dalle impostazioni delle categorie.",
    en: "You can change your selection at any time in category settings.",
  },
};

export function OnboardingTour({ locale, categories, initialStep = 0, onNavigate, onStepChange, onComplete, onSkip, onInterrupt }: {
  locale: Locale;
  categories: string[];
  initialStep?: number;
  onNavigate: (path: string) => void;
  onStepChange: (step: number) => void;
  onComplete: (step: number) => void;
  onSkip: (step: number) => void;
  onInterrupt: (step: number) => void;
}) {
  const english = locale === "en";
  const selected = categories.filter((category): category is AnimalCategory => category in categorySteps);
  const steps = [...(selected.length ? selected.map((category) => categorySteps[category]) : [setupStep]), finalStep];
  const [step, setStep] = useState(() => Math.max(0, Math.min(initialStep, steps.length - 1)));
  const current = steps[step] ?? finalStep;
  const category = current.key in categoryLabels ? categoryLabels[current.key as AnimalCategory] : null;

  function changeStep(next: number) {
    const bounded = Math.max(0, Math.min(next, steps.length - 1));
    setStep(bounded);
    onStepChange(bounded);
  }

  return <div className="onboarding-backdrop" role="presentation">
    <section className="onboarding-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <header className="onboarding-header">
        <span className="onboarding-brand"><span className="brand-mark"><Icon name="brand" /></span><span><strong>Vivarqo</strong><small>{english ? "Your animal management workspace" : "Il tuo spazio di gestione"}</small></span></span>
        <button type="button" className="onboarding-close" onClick={() => onInterrupt(step)} aria-label={english ? "Close tutorial and resume later" : "Chiudi il tutorial e riprendi più tardi"}><Icon name="close" /></button>
      </header>
      <div className="onboarding-progress" aria-label={english ? "Step " + (step + 1) + " of " + steps.length : "Passaggio " + (step + 1) + " di " + steps.length}>
        {steps.map((item, index) => <span key={item.key} className={index <= step ? "done" : ""} />)}
      </div>
      <div className="onboarding-body">
        <div className="onboarding-step-count">{english ? "GETTING STARTED · " : "PER INIZIARE · "}{String(step + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}</div>
        <div className="onboarding-icon"><Icon name={current.icon} size={25} /></div>
        {category && <div className="onboarding-step-count">{english ? "CATEGORY · " : "CATEGORIA · "}{english ? category.en : category.it}</div>}
        <h2 id="onboarding-title">{english ? current.title.en : current.title.it}</h2>
        <p className="onboarding-description">{english ? current.description.en : current.description.it}</p>
        <button type="button" className="onboarding-open-section" onClick={() => { onInterrupt(step); onNavigate(current.path); }}>{english ? "Open this section" : "Apri questa sezione"} <Icon name="arrow" size={14} /></button>
        <div className="onboarding-tip"><Icon name="info" /><span>{english ? current.tip.en : current.tip.it}</span></div>
      </div>
      <footer className="onboarding-footer">
        <button type="button" className="onboarding-skip" onClick={() => onSkip(step)}>{english ? "Skip tutorial" : "Salta il tutorial"}</button>
        <div className="onboarding-actions">
          {step > 0 && <Button variant="secondary" onClick={() => changeStep(step - 1)}>{english ? "Back" : "Indietro"}</Button>}
          {step < steps.length - 1
            ? <Button onClick={() => changeStep(step + 1)}>{english ? "Continue" : "Continua"} <Icon name="arrow" size={15} /></Button>
            : <Button onClick={() => onComplete(step)}>{english ? "Let's get started" : "Iniziamo"} <Icon name="arrow" size={15} /></Button>}
        </div>
      </footer>
    </section>
  </div>;
}
