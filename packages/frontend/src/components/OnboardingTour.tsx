import { useState } from "react";
import type { Locale } from "../lib/domain";
import { Button, Icon } from "../components/ui";

type AnimalCategory = "reptiles" | "fish" | "birds" | "dogs_cats";
type TourHighlight = {
  title: Record<Locale, string>;
  description: Record<Locale, string>;
};
type TourStep = {
  key: string;
  icon: string;
  path: string;
  category?: AnimalCategory;
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  highlights: Record<Locale, TourHighlight[]>;
  tip: Record<Locale, string>;
};

const categoryLabels: Record<AnimalCategory, Record<Locale, string>> = {
  reptiles: { it: "Rettili", en: "Reptiles" },
  fish: { it: "Pesci", en: "Fish" },
  birds: { it: "Uccelli", en: "Birds" },
  dogs_cats: { it: "Cani e gatti", en: "Dogs and cats" },
};

const workspaceStep: TourStep = {
  key: "workspace",
  icon: "home",
  path: "/today",
  title: { it: "Il workspace, tutto in un unico posto", en: "Your workspace, all in one place" },
  description: {
    it: "Vivarqo collega le informazioni degli animali alle attività quotidiane, alle scadenze e agli strumenti di gestione. Il menu si adatta alle categorie che hai scelto: trovi le funzioni pertinenti senza dover attraversare sezioni che non utilizzi.",
    en: "Vivarqo connects animal records with daily tasks, due dates and management tools. The navigation adapts to the categories you selected, so the sections you use stay easy to find.",
  },
  highlights: {
    it: [
      { title: "Oggi e calendario", description: "Controlla attività, promemoria, scadenze e aggiornamenti recenti. Il calendario ti aiuta a distribuire il lavoro nel tempo." },
      { title: "Schede e registri", description: "Le informazioni sono collegate agli animali, agli acquari o alle voliere, così lo storico resta consultabile nel contesto corretto." },
      { title: "Gestione dell'allevamento", description: "Inventario, documenti, registro economico, importazione ed esportazione sono raccolti nelle sezioni di gestione." },
      { title: "Workspace condivisi", description: "Puoi invitare collaboratori e assegnare ruoli e permessi, mantenendo separato l'accesso ai dati del workspace." },
    ],
    en: [
      { title: "Today and calendar", description: "Review tasks, reminders, due dates and recent updates. The calendar helps you plan work over time." },
      { title: "Profiles and registers", description: "Information stays linked to the relevant animal, aquarium or aviary, keeping its history in context." },
      { title: "Breeding management", description: "Inventory, documents, the financial register, imports and exports are grouped in the management sections." },
      { title: "Shared workspaces", description: "Invite collaborators and assign roles and permissions while keeping access to workspace data controlled." },
    ],
  },
  tip: {
    it: "Non devi completare tutto subito. Puoi seguire i passaggi in ordine oppure aprire direttamente la sezione che ti interessa.",
    en: "You do not need to complete everything now. Follow the steps in order or open the section you want to explore.",
  },
};

