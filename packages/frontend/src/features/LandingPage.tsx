import type { Locale } from "../lib/domain";
import { Icon } from "../components/ui";
import "./LandingPage.css";

type Feature = { icon: string; title: string; description: string; detail: string };
type Category = { emoji: string; title: string; description: string };
type Faq = { question: string; answer: string };
type Plan = { name: string; description: string; features: string[]; action: string };

type LandingScreenshot = { src: string; title: string; description: string; alt: string; preview?: boolean };
type LandingCopy = {
  nav: { features: string; screenshots: string; categories: string; pricing: string; faq: string; help: string; signIn: string; signUp: string };
  hero: { eyebrow: string; title: string; accent: string; description: string; primary: string; secondary: string; reassurance: string };
  proof: string[];
  screenshots: { eyebrow: string; title: string; description: string; note: string; items: LandingScreenshot[] };
  features: { eyebrow: string; title: string; description: string; items: Feature[] };
  categories: { eyebrow: string; title: string; description: string; items: Category[] };
  difference: { eyebrow: string; title: string; description: string; oldTitle: string; oldItems: string[]; newTitle: string; newItems: string[] };
  pricing: { eyebrow: string; title: string; description: string; freePrice: string; premiumMonthly: string; premiumAnnual: string; perMonth: string; perYear: string; forever: string; free: Plan; premium: Plan; popular: string; taxNote: string; ctaNote: string };
  faq: { eyebrow: string; title: string; description: string; items: Faq[] };
  cta: { eyebrow: string; title: string; description: string; primary: string; secondary: string };
  footer: { tagline: string; product: string; resources: string; legal: string; help: string; contact: string; rights: string };
};