const categorySteps: Record<AnimalCategory, TourStep[]> = {
  reptiles: [
    {
      key: "reptiles-profiles",
      category: "reptiles",
      icon: "snake",
      path: "/animals?create=1&category=reptiles",
      title: { it: "Rettili: crea e organizza le schede", en: "Reptiles: create and organise profiles" },
      description: {
        it: "La scheda individuale è il punto di partenza per ogni esemplare. Raccoglie i dati identificativi e ti permette di collegare nel tempo registrazioni, documenti e posizione dell'animale.",
        en: "The individual profile is the starting point for each animal. It stores identification details and lets you connect records, documents and the animal's location over time.",
      },
      highlights: {
        it: [
          { title: "Identificazione completa", description: "Registra nome, specie, sesso, data di nascita, identificativi e informazioni sull'origine." },
          { title: "Morfologia e genealogia", description: "Aggiungi morph, annotazioni genetiche e collegamenti con madre e padre quando conosciuti." },
          { title: "Posizione e documenti", description: "Associa l'esemplare a uno spazio o a una collocazione e conserva fotografie e documenti nella sua scheda." },
        ],
        en: [
          { title: "Animal identification", description: "Record the name, species, sex, birth date, identifiers and origin details." },
          { title: "Morphs and lineage", description: "Add morphs, genetic notes and links to the mother and father when known." },
          { title: "Location and documents", description: "Assign the animal to a space or location and keep photos and documents with its profile." },
        ],
      },
      tip: {
        it: "Puoi iniziare dai dati essenziali e completare i campi più specifici in seguito: non serve avere tutte le informazioni a disposizione al primo inserimento.",
        en: "Start with the essential details and complete the more specific fields later. You do not need every piece of information for the first entry.",
      },
    },
    {
      key: "reptiles-care",
      category: "reptiles",
      icon: "feed",
      path: "/feeding?create=1",
      title: { it: "Rettili: registra la gestione quotidiana", en: "Reptiles: record everyday care" },
      description: {
        it: "Alimentazioni, pesi, mute e note costruiscono lo storico dell'esemplare. Registrare gli eventi man mano che avvengono rende più semplice controllare andamento, regolarità e informazioni da recuperare.",
        en: "Feedings, weights, sheds and notes build each animal's history. Recording events as they happen makes it easier to review trends, routines and information you may need later.",
      },
      highlights: {
        it: [
          { title: "Alimentazioni", description: "Registra un pasto per un animale o per più esemplari, indicando data, alimento ed esito." },
          { title: "Pesi e mute", description: "Aggiungi misurazioni e registrazioni delle mute per consultare lo storico e seguire i cambiamenti nel tempo." },
          { title: "Cure, note e promemoria", description: "Conserva osservazioni e registrazioni di cura e usa attività e promemoria per non perdere le scadenze." },
        ],
        en: [
          { title: "Feeding records", description: "Record a feeding for one animal or multiple animals, including the date, food and outcome." },
          { title: "Weights and sheds", description: "Add measurements and shedding records to review history and follow changes over time." },
          { title: "Care, notes and reminders", description: "Keep observations and care records, and use tasks and reminders to stay on top of due dates." },
        ],
      },
      tip: {
        it: "Quando registri un evento, seleziona l'esemplare corretto e usa la data effettiva: lo storico sarà più affidabile e utile da consultare.",
        en: "When recording an event, select the correct animal and use the actual date. Its history will be more reliable and useful.",
      },
    },
    {
      key: "reptiles-specialist",
      category: "reptiles",
      icon: "egg",
      path: "/reproduction",
      title: { it: "Rettili: spazi, riproduzione e genetica", en: "Reptiles: spaces, breeding and genetics" },
      description: {
        it: "Quando le schede sono pronte puoi passare all'organizzazione degli spazi e alla gestione riproduttiva. I dati dei genitori, gli eventi e le covate aiutano a mantenere collegata la storia degli animali.",
        en: "Once profiles are in place, you can organise spaces and manage reproduction. Parent details, events and clutches help keep each animal's history connected.",
      },
      highlights: {
        it: [
          { title: "Stanze, rack e collocazioni", description: "Organizza gli spazi in ambienti e posizioni, poi assegna gli animali alle collocazioni che utilizzi." },
          { title: "Cicli e covate", description: "Gestisci coppie e cicli riproduttivi, registra gli eventi e collega le covate al relativo percorso." },
          { title: "Uova e incubazione", description: "Registra le uova e aggiungi controlli di incubazione per conservare le misurazioni e lo stato nel tempo." },
          { title: "Genetica e genealogia", description: "Consulta il catalogo genetico, i caratteri registrati, la genealogia e gli strumenti di calcolo degli accoppiamenti." },
        ],
        en: [
          { title: "Rooms, racks and locations", description: "Organise spaces into environments and positions, then assign animals to the locations you use." },
          { title: "Cycles and clutches", description: "Manage pairs and breeding cycles, record events and link clutches to the relevant breeding history." },
          { title: "Eggs and incubation", description: "Register eggs and add incubation checks to preserve measurements and status over time." },
          { title: "Genetics and lineage", description: "Explore the genetic catalogue, recorded traits, pedigrees and pairing calculation tools." },
        ],
      },
      tip: {
        it: "Collega ogni evento al ciclo e agli animali corretti: eviterai di perdere il rapporto tra riproduttori, covate, uova e piccoli.",
        en: "Link every event to the correct cycle and animals to preserve the relationship between breeders, clutches, eggs and offspring.",
      },
    },
  ],
  fish: [
    {
      key: "fish-aquariums",
      category: "fish",
      icon: "box",
      path: "/aquariums?create=1",
      title: { it: "Pesci: configura acquari e vasche", en: "Fish: set up aquariums and tanks" },
      description: {
        it: "Ogni acquario diventa un contenitore gestionale con le proprie caratteristiche. Da lì puoi collegare popolazione, misurazioni dell'acqua, manutenzioni e attività specifiche della vasca.",
        en: "Each aquarium becomes a managed space with its own details. You can connect its population, water readings, maintenance and tank-specific activities.",
      },
      highlights: {
        it: [
          { title: "Dati della vasca", description: "Inserisci nome, tipologia d'acqua, volume, data di allestimento e posizione." },
          { title: "Una storia per ogni acquario", description: "Misurazioni, cambi d'acqua, manutenzioni e trattamenti restano associati alla vasca corretta." },
          { title: "Popolazione collegata", description: "Registra specie e quantità presenti e aggiorna la popolazione quando cambia." },
        ],
        en: [
          { title: "Tank details", description: "Enter the name, water type, volume, setup date and location." },
          { title: "A history for each aquarium", description: "Readings, water changes, maintenance and treatments stay linked to the correct tank." },
          { title: "Linked population", description: "Record the species and quantities present, and update the population when it changes." },
        ],
      },
      tip: {
        it: "Dai alle vasche nomi facilmente riconoscibili e inserisci il volume corretto: saranno più semplici da selezionare quando registri un'attività.",
        en: "Give tanks recognisable names and enter the correct volume. They will be easier to select when recording an activity.",
      },
    },
    {
      key: "fish-water",
      category: "fish",
      icon: "calendar",
      path: "/aquariums?reading=1",
      title: { it: "Pesci: monitora i parametri dell'acqua", en: "Fish: monitor water parameters" },
      description: {
        it: "Il registro delle misurazioni conserva i valori rilevati e ti permette di consultare lo storico. Puoi impostare intervalli di riferimento personalizzati per tenere sotto controllo i parametri che ti interessano.",
        en: "The water-reading register stores measured values and lets you review their history. You can set custom reference ranges to monitor the parameters that matter to you.",
      },
      highlights: {
        it: [
          { title: "Misurazioni manuali", description: "Registra temperatura, pH, GH, KH, ammoniaca, nitriti, nitrati, salinità e TDS quando disponibili." },
          { title: "Storico e grafici", description: "Consulta le misurazioni nel tempo e osserva l'andamento dei parametri registrati." },
          { title: "Intervalli personalizzati", description: "Definisci valori minimi e massimi di riferimento per i parametri supportati." },
        ],
        en: [
          { title: "Manual readings", description: "Record temperature, pH, GH, KH, ammonia, nitrites, nitrates, salinity and TDS when available." },
          { title: "History and charts", description: "Review measurements over time and inspect the trends of recorded parameters." },
          { title: "Custom ranges", description: "Set minimum and maximum reference values for supported parameters." },
        ],
      },
      tip: {
        it: "Le misurazioni sono inserite manualmente: annota data e valori rilevati in modo coerente per rendere confrontabile lo storico.",
        en: "Readings are entered manually. Record dates and measured values consistently so the history can be compared over time.",
      },
    },
    {
      key: "fish-management",
      category: "fish",
      icon: "feed",
      path: "/aquariums?section=population",
      title: { it: "Pesci: popolazione, manutenzione e riproduzione", en: "Fish: population, maintenance and breeding" },
      description: {
        it: "La gestione dell'acquario non si ferma ai parametri dell'acqua. Puoi conservare lo storico delle operazioni, seguire i trattamenti e registrare i percorsi riproduttivi e la crescita degli avannotti.",
        en: "Aquarium management goes beyond water readings. Keep a history of maintenance, track treatments and record breeding activity and fry development.",
      },
      highlights: {
        it: [
          { title: "Cambi e manutenzione", description: "Registra cambi d'acqua, manutenzione dei filtri, materiali utilizzati e prossime scadenze." },
          { title: "Trattamenti e dosaggi", description: "Tieni traccia di quarantene, trattamenti e dosaggi dei prodotti collegati all'acquario." },
          { title: "Alimentazione e riproduzione", description: "Gestisci registri di alimentazione, riproduzioni, lotti di avannotti, osservazioni di crescita e perdite." },
        ],
        en: [
          { title: "Water changes and maintenance", description: "Record water changes, filter maintenance, materials used and upcoming due dates." },
          { title: "Treatments and dosages", description: "Track quarantines, treatments and product dosages linked to the aquarium." },
          { title: "Feeding and breeding", description: "Manage feeding records, breeding, fry batches, growth observations and losses." },
        ],
      },
      tip: {
        it: "Registra le operazioni subito dopo averle effettuate: il registro della vasca diventa un riferimento concreto per la manutenzione successiva.",
        en: "Record operations soon after carrying them out. The tank register then becomes a practical reference for future maintenance.",
      },
    },
  ],
  birds: [
    {
      key: "birds-aviaries",
      category: "birds",
      icon: "leaf",
      path: "/aviaries?create=1",
      title: { it: "Uccelli: organizza voliere e spazi", en: "Birds: organise aviaries and spaces" },
      description: {
        it: "La voliera rappresenta lo spazio in cui organizzi gli uccelli. Puoi definirne caratteristiche e capienza, poi utilizzare assegnazioni e movimenti per mantenere aggiornata la disposizione.",
        en: "An aviary represents the space where you organise your birds. Define its characteristics and capacity, then use assignments and movements to keep placements up to date.",
      },
      highlights: {
        it: [
          { title: "Struttura della voliera", description: "Inserisci nome, ambiente, capienza e informazioni utili a riconoscere lo spazio." },
          { title: "Assegnazioni e movimenti", description: "Collega le schede degli uccelli alle voliere e registra gli spostamenti tra gli spazi." },
          { title: "Manutenzione e note", description: "Conserva note, interventi di manutenzione e storico delle attività svolte nella voliera." },
        ],
        en: [
          { title: "Aviary details", description: "Enter the name, environment, capacity and information that helps identify the space." },
          { title: "Assignments and movements", description: "Link bird profiles to aviaries and record movements between spaces." },
          { title: "Maintenance and notes", description: "Keep notes, maintenance work and a history of activities performed in the aviary." },
        ],
      },
      tip: {
        it: "La capienza è riferita allo spazio: mantieni aggiornate le assegnazioni quando un uccello viene trasferito.",
        en: "Capacity belongs to the space. Keep assignments up to date whenever a bird is moved.",
      },
    },
    {
      key: "birds-profiles",
      category: "birds",
      icon: "checkCircle",
      path: "/animals?create=1&category=birds",
      title: { it: "Uccelli: crea le schede individuali", en: "Birds: create individual profiles" },
      description: {
        it: "Ogni uccello mantiene una propria scheda, anche quando è assegnato a una voliera. Questo ti permette di consultare identificazione, dati personali e registrazioni senza confondere l'animale con lo spazio in cui si trova.",
        en: "Each bird keeps an individual profile even when assigned to an aviary. You can review identification, personal details and records without confusing the animal with the space it occupies.",
      },
      highlights: {
        it: [
          { title: "Specie e identificazione", description: "Registra specie, sesso, anello e altri identificativi individuali." },
          { title: "Dati documentali", description: "Inserisci i dati CITES e conserva i documenti collegati al singolo soggetto." },
          { title: "Assegnazione alla voliera", description: "Dalla gestione delle voliere puoi collegare la scheda individuale allo spazio in cui l'uccello è ospitato." },
        ],
        en: [
          { title: "Species and identification", description: "Record species, sex, ring details and other individual identifiers." },
          { title: "Document details", description: "Enter CITES details and keep documents linked to the individual bird." },
          { title: "Aviary assignment", description: "From aviary management, link the individual profile to the space where the bird is housed." },
        ],
      },
      tip: {
        it: "Crea prima la scheda individuale e poi assegna l'uccello alla voliera: in questo modo mantieni separati i dati dell'animale e quelli dello spazio.",
        en: "Create the individual profile first, then assign the bird to an aviary. This keeps animal data separate from space details.",
      },
    },
    {
      key: "birds-breeding",
      category: "birds",
      icon: "egg",
      path: "/aviaries?section=pairs",
      title: { it: "Uccelli: segui coppie e riproduzione", en: "Birds: manage pairs and breeding" },
      description: {
        it: "Le coppie riproduttive collegano i soggetti ai relativi percorsi riproduttivi. Puoi registrare gli eventi e mantenere organizzati i dati di covate, uova e piccoli.",
        en: "Breeding pairs connect individual birds to their reproductive history. Record events and keep clutch, egg and offspring information organised.",
      },
      highlights: {
        it: [
          { title: "Coppie riproduttive", description: "Registra i componenti della coppia e consulta le associazioni riproduttive." },
          { title: "Eventi e covate", description: "Conserva gli eventi riproduttivi e le informazioni sulle covate collegate." },
          { title: "Uova e piccoli", description: "Organizza le registrazioni relative a uova, incubazione e piccoli quando previste dal percorso." },
        ],
        en: [
          { title: "Breeding pairs", description: "Register the birds in each pair and review their breeding associations." },
          { title: "Events and clutches", description: "Keep reproductive events and the linked clutch information together." },
          { title: "Eggs and offspring", description: "Organise records for eggs, incubation and offspring as part of the breeding history." },
        ],
      },
      tip: {
        it: "Associa sempre i soggetti corretti alla coppia: è il collegamento che permette di mantenere coerenti le registrazioni successive.",
        en: "Always link the correct birds to a pair. This is what keeps subsequent breeding records consistent.",
      },
    },
  ],
  dogs_cats: [
    {
      key: "companions-profiles",
      category: "dogs_cats",
      icon: "checkCircle",
      path: "/animals?create=1&category=dogs_cats",
      title: { it: "Cani e gatti: crea il profilo", en: "Dogs and cats: create a profile" },
      description: {
        it: "Crea una scheda per ogni cane o gatto. Il profilo raccoglie i dati anagrafici e identificativi e diventa il riferimento a cui collegare salute, documenti e attività.",
        en: "Create a profile for each dog or cat. It stores personal and identification details and becomes the reference for health records, documents and activities.",
      },
      highlights: {
        it: [
          { title: "Anagrafica e identificazione", description: "Registra nome, specie, sesso, data di nascita e microchip." },
          { title: "Informazioni sanitarie", description: "Conserva contatto del veterinario, allergie, condizioni croniche e altre informazioni utili." },
          { title: "Documenti e storico", description: "Collega documenti e annotazioni al singolo animale, senza disperderli tra le registrazioni." },
        ],
        en: [
          { title: "Profile and identification", description: "Record the name, species, sex, birth date and microchip." },
          { title: "Health information", description: "Keep the veterinarian contact, allergies, chronic conditions and other useful details." },
          { title: "Documents and history", description: "Link documents and notes to the individual animal instead of scattering them across records." },
        ],
      },
      tip: {
        it: "Compila con attenzione i dati identificativi: aiutano a riconoscere il soggetto anche quando lo storico contiene molte registrazioni.",
        en: "Enter identification details carefully. They help distinguish the animal when its history contains many records.",
      },
    },
    {
      key: "companions-care",
      category: "dogs_cats",
      icon: "calendar",
      path: "/companion-care?create=1",
      title: { it: "Cani e gatti: gestisci salute e cure", en: "Dogs and cats: manage health and care" },
      description: {
        it: "La sezione Cura e salute raccoglie gli eventi sanitari e le attività ricorrenti. Puoi consultare lo storico, tenere traccia delle terapie e ricordare quando è previsto il prossimo controllo.",
        en: "The Health & care section brings health events and recurring activities together. Review history, track therapies and keep the next check-up in view.",
      },
      highlights: {
        it: [
          { title: "Eventi sanitari", description: "Registra vaccinazioni, visite veterinarie, farmaci, prevenzione antiparassitaria e interventi." },
          { title: "Terapie e andamento", description: "Organizza le terapie, registra i pesi e annota attività e osservazioni nel diario." },
          { title: "Scadenze e documenti", description: "Aggiungi date di controllo e documenti sanitari per ritrovare rapidamente le informazioni." },
        ],
        en: [
          { title: "Health events", description: "Record vaccinations, veterinary visits, medication, parasite prevention and procedures." },
          { title: "Treatments and trends", description: "Organise therapies, record weights and add activities and observations to the diary." },
          { title: "Due dates and documents", description: "Add follow-up dates and medical documents so information is easy to find." },
        ],
      },
      tip: {
        it: "Quando un evento richiede un controllo successivo, registra la relativa scadenza: sarà più facile mantenere ordinato il calendario delle cure.",
        en: "When an event needs follow-up, record its due date. This makes the care calendar easier to manage.",
      },
    },
    {
      key: "companions-breeding",
      category: "dogs_cats",
      icon: "egg",
      path: "/companion-reproduction",
      title: { it: "Cani e gatti: segui la riproduzione", en: "Dogs and cats: manage reproduction" },
      description: {
        it: "Se gestisci anche la riproduzione, puoi seguire il percorso dall'accoppiamento alla cucciolata, mantenendo collegate le informazioni dei genitori e dei piccoli.",
        en: "If you also manage breeding, you can follow the process from mating to litter while keeping parent and offspring information connected.",
      },
      highlights: {
        it: [
          { title: "Accoppiamenti e gravidanza", description: "Registra gli accoppiamenti e gli eventi del percorso riproduttivo." },
          { title: "Parti e cucciolate", description: "Organizza le informazioni relative al parto e alle cucciolate." },
          { title: "Schede dei piccoli", description: "Segui i singoli cuccioli con dati, pesi, tappe di crescita ed eventi." },
        ],
        en: [
          { title: "Matings and pregnancy", description: "Record matings and events throughout the reproductive process." },
          { title: "Births and litters", description: "Organise information about deliveries and litters." },
          { title: "Offspring profiles", description: "Track individual puppies and kittens with details, weights, development milestones and events." },
        ],
      },
      tip: {
        it: "Mantieni aggiornati i collegamenti con i genitori: saranno utili per consultare la storia della cucciolata e dei singoli piccoli.",
        en: "Keep parent links up to date. They help you review the history of the litter and each individual offspring.",
      },
    },
  ],
};

const finalStep: TourStep = {
  key: "daily-routine",
  icon: "calendar",
  path: "/today",
  title: { it: "Trasforma i registri in una routine", en: "Turn your records into a routine" },
  description: {
    it: "Una volta inseriti i primi dati, torna spesso alla pagina Oggi. È il punto da cui controllare cosa richiede attenzione e decidere quale attività affrontare per prima.",
    en: "Once your first records are in place, return to Today regularly. It is the place to see what needs attention and decide what to work on next.",
  },
  highlights: {
    it: [
      { title: "Attività e promemoria", description: "Controlla ciò che è in programma, le scadenze in arrivo e le attività da completare." },
      { title: "Calendario", description: "Sposta la pianificazione dalla memoria a una vista ordinata degli impegni." },
      { title: "Checklist iniziale", description: "La dashboard suggerisce i prossimi inserimenti in base alle categorie abilitate e ai dati già registrati." },
    ],
    en: [
      { title: "Tasks and reminders", description: "Review what is planned, upcoming due dates and tasks that still need attention." },
      { title: "Calendar", description: "Move planning out of your head and into an organised view of upcoming work." },
      { title: "Getting-started checklist", description: "The dashboard suggests next records based on enabled categories and information already entered." },
    ],
  },
  tip: {
    it: "Puoi riaprire il tour dal pulsante Tour nella barra superiore. Le schede degli animali e i registri restano disponibili anche se salti la guida.",
    en: "You can reopen the tour from the Tour button in the top bar. Animal profiles and registers remain available even if you skip the guide.",
  },
};