const copy: Record<Locale, LandingCopy> = {
  it: {
    nav: { features: "Funzionalità", screenshots: "Schermate", categories: "Categorie", pricing: "Prezzi", faq: "FAQ", help: "Centro assistenza", signIn: "Accedi", signUp: "Crea account gratuito" },
    hero: {
      eyebrow: "IL GESTIONALE PER CHI ALLEVA E GESTISCE ANIMALI",
      title: "Meno fogli. Più controllo.",
      accent: "Più tempo per i tuoi animali.",
      description: "Schede, alimentazioni, cure, riproduzioni e attività: organizza tutto in un unico spazio e ritrova le informazioni quando ti servono.",
      primary: "Inizia gratis",
      secondary: "Guarda le schermate",
      reassurance: "Piano Free disponibile · Nessun abbonamento necessario per iniziare"
    },
    proof: ["Schede e storico in un unico posto", "Promemoria e scadenze organizzati", "Dati esportabili quando vuoi"],
    screenshots: {
      eyebrow: "DENTRO VIVARQO",
      title: "Dall’anagrafica alla gestione specialistica.",
      description: "Dalla scheda del singolo animale ai registri per acquari, voliere, salute e genetica, fino alle attività quotidiane.",
      note: "Oggi, Alimentazioni, Riproduzione e Finanze sono schermate catturate dall'applicazione. Le altre cinque viste sono anteprime illustrative basate sui moduli reali, non screenshot di produzione. Dati e nomi sono dimostrativi.",
      items: [
        { src: "/product/gestione-animali.svg", title: "Schede animali", description: "Consulta anagrafica, identificativi, profilo specifico e cronologia del singolo animale.", alt: "Anteprima illustrativa della gestione delle schede animali in Vivarqo", preview: true },
        { src: "/product/acquari.svg", title: "Acquari", description: "Organizza vasche, volume, popolazioni e registri dei parametri dell'acqua.", alt: "Anteprima illustrativa della gestione acquari di Vivarqo", preview: true },
        { src: "/product/voliere.svg", title: "Voliere", description: "Gestisci ambienti, capienza, soggetti e movimenti degli uccelli.", alt: "Anteprima illustrativa della gestione voliere di Vivarqo", preview: true },
        { src: "/product/cani-gatti.svg", title: "Cani e gatti", description: "Tieni insieme schede sanitarie, visite, vaccinazioni e trattamenti.", alt: "Anteprima illustrativa della gestione sanitaria di cani e gatti in Vivarqo", preview: true },
        { src: "/product/genetica.svg", title: "Genetica", description: "Raccogli caratteri ed evidenze distinguendo osservazioni, conferme e ipotesi.", alt: "Anteprima illustrativa del registro genetico di Vivarqo", preview: true },
        { src: "/product/alimentazioni.webp", title: "Alimentazioni", description: "Registra pasti singoli o multipli e consulta lo storico.", alt: "Schermata reale della sezione Alimentazioni di Vivarqo" },
        { src: "/product/riproduzione.webp", title: "Riproduzione", description: "Segui cicli, covate, uova e incubazione in un unico percorso.", alt: "Schermata reale della sezione Riproduzione di Vivarqo" },
        { src: "/product/finanze.webp", title: "Finanze", description: "Controlla entrate, uscite e andamento economico.", alt: "Schermata reale della sezione Finanze di Vivarqo" }
      ]
    },
    features: {
      eyebrow: "UNO SPAZIO, TUTTA LA GESTIONE",
      title: "Dalla scheda animale alle attività quotidiane.",
      description: "Gli strumenti essenziali per tenere ordinati i dati e seguire nel tempo ciò che succede nel tuo allevamento.",
      items: [
        { icon: "snake", title: "Schede animali complete", description: "Organizza anagrafiche, identificativi, fotografie, stato e posizione dei tuoi animali.", detail: "Morph, genetica, pesi, mute, note e cronologia restano collegati alla scheda." },
        { icon: "feed", title: "Alimentazione e cura", description: "Registra pasti singoli o multipli, esiti, controlli, visite e trattamenti.", detail: "Ricostruisci lo storico senza rincorrere fogli e appunti." },
        { icon: "egg", title: "Riproduzione e crescita", description: "Segui cicli, accoppiamenti, covate, uova, incubazione e piccoli.", detail: "Mantieni collegati gli eventi e i dati di ogni percorso riproduttivo." },
        { icon: "calendar", title: "Attività e promemoria", description: "Pianifica controlli, pulizie, pesate e altre attività, anche ricorrenti.", detail: "La pagina Oggi e il calendario aiutano a vedere cosa richiede attenzione." },
        { icon: "archive", title: "Inventario e documenti", description: "Tieni sotto controllo scorte, quantità, soglie di riordino e documenti.", detail: "Collega i documenti agli elementi gestionali quando previsto." },
        { icon: "wallet", title: "Finanze e collaborazione", description: "Registra entrate, uscite e budget; condividi il workspace con collaboratori.", detail: "Ruoli e permessi distinguono ciò che ogni persona può consultare o modificare." },
        { icon: "grid", title: "Acquari e voliere", description: "Gestisci vasche, popolazioni, parametri dell'acqua, cambi, quarantene e trattamenti; organizza voliere, soggetti e movimenti.", detail: "I registri specialistici restano collegati agli ambienti e agli animali." },
        { icon: "shield", title: "Salute di cani e gatti", description: "Registra visite, vaccinazioni, trattamenti, controlli, cucciolate e dati dei singoli piccoli.", detail: "Lo storico clinico e riproduttivo segue l'animale e i relativi percorsi." },
        { icon: "link", title: "Schede pubbliche e QR", description: "Condividi una scheda pubblica con i campi che scegli, tramite link o QR, senza rendere pubblici tutti i dati privati.", detail: "Controlli i campi visibili e puoi revocare la condivisione." }
      ]
    },
    categories: {
      eyebrow: "PENSATO PER ESIGENZE DIVERSE",
      title: "Un gestionale, più mondi animali.",
      description: "Scegli una o più categorie durante la configurazione: Vivarqo adatta la navigazione ai moduli che ti interessano.",
      items: [
        { emoji: "🐍", title: "Rettili", description: "Schede, morph, genetica, alimentazione, mute e riproduzione." },
        { emoji: "🐠", title: "Pesci", description: "Acquari, popolazioni, alimentazione, parametri dell'acqua e avannotti." },
        { emoji: "🦜", title: "Uccelli", description: "Voliera, schede, coppie, movimenti, deposizioni e gestione." },
        { emoji: "🐕", title: "Cani e gatti", description: "Anagrafica, salute, visite, trattamenti e percorsi riproduttivi." }
      ]
    },
    difference: {
      eyebrow: "BASTA INFORMAZIONI SPARSE",
      title: "Meno tempo a cercare. Più tempo a gestire.",
      description: "Excel e quaderni possono funzionare all'inizio. Quando aumentano animali, registrazioni e scadenze, ritrovare tutto diventa più complicato.",
      oldTitle: "Tra fogli e appunti",
      oldItems: ["File diversi per ogni registro", "Storici da aggiornare a mano", "Scadenze sparse tra calendari", "Informazioni difficili da condividere"],
      newTitle: "Con Vivarqo",
      newItems: ["Schede e registri collegati", "Cronologia consultabile per animale", "Attività e promemoria in un unico posto", "Workspace condivisi con ruoli e permessi"]
    },
    pricing: {
      eyebrow: "PREZZI CHIARI",
      title: "Inizia gratis. Cresci quando ti serve.",
      description: "Le funzioni gestionali principali sono disponibili anche con il piano Free. Premium amplia le quote e aggiunge collaborazione.",
      freePrice: "0 €",
      premiumMonthly: "4,99 €",
      premiumAnnual: "49,99 €",
      perMonth: "/ mese",
      perYear: "/ anno",
      forever: "Nessun addebito ricorrente",
      free: {
        name: "Free",
        description: "Per iniziare e gestire la tua attività con le quote incluse.",
        features: ["Fino a 15 animali", "Fino a 30 documenti attivi", "512 MiB di spazio privato condiviso tra documenti e foto", "Registri di cura, attività e promemoria", "Riproduzione, inventario, finanze e import/export", "Condivisione pubblica tramite QR"]
        ,action: "Crea account gratuito"
      },
      premium: {
        name: "Premium",
        description: "Per collezioni più ampie e per lavorare con altre persone.",
        features: ["Animali senza limite numerico", "Documenti senza limite numerico", "2 GiB di spazio privato", "Fino a 2 collaboratori aggiuntivi", "Tutte le funzioni gestionali del piano Free", "Abbonamento mensile o annuale"]
        ,action: "Inizia con Vivarqo"
      },
      popular: "PIÙ SPAZIO PER CRESCERE",
      taxNote: "Prezzi di riferimento in EUR. Importo finale, eventuali imposte, periodicità e condizioni sono mostrati nel checkout prima della conferma.",
      ctaNote: "La registrazione crea un account Free. Dopo la verifica email e la configurazione iniziale, Vivarqo apre Abbonamento con il periodo Premium scelto. Il pagamento parte solo dopo la tua conferma nel checkout."
    },
    faq: {
      eyebrow: "DOMANDE FREQUENTI",
      title: "Prima di iniziare",
      description: "Le risposte alle domande più comuni su categorie, importazione e piani.",
      items: [
        { question: "Posso usare Vivarqo gratuitamente?", answer: "Sì. Il piano Free costa 0 € e include fino a 15 animali, 30 documenti attivi e 512 MiB di spazio privato. Le principali funzioni gestionali sono disponibili anche senza Premium." },
        { question: "Cosa cambia con Premium?", answer: "Premium rimuove i limiti numerici su animali e documenti, include 2 GiB di spazio privato e consente di aggiungere fino a 2 collaboratori. È disponibile a 4,99 € al mese o 49,99 € all'anno." },
        { question: "Come attivo Premium dopo la registrazione?", answer: "Scegli mensile o annuale dalla landing, crea l'account e verifica l'email. Dopo la configurazione iniziale, Vivarqo apre Abbonamento con il periodo scelto e ti chiede di confermare il checkout. Nessun pagamento parte dalla registrazione." },
        { question: "Quali animali posso gestire?", answer: "Puoi configurare una o più categorie tra rettili, pesci, uccelli e cani e gatti. I moduli mostrati nell'app dipendono dalle categorie selezionate." },
        { question: "Posso importare i dati che ho in Excel?", answer: "Sì. Con CSV e XLSX puoi importare schede animali, registri generali di cura (pesate, mute, note e alimentazioni), finanze, inventario e registri riproduttivi generici, oltre ai registri specialistici degli acquari, delle voliere e degli uccelli e di cani e gatti (inclusi dati clinici e riproduttivi, cucciolate e singoli cuccioli). La procedura guidata permette di associare le colonne, validare le righe e controllare il risultato prima della conferma. Gli animali e gli ambienti a cui i registri fanno riferimento devono essere già presenti nello stesso account. L'importazione crea nuovi record e non aggiorna quelli esistenti; foto, documenti binari e migrazione completa del workspace si trasferiscono tramite un backup ZIP Vivarqo. I fogli di altri gestionali devono essere adattati ai campi e ai valori ammessi nei modelli scaricabili." },
        { question: "Posso condividere la gestione con altre persone?", answer: "Sì. Con Premium il proprietario può invitare fino a 2 collaboratori aggiuntivi nel proprio workspace, assegnando ruoli e permessi." },
        { question: "Posso usare Vivarqo da smartphone?", answer: "Sì. L'interfaccia è responsive e Vivarqo può essere installato come app PWA dai browser compatibili. I dati gestionali privati richiedono una connessione." }
      ]
    },
    cta: {
      eyebrow: "IL PROSSIMO PASSO È SEMPLICE",
      title: "Metti ordine nella gestione del tuo allevamento.",
      description: "Crea il tuo account, configura le categorie che ti interessano e inizia a organizzare i tuoi dati.",
      primary: "Crea account gratuito",
      secondary: "Hai già un account? Accedi"
    },
    footer: {
      tagline: "Meno fogli. Più controllo. Più tempo per i tuoi animali.",
      product: "PRODOTTO",
      resources: "RISORSE",
      legal: "INFORMAZIONI",
      help: "Centro assistenza",
      contact: "Contatti",
      rights: "Tutti i diritti riservati."
    }
  },
  en: {
    nav: { features: "Features", screenshots: "Screenshots", categories: "Categories", pricing: "Pricing", faq: "FAQ", help: "Help centre", signIn: "Sign in", signUp: "Create free account" },
    hero: {
      eyebrow: "THE MANAGEMENT WORKSPACE FOR ANIMAL KEEPERS",
      title: "Less paperwork. More control.",
      accent: "More time for your animals.",
      description: "Profiles, feeding, care, breeding and tasks: organise everything in one place and find the information when you need it.",
      primary: "Get started for free",
      secondary: "See the screens",
      reassurance: "Free plan available · No subscription required to get started"
    },
    proof: ["Profiles and history in one place", "Reminders and due dates organised", "Export your data when you need it"],
    screenshots: {
      eyebrow: "INSIDE VIVARQO",
      title: "From animal profiles to specialist workflows.",
      description: "From an individual animal profile to the specialist registers for aquariums, aviaries, healthcare and genetics, alongside everyday tasks.",
      note: "Today, Feeding, Breeding and Finance are screenshots captured from the application. The other five views are illustrative previews based on real modules, not production screenshots. Names and data are examples.",
      items: [
        { src: "/product/gestione-animali.svg", title: "Animal profiles", description: "Review identity, identifiers, category-specific details and each animal's history.", alt: "Illustrative preview of Vivarqo animal profiles", preview: true },
        { src: "/product/acquari.svg", title: "Aquariums", description: "Organise tanks, volume, populations and water-parameter registers.", alt: "Illustrative preview of Vivarqo aquarium management", preview: true },
        { src: "/product/voliere.svg", title: "Aviaries", description: "Manage environments, capacity, birds and movements.", alt: "Illustrative preview of Vivarqo aviary management", preview: true },
        { src: "/product/cani-gatti.svg", title: "Dogs and cats", description: "Keep health profiles, visits, vaccinations and treatments together.", alt: "Illustrative preview of dog and cat healthcare management in Vivarqo", preview: true },
        { src: "/product/genetica.svg", title: "Genetics", description: "Record traits and evidence while keeping observations, confirmations and hypotheses distinct.", alt: "Illustrative preview of the Vivarqo genetic record", preview: true },
        { src: "/product/alimentazioni.webp", title: "Feeding", description: "Record single or batch feedings and review their history.", alt: "Real screenshot of the Vivarqo Feeding section" },
        { src: "/product/riproduzione.webp", title: "Breeding", description: "Follow cycles, clutches, eggs and incubation in one workflow.", alt: "Real screenshot of the Vivarqo Breeding section" },
        { src: "/product/finanze.webp", title: "Finances", description: "Review income, expenses and financial trends.", alt: "Real screenshot of the Vivarqo Finance section" }
      ]
    },
    features: {
      eyebrow: "ONE WORKSPACE FOR YOUR DAILY MANAGEMENT",
      title: "From animal profiles to everyday tasks.",
      description: "The essential tools to keep records organised and follow what happens in your collection over time.",
      items: [
        { icon: "snake", title: "Complete animal profiles", description: "Organise records, identifiers, photos, status and location for your animals.", detail: "Morphs, genetics, weights, sheds, notes and history stay linked to each profile." },
        { icon: "feed", title: "Feeding and care", description: "Record single or batch feedings, outcomes, checks, visits and treatments.", detail: "Review history without chasing spreadsheets and notes." },
        { icon: "egg", title: "Breeding and growth", description: "Follow cycles, pairings, clutches, eggs, incubation and offspring.", detail: "Keep events and records connected throughout each breeding journey." },
        { icon: "calendar", title: "Tasks and reminders", description: "Plan checks, cleaning, weigh-ins and other recurring or one-off tasks.", detail: "The Today page and calendar help you see what needs attention." },
        { icon: "archive", title: "Inventory and documents", description: "Track supplies, quantities, reorder thresholds and documents.", detail: "Link documents to relevant records whenever supported." },
        { icon: "wallet", title: "Finances and collaboration", description: "Record income, expenses and budgets; share your workspace with collaborators.", detail: "Roles and permissions define what each person can view or edit." },
        { icon: "grid", title: "Aquariums and aviaries", description: "Manage tanks, populations, water parameters, changes, quarantine and treatments; organise aviaries, birds and movements.", detail: "Specialist registers stay linked to their environments and animals." },
        { icon: "shield", title: "Dog and cat healthcare", description: "Record visits, vaccinations, treatments, checks, litters and individual puppy or kitten records.", detail: "Clinical and breeding histories follow each animal and its related records." },
        { icon: "link", title: "Public profiles and QR", description: "Share a public profile through a link or QR code, choosing which fields are visible without exposing all private data.", detail: "You control the visible fields and can revoke a share." }
      ]
    },
    categories: {
      eyebrow: "BUILT FOR DIFFERENT NEEDS",
      title: "One workspace, different animal worlds.",
      description: "Choose one or more categories during setup: Vivarqo adapts navigation to the modules you need.",
      items: [
        { emoji: "🐍", title: "Reptiles", description: "Profiles, morphs, genetics, feeding, sheds and breeding." },
        { emoji: "🐠", title: "Fish", description: "Aquariums, populations, feeding, water parameters and fry." },
        { emoji: "🦜", title: "Birds", description: "Aviaries, profiles, pairs, movements, laying and management." },
        { emoji: "🐕", title: "Dogs and cats", description: "Profiles, health, visits, treatments and reproductive journeys." }
      ]
    },
    difference: {
      eyebrow: "NO MORE SCATTERED INFORMATION",
      title: "Less time searching. More time managing.",
      description: "Spreadsheets and notebooks can work at first. As animals, records and due dates grow, keeping everything in sync becomes harder.",
      oldTitle: "Across files and notes",
      oldItems: ["Separate files for every register", "History updated by hand", "Due dates spread across calendars", "Information that's hard to share"],
      newTitle: "With Vivarqo",
      newItems: ["Connected profiles and registers", "History available for each animal", "Tasks and reminders in one place", "Shared workspaces with roles and permissions"]
    },
    pricing: {
      eyebrow: "STRAIGHTFORWARD PRICING",
      title: "Start free. Upgrade when you need to.",
      description: "Core management features are available on Free. Premium expands quotas and adds collaboration.",
      freePrice: "€0",
      premiumMonthly: "€4.99",
      premiumAnnual: "€49.99",
      perMonth: "/ month",
      perYear: "/ year",
      forever: "No recurring charge",
      free: {
        name: "Free",
        description: "Get started and manage your collection within the included quotas.",
        features: ["Up to 15 animals", "Up to 30 active documents", "512 MiB of private storage shared by documents and photos", "Care records, tasks and reminders", "Breeding, inventory, finance and import/export", "Public sharing through QR"]
        ,action: "Create free account"
      },
      premium: {
        name: "Premium",
        description: "For larger collections and working with other people.",
        features: ["No animal-count limit", "No document-count limit", "2 GiB of private storage", "Up to 2 additional collaborators", "All management features included in Free", "Monthly or annual subscription"]
        ,action: "Get started with Vivarqo"
      },
      popular: "MORE ROOM TO GROW",
      taxNote: "Reference prices in EUR. The final amount, applicable taxes, billing interval and terms are shown at checkout before confirmation.",
      ctaNote: "Registration creates a Free account. After email verification and initial setup, Vivarqo opens Subscription with your chosen Premium billing period. Payment starts only after you confirm checkout."
    },
    faq: {
      eyebrow: "FREQUENTLY ASKED QUESTIONS",
      title: "Before you get started",
      description: "Answers to common questions about categories, importing and plans.",
      items: [
        { question: "Can I use Vivarqo for free?", answer: "Yes. Free costs €0 and includes up to 15 animals, 30 active documents and 512 MiB of private storage. Core management features are available without Premium." },
        { question: "What do I get with Premium?", answer: "Premium removes animal-count and document-count limits, includes 2 GiB of private storage and lets you add up to 2 collaborators. It costs €4.99 per month or €49.99 per year." },
        { question: "How do I activate Premium after registering?", answer: "Choose monthly or annual on the landing page, create your account and verify your email. After initial setup, Vivarqo opens Subscription with your selected period and asks you to confirm checkout. Registration itself does not start a payment." },
        { question: "Which animals can I manage?", answer: "You can configure one or more categories: reptiles, fish, birds, and dogs and cats. The modules shown in the app depend on the categories you select." },
        { question: "Can I import my Excel data?", answer: "Yes. CSV and XLSX imports cover animal profiles, general care, finance, inventory and general reproduction, as well as specialist aquarium registers, aviaries and bird records, and dedicated dog and cat clinical and reproductive registers (including litters and individual puppies). The guided import maps columns, validates rows and lets you review the result before confirming. Related animals, aquariums and aviaries must already exist in the same account. Imports create new records rather than updating existing ones; photos, binary documents and full-workspace migration are handled through a Vivarqo ZIP backup. Vivarqo detects common column headers automatically; unmatched columns can be mapped manually. Workbooks with multiple sheets are analysed, then each register is imported separately with its own preview and confirmation." },
        { question: "Can I share management with other people?", answer: "Yes. With Premium, the workspace owner can invite up to 2 additional collaborators and assign roles and permissions." },
        { question: "Can I use Vivarqo on my phone?", answer: "Yes. The interface is responsive and Vivarqo can be installed as a PWA from compatible browsers. Private management data requires an internet connection." }
      ]
    },
    cta: {
      eyebrow: "YOUR NEXT STEP IS SIMPLE",
      title: "Bring your animal management together.",
      description: "Create your account, configure the categories you need and start organising your records.",
      primary: "Create free account",
      secondary: "Already have an account? Sign in"
    },
    footer: {
      tagline: "Less paperwork. More control. More time for your animals.",
      product: "PRODUCT",
      resources: "RESOURCES",
      legal: "INFORMATION",
      help: "Help centre",
      contact: "Contact",
      rights: "All rights reserved."
    }
  }
};