const setupStep: TourStep = {
  key: "setup",
  icon: "leaf",
  path: "/settings/categories",
  title: { it: "Scegli le categorie da gestire", en: "Choose the categories you manage" },
  description: {
    it: "Abilita le categorie che descrivono il tuo spazio di lavoro. La navigazione e i suggerimenti iniziali si adatteranno alla tua scelta.",
    en: "Enable the categories that describe your workspace. Navigation and getting-started suggestions will adapt to your selection.",
  },
  highlights: {
    it: [
      { title: "Puoi selezionare più categorie", description: "Ad esempio, puoi gestire contemporaneamente rettili, pesci, uccelli, cani e gatti." },
      { title: "Il menu segue la selezione", description: "Le sezioni specializzate vengono mostrate in base alle categorie abilitate." },
      { title: "La scelta è modificabile", description: "Puoi aggiornare le categorie in seguito dalle impostazioni dell'account." },
    ],
    en: [
      { title: "Select multiple categories", description: "For example, manage reptiles, fish, birds, dogs and cats in the same workspace." },
      { title: "Navigation follows your selection", description: "Specialised sections appear according to the categories you enable." },
      { title: "Change your selection later", description: "You can update categories later from your account settings." },
    ],
  },
  tip: {
    it: "Se non sei sicuro, abilita solo le categorie che utilizzi davvero: potrai modificare la selezione in qualsiasi momento.",
    en: "When in doubt, enable only the categories you actually manage. You can change your selection at any time.",
  },
};