export function LandingPage({ locale, onNavigate, onLocaleChange }: {
  locale: Locale;
  onNavigate: (path: string) => void;
  onLocaleChange: (locale: Locale) => void;
}) {
  const c = copy[locale];
  const english = locale === "en";

  return (
    <main className="landing-page">
      <header className="lp-header">
        <div className="lp-container lp-header-inner">
          <a className="lp-brand" href={english ? "/en/" : "/"} aria-label="Vivarqo">
            <span className="lp-brand-mark"><Icon name="brand" size={21} /></span>
            <span>Vivarqo</span>
          </a>
          <nav className="lp-main-nav" aria-label={english ? "Main navigation" : "Navigazione principale"}>
            <a href="#funzioni">{c.nav.features}</a>
            <a href="#schermate">{c.nav.screenshots}</a>
            <a href="#categorie">{c.nav.categories}</a>
            <a href="#prezzi">{c.nav.pricing}</a>
            <a href="#faq">{c.nav.faq}</a>
            <a href={english ? "/en/help/" : "/help/"}>{c.nav.help}</a>
          </nav>
          <div className="lp-header-actions">
            <button type="button" className="lp-language" onClick={() => onLocaleChange(english ? "it" : "en")} aria-label={english ? "Switch to Italian" : "Passa all'inglese"}>
              <Icon name="globe" size={16} /> {english ? "EN" : "IT"}
            </button>
            <button type="button" className="lp-login" onClick={() => onNavigate("/login")}>{c.nav.signIn}</button>
            <button type="button" className="lp-button lp-button-small" onClick={() => onNavigate("/register?plan=free")}>{c.nav.signUp}</button>
          </div>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-container lp-hero-grid">
          <div className="lp-hero-copy">
            <span className="lp-eyebrow"><span />{c.hero.eyebrow}</span>
            <h1>{c.hero.title}<br /><em>{c.hero.accent}</em></h1>
            <p className="lp-hero-description">{c.hero.description}</p>
            <div className="lp-hero-actions">
              <button type="button" className="lp-button" onClick={() => onNavigate("/register?plan=free")}>{c.hero.primary}<Icon name="arrow" size={17} /></button>
              <a className="lp-secondary-link" href="#schermate">{c.hero.secondary}<Icon name="arrow" size={15} /></a>
            </div>
            <p className="lp-reassurance"><Icon name="checkCircle" size={16} />{c.hero.reassurance}</p>
          </div>

          <div className="lp-real-preview-wrap">
            <figure className="lp-real-preview-frame">
              <div className="lp-real-preview-caption">
                <span><i />{english ? "REAL APPLICATION SCREEN" : "SCHERMATA REALE DELL'APP"}</span>
                <span>Vivarqo · {english ? "Today" : "Oggi"}</span>
              </div>
              <img src="/product/oggi.webp" width="560" height="353" alt={english ? "Real Vivarqo Today dashboard showing daily priorities, overview metrics and recent activity" : "Dashboard reale Oggi di Vivarqo con priorità, indicatori riepilogativi e attività recenti"} fetchPriority="high" />
              <figcaption><span>{english ? "Today dashboard" : "Dashboard Oggi"}</span><a href="/product/oggi.webp" target="_blank" rel="noopener noreferrer">{english ? "Open screen" : "Apri schermata"}<Icon name="external" size={13} /></a></figcaption>
            </figure>
            <p className="lp-real-preview-note">{english ? "Actual application interface · Example data" : "Interfaccia reale dell'applicazione · Dati dimostrativi"}</p>
          </div>
        </div>
      </section>

      <section className="lp-proof-strip" aria-label={english ? "Vivarqo benefits" : "Vantaggi di Vivarqo"}>
        <div className="lp-container lp-proof-grid">
          {c.proof.map((item) => <div key={item}><Icon name="check" size={16} />{item}</div>)}
        </div>
      </section>

      <section className="lp-section lp-screenshots" id="schermate">
        <div className="lp-container">
          <div className="lp-section-heading">
            <span className="lp-eyebrow">{c.screenshots.eyebrow}</span>
            <h2>{c.screenshots.title}</h2>
            <p>{c.screenshots.description}</p>
          </div>
          <div className="lp-screenshot-grid">
            {c.screenshots.items.map((item) => (
              <figure className="lp-screenshot-card" key={item.src}>
                <div className="lp-screenshot-image">
                  <a href={item.src} target="_blank" rel="noopener noreferrer" aria-label={(english ? "Open full-size screenshot: " : "Apri screenshot a dimensione originale: ") + item.title}>
                    <img src={item.src} alt={item.alt} loading="lazy" decoding="async" width="560" />
                  </a>
                </div>
                <figcaption>
                  {item.preview && <span className="lp-screenshot-preview-label">{english ? "INTERFACE PREVIEW" : "ANTEPRIMA INTERFACCIA"}</span>}
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <a className="lp-screenshot-open" href={item.src} target="_blank" rel="noopener noreferrer">
                    {english ? "View full-size screen" : "Visualizza schermata completa"} <Icon name="external" size={13} />
                  </a>
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="lp-screenshots-note"><Icon name="info" size={15} />{c.screenshots.note}</p>
        </div>
      </section>

      <section className="lp-section lp-features" id="funzioni">
        <div className="lp-container">
          <div className="lp-section-heading">
            <span className="lp-eyebrow">{c.features.eyebrow}</span>
            <h2>{c.features.title}</h2>
            <p>{c.features.description}</p>
          </div>
          <div className="lp-feature-grid">
            {c.features.items.map((item, index) => (
              <article className="lp-feature-card" key={item.title}>
                <span className={"lp-feature-icon lp-feature-icon-" + (index % 4)}><Icon name={item.icon} size={22} /></span>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                <small>{item.detail}</small>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section lp-categories" id="categorie">
        <div className="lp-container">
          <div className="lp-section-heading">
            <span className="lp-eyebrow">{c.categories.eyebrow}</span>
            <h2>{c.categories.title}</h2>
            <p>{c.categories.description}</p>
          </div>
          <div className="lp-category-grid">
            {c.categories.items.map((item) => (
              <article className="lp-category-card" key={item.title}>
                <span className="lp-category-emoji" aria-hidden="true">{item.emoji}</span>
                <div><h3>{item.title}</h3><p>{item.description}</p></div>
                <Icon name="external" size={17} />
              </article>
            ))}
          </div>
          <p className="lp-category-note">{english ? "Choose only the categories you need. You can change your selection later in account settings." : "Seleziona soltanto le categorie che ti servono. Potrai modificare la scelta in seguito dalle impostazioni dell'account."}</p>
          <a className="lp-secondary-link lp-category-details-link" href={english ? "/en/help/" : "/help/"}>{english ? "Explore the help centre and feature guides" : "Consulta il Centro assistenza e le guide alle funzionalità"}<Icon name="arrow" size={15} /></a>
        </div>
      </section>

      <section className="lp-section lp-difference">
        <div className="lp-container lp-difference-grid">
          <div className="lp-difference-copy">
            <span className="lp-eyebrow">{c.difference.eyebrow}</span>
            <h2>{c.difference.title}</h2>
            <p>{c.difference.description}</p>
          </div>
          <div className="lp-difference-panels">
            <article className="lp-difference-card lp-difference-old">
              <span className="lp-difference-card-label">{english ? "THE OLD WAY" : "IL METODO DI SEMPRE"}</span>
              <h3>{c.difference.oldTitle}</h3>
              <ul>{c.difference.oldItems.map((item) => <li key={item}><Icon name="close" size={16} />{item}</li>)}</ul>
            </article>
            <article className="lp-difference-card lp-difference-new">
              <span className="lp-difference-card-label">{english ? "A MORE ORGANISED WAY" : "UN MODO PIÙ ORDINATO"}</span>
              <h3>{c.difference.newTitle}</h3>
              <ul>{c.difference.newItems.map((item) => <li key={item}><Icon name="check" size={16} />{item}</li>)}</ul>
            </article>
          </div>
        </div>
      </section>

      <section className="lp-section lp-pricing" id="prezzi">
        <div className="lp-container">
          <div className="lp-section-heading">
            <span className="lp-eyebrow">{c.pricing.eyebrow}</span>
            <h2>{c.pricing.title}</h2>
            <p>{c.pricing.description}</p>
          </div>
          <div className="lp-pricing-grid">
            <article className="lp-plan-card">
              <div className="lp-plan-top"><span className="lp-plan-name">{c.pricing.free.name}</span><span className="lp-plan-current">{english ? "START HERE" : "PER INIZIARE"}</span></div>
              <div className="lp-plan-price"><strong>{c.pricing.freePrice}</strong><span>{c.pricing.forever}</span></div>
              <p>{c.pricing.free.description}</p>
              <ul>{c.pricing.free.features.map((feature) => <li key={feature}><Icon name="check" size={16} />{feature}</li>)}</ul>
              <button type="button" className="lp-button lp-button-outline" onClick={() => onNavigate("/register?plan=free")}>{c.pricing.free.action}<Icon name="arrow" size={16} /></button>
            </article>
            <article className="lp-plan-card lp-plan-premium">
              <div className="lp-plan-ribbon">{c.pricing.popular}</div>
              <div className="lp-plan-top"><span className="lp-plan-name">{c.pricing.premium.name}</span><span className="lp-plan-premium-mark">PREMIUM</span></div>
              <div className="lp-plan-price"><strong>{c.pricing.premiumMonthly}</strong><span>{c.pricing.perMonth}</span></div>
              <div className="lp-plan-annual"><strong>{c.pricing.premiumAnnual}</strong> {c.pricing.perYear}</div>
              <p>{c.pricing.premium.description}</p>
              <ul>{c.pricing.premium.features.map((feature) => <li key={feature}><Icon name="check" size={16} />{feature}</li>)}</ul>
              <div className="lp-plan-actions">
                <button type="button" className="lp-button" onClick={() => onNavigate("/register?plan=monthly")}>{english ? "Choose monthly" : "Scegli mensile"}<Icon name="arrow" size={16} /></button>
                <button type="button" className="lp-button lp-button-outline" onClick={() => onNavigate("/register?plan=annual")}>{english ? "Choose annual" : "Scegli annuale"}<Icon name="arrow" size={16} /></button>
              </div>
            </article>
          </div>
          <p className="lp-pricing-note">{c.pricing.taxNote}</p>
          <p className="lp-pricing-cta-note"><Icon name="info" size={15} />{c.pricing.ctaNote}</p>
        </div>
      </section>

      <section className="lp-section lp-faq" id="faq">
        <div className="lp-container lp-faq-grid">
          <div className="lp-faq-intro">
            <span className="lp-eyebrow">{c.faq.eyebrow}</span>
            <h2>{c.faq.title}</h2>
            <p>{c.faq.description}</p>
          </div>
          <div className="lp-faq-list">
            {c.faq.items.map((item) => <details key={item.question} className="lp-faq-item">
              <summary>{item.question}<span>+</span></summary>
              <p>{item.answer}</p>
            </details>)}
          </div>
        </div>
      </section>

      <section className="lp-final-cta">
        <div className="lp-container lp-final-cta-inner">
          <div><span className="lp-eyebrow">{c.cta.eyebrow}</span><h2>{c.cta.title}</h2><p>{c.cta.description}</p></div>
          <div className="lp-final-actions">
            <button type="button" className="lp-button lp-button-light" onClick={() => onNavigate("/register?plan=free")}>{c.cta.primary}<Icon name="arrow" size={16} /></button>
            <button type="button" className="lp-cta-login" onClick={() => onNavigate("/login")}>{c.cta.secondary}</button>
          </div>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-container">
          <div className="lp-footer-main">
            <div className="lp-footer-brand">
              <a className="lp-brand" href={english ? "/en/" : "/"} aria-label="Vivarqo"><span className="lp-brand-mark"><Icon name="brand" size={21} /></span><span>Vivarqo</span></a>
              <p>{c.footer.tagline}</p>
            </div>
            <div className="lp-footer-column"><strong>{c.footer.product}</strong><a href="#funzioni">{c.nav.features}</a><a href="#categorie">{c.nav.categories}</a><a href="#prezzi">{c.nav.pricing}</a></div>
            <div className="lp-footer-column"><strong>{c.footer.resources}</strong><a href="#faq">{c.nav.faq}</a><a href={english ? "/en/help/" : "/help/"}>{c.footer.help}</a><a href={english ? "/en/help/#contatti" : "/help/#contatti"}>{c.footer.contact}</a><button type="button" onClick={() => onNavigate("/register?plan=free")}>{c.nav.signUp}</button><button type="button" onClick={() => onNavigate("/login")}>{c.nav.signIn}</button></div>
            <div className="lp-footer-column"><strong>{c.footer.legal}</strong><a href={english ? "/en/legal/privacy/" : "/legal/privacy/"}>{english ? "Privacy notice" : "Privacy"}</a><a href={english ? "/en/legal/cookies/" : "/legal/cookies/"}>{english ? "Cookie notice" : "Cookie"}</a><a href={english ? "/en/legal/terms/" : "/legal/terms/"}>{english ? "Terms and conditions" : "Termini e condizioni"}</a><a href={english ? "/en/legal/accessibility/" : "/legal/accessibility/"}>{english ? "Accessibility" : "Accessibilità"}</a></div>
          </div>
          <div className="lp-footer-bottom"><span>© {new Date().getFullYear()} Vivarqo. {c.footer.rights}</span><button type="button" onClick={() => onLocaleChange(english ? "it" : "en")}><Icon name="globe" size={15} />{english ? "English · Switch to Italian" : "Italiano · Switch to English"}</button></div>
        </div>
      </footer>
    </main>
  );
}