export function buildTourSteps(categories: string[]): TourStep[] {
  const selected = categories.filter((category): category is AnimalCategory => category in categorySteps);
  return selected.length
    ? [workspaceStep, ...selected.flatMap((category) => categorySteps[category]), finalStep]
    : [setupStep, finalStep];
}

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
  const steps = buildTourSteps(categories);
  const [step, setStep] = useState(() => Math.max(0, Math.min(initialStep, steps.length - 1)));
  const current = steps[step] ?? finalStep;
  const category = current.category ? categoryLabels[current.category] : null;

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
        {category && <div className="onboarding-step-count onboarding-category-label">{english ? "CATEGORY · " : "CATEGORIA · "}{category[locale]}</div>}
        <h2 id="onboarding-title">{current.title[locale]}</h2>
        <p className="onboarding-description">{current.description[locale]}</p>
        <div className="onboarding-highlights">
          <strong className="onboarding-highlights-heading">{english ? "WHAT YOU CAN DO" : "COSA PUOI FARE"}</strong>
          <ul>
            {current.highlights[locale].map((highlight) => (
              <li key={highlight.title}>
                <span className="onboarding-highlight-icon"><Icon name="checkCircle" size={17} /></span>
                <span><strong>{highlight.title}</strong><small>{highlight.description}</small></span>
              </li>
            ))}
          </ul>
        </div>
        <button type="button" className="onboarding-open-section" onClick={() => { onInterrupt(step); onNavigate(current.path); }}>{english ? "Open this section" : "Apri questa sezione"} <Icon name="arrow" size={14} /></button>
        <div className="onboarding-tip"><Icon name="info" /><span><strong>{english ? "Useful to know" : "Da sapere"}</strong>{english ? current.tip.en : current.tip.it}</span></div>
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
