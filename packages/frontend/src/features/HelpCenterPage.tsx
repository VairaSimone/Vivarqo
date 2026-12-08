import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/api";
import type { Locale } from "../lib/domain";
import { PageHeader } from "../components/ui";
import "./HelpCenterPage.css";

type HelpLink = {
  id: string;
  title: string;
  description: string;
  path: string;
  keywords: string[];
};

type HelpGuideGroup = {
  id: string;
  title: string;
  items: HelpLink[];
};

type HelpFaq = { id: string; question: string; answer: string; keywords: string[] };
type HelpRecord = { id: string; name: string; purpose: string; example: string; keywords: string[] };

const quickStart: Record<Locale, HelpLink[]> = {
  it: [
    {
      id: "first-animal",
      title: "Aggiungi il primo animale",
      description: "Crea la scheda iniziale. Puoi completare le informazioni mancanti in un secondo momento.",
      path: "/animals",
      keywords: ["animale", "scheda", "anagrafica", "specie", "profilo"]
    },
    {
      id: "first-feeding",
      title: "Registra un'alimentazione",
      description: "Seleziona uno o più animali e salva data, alimento ed esito della sessione.",
      path: "/feeding",
      keywords: ["pasto", "alimentazione", "mangiato", "rifiutato", "non offerto", "sconosciuto"]
    },
    {
      id: "first-task",
      title: "Pianifica un'attività",
      description: "Crea una scadenza per controlli, pulizie, visite o altre attività da ricordare.",
      path: "/tasks",
      keywords: ["attività", "promemoria", "scadenza", "calendario", "controlli"]
    }
  ],
  en: [
    {
      id: "first-animal",
      title: "Add your first animal",
      description: "Create the initial profile. You can complete missing information later.",
      path: "/animals",
      keywords: ["animal", "profile", "record", "species"]
    },
    {
      id: "first-feeding",
      title: "Record a feeding",
      description: "Select one or more animals and save the date, food and session outcome.",
      path: "/feeding",
      keywords: ["feeding", "meal", "ate", "refused", "not offered", "unknown"]
    },
    {
      id: "first-task",
      title: "Plan a task",
      description: "Create a due date for checks, cleaning, appointments or other work to remember.",
      path: "/tasks",
      keywords: ["task", "reminder", "due date", "calendar", "checks"]
    }
  ]
};

const guideGroups: Record<Locale, HelpGuideGroup[]> = {
  it: [
    {
      id: "animals",
      title: "Animali",
      items: [
        {
          id: "animal-profiles",
          title: "Schede e storico degli animali",
          description: "Consulta anagrafica, stato, pesi, mute, note e cronologia dalla gestione degli animali.",
          path: "/animals",
          keywords: ["scheda", "anagrafica", "stato", "peso", "muta", "note", "storico"]
        },
        {
          id: "genetics",
          title: "Catalogo genetico",
          description: "Consulta il catalogo dei geni e le informazioni genetiche disponibili.",
          path: "/genetics",
          keywords: ["genetica", "geni", "morph", "genotipo"]
        }
      ]
    },
    {
      id: "care",
      title: "Alimentazione e cura",
      items: [
        {
          id: "feeding-register",
          title: "Registro alimentazioni",
          description: "Rivedi le sessioni, gli esiti per animale e lo storico delle alimentazioni.",
          path: "/feeding",
          keywords: ["alimentazione", "pasto", "esito", "mangiato", "rifiutato", "non offerto", "sconosciuto"]
        },
        {
          id: "companion-care",
          title: "Cura e salute degli animali da compagnia",
          description: "Apri gli strumenti dedicati alla gestione della cura degli animali da compagnia.",
          path: "/companion-care",
          keywords: ["cane", "gatto", "salute", "cura", "visita", "terapia"]
        }
      ]
    },
    {
      id: "reproduction",
      title: "Riproduzione",
      items: [
        {
          id: "reptile-reproduction",
          title: "Cicli, covate e uova",
          description: "Gestisci cicli riproduttivi, eventi, covate, incubazione e piccoli.",
          path: "/reproduction",
          keywords: ["riproduzione", "ciclo", "accoppiamento", "covata", "uova", "incubazione", "piccoli"]
        },
        {
          id: "companion-reproduction",
          title: "Riproduzione degli animali da compagnia",
          description: "Apri la gestione dei percorsi riproduttivi degli animali da compagnia.",
          path: "/companion-reproduction",
          keywords: ["riproduzione", "cane", "gatto", "cuccioli", "gravidanza"]
        }
      ]
    },
    {
      id: "resources",
      title: "Scorte e documenti",
      items: [
        {
          id: "inventory",
          title: "Inventario e scorte",
          description: "Monitora articoli, quantità disponibili e soglie di riordino.",
          path: "/inventory",
          keywords: ["inventario", "scorte", "articoli", "quantità", "soglia", "alimento"]
        },
        {
          id: "documents",
          title: "Archivio documenti",
          description: "Consulta i documenti caricati e i collegamenti ad animali o cicli, quando disponibili.",
          path: "/documents",
          keywords: ["documenti", "file", "allegati", "archivio", "CITES"]
        }
      ]
    },
    {
      id: "aquariums",
      title: "Acquari e gestione acquatica",
      items: [
        {
          id: "aquarium-management",
          title: "Gestione dell'acquario e qualità dell'acqua",
          description: "Organizza vasche, misurazioni, intervalli di riferimento, popolazioni, alimentazioni, manutenzione, trattamenti e percorsi riproduttivi.",
          path: "/aquariums",
          keywords: ["acquario", "vasca", "pesci", "parametri", "temperatura", "pH", "ammoniaca", "nitriti", "nitrati", "popolazione", "cambi acqua", "trattamento", "avannotti"]
        }
      ]
    },
    {
      id: "aviaries",
      title: "Voliere e gestione degli uccelli",
      items: [
        {
          id: "aviary-management",
          title: "Voliera, assegnazioni e storico",
          description: "Gestisci capienza, assegnazioni degli uccelli, spostamenti, coppie riproduttive, manutenzioni e annotazioni storiche.",
          path: "/aviaries",
          keywords: ["voliera", "uccelli", "aviario", "capienza", "assegnazione", "spostamento", "coppia", "riproduzione", "manutenzione"]
        }
      ]
    },
    {
      id: "finance",
      title: "Finanze",
      items: [
        {
          id: "finance-register",
          title: "Entrate, uscite e budget",
          description: "Registra movimenti con data, importo e categoria; consulta riepiloghi e budget. Le finanze del workspace condiviso restano riservate al proprietario.",
          path: "/finance",
          keywords: ["finanze", "economia", "entrate", "uscite", "spese", "ricavi", "budget", "ricorrenza", "costi", "profitto"]
        }
      ]
    },
    {
      id: "workspaces",
      title: "Workspace e collaboratori",
      items: [
        {
          id: "workspace-access",
          title: "Inviti, ruoli e permessi",
          description: "Il proprietario può invitare collaboratori, assegnare un ruolo e definire permessi di lettura o scrittura per le aree supportate.",
          path: "/settings/collaborators",
          keywords: ["workspace", "collaboratore", "collaboratori", "invito", "ruolo", "permesso", "accesso", "lettura", "scrittura", "condivisione"]
        }
      ]
    },
    {
      id: "notifications",
      title: "Notifiche",
      items: [
        {
          id: "notification-settings",
          title: "Notifiche interne e notifiche push",
          description: "Gestisci categorie, dispositivi autorizzati, permessi del browser e fasce silenziose. I promemoria possono riguardare attività generiche, riproduzione, salute, alimentazione e cura. La risposta positiva del provider non garantisce la visualizzazione sul dispositivo.",
          path: "/settings/notifications",
          keywords: ["notifiche", "push", "web push", "dispositivi", "permesso browser", "fasce silenziose", "diagnostica", "consegna", "worker"]
        }
      ]
    },
    {
      id: "account",
      title: "Account",
      items: [
        {
          id: "settings",
          title: "Impostazioni e preferenze",
          description: "Gestisci le impostazioni del profilo e le preferenze dell'applicazione.",
          path: "/settings",
          keywords: ["account", "profilo", "preferenze", "lingua", "impostazioni"]
        },
        {
          id: "imports",
          title: "Importare dati",
          description: "Prepara un file, controlla l'anteprima e verifica il report prima di completare l'importazione.",
          path: "/imports",
          keywords: ["importazione", "importa", "excel", "csv", "xlsx", "dati"]
        },
        {
          id: "exports",
          title: "Esportare e ripristinare un backup",
          description: "Crea un archivio ZIP dei dati oppure avvia il ripristino da un backup Vivarqo completo.",
          path: "/exports",
          keywords: ["esportazione", "esporta", "backup", "ripristino", "zip", "trasferimento"]
        }
      ]
    }
  ],
  en: [
    {
      id: "animals",
      title: "Animals",
      items: [
        {
          id: "animal-profiles",
          title: "Animal profiles and history",
          description: "Review profile information, status, weights, sheds, notes and history from animal management.",
          path: "/animals",
          keywords: ["animal", "profile", "status", "weight", "shed", "notes", "history"]
        },
        {
          id: "genetics",
          title: "Genetics catalogue",
          description: "Browse the available gene catalogue and genetic information.",
          path: "/genetics",
          keywords: ["genetics", "genes", "morph", "genotype"]
        }
      ]
    },
    {
      id: "care",
      title: "Feeding and care",
      items: [
        {
          id: "feeding-register",
          title: "Feeding register",
          description: "Review feeding sessions, per-animal outcomes and feeding history.",
          path: "/feeding",
          keywords: ["feeding", "meal", "outcome", "ate", "refused", "not offered", "unknown"]
        },
        {
          id: "companion-care",
          title: "Companion animal care and health",
          description: "Open the care tools dedicated to companion animals.",
          path: "/companion-care",
          keywords: ["dog", "cat", "health", "care", "appointment", "treatment"]
        }
      ]
    },
    {
      id: "reproduction",
      title: "Reproduction",
      items: [
        {
          id: "reptile-reproduction",
          title: "Cycles, clutches and eggs",
          description: "Manage breeding cycles, events, clutches, incubation and offspring.",
          path: "/reproduction",
          keywords: ["reproduction", "cycle", "pairing", "clutch", "eggs", "incubation", "offspring"]
        },
        {
          id: "companion-reproduction",
          title: "Companion animal reproduction",
          description: "Open reproductive workflows for companion animals.",
          path: "/companion-reproduction",
          keywords: ["reproduction", "dog", "cat", "puppies", "pregnancy"]
        }
      ]
    },
    {
      id: "resources",
      title: "Inventory and documents",
      items: [
        {
          id: "inventory",
          title: "Inventory and supplies",
          description: "Track items, available quantities and restock thresholds.",
          path: "/inventory",
          keywords: ["inventory", "supplies", "items", "quantity", "threshold", "food"]
        },
        {
          id: "documents",
          title: "Document archive",
          description: "Review uploaded documents and links to animals or cycles where available.",
          path: "/documents",
          keywords: ["documents", "files", "attachments", "archive", "CITES"]
        }
      ]
    },
    {
      id: "aquariums",
      title: "Aquariums and aquatic care",
      items: [
        {
          id: "aquarium-management",
          title: "Aquarium management and water quality",
          description: "Organise tanks, measurements, reference ranges, populations, feeding, maintenance, treatments and breeding workflows.",
          path: "/aquariums",
          keywords: ["aquarium", "tank", "fish", "parameters", "temperature", "pH", "ammonia", "nitrite", "nitrate", "population", "water change", "treatment", "fry"]
        }
      ]
    },
    {
      id: "aviaries",
      title: "Aviaries and bird management",
      items: [
        {
          id: "aviary-management",
          title: "Aviary, assignments and history",
          description: "Manage capacity, bird assignments, movements, breeding pairs, maintenance and historical notes.",
          path: "/aviaries",
          keywords: ["aviary", "birds", "capacity", "assignment", "movement", "pair", "breeding", "maintenance"]
        }
      ]
    },
    {
      id: "finance",
      title: "Finance",
      items: [
        {
          id: "finance-register",
          title: "Income, expenses and budgets",
          description: "Record dated transactions with amounts and categories, then review summaries and budgets. Shared-workspace finances remain restricted to the owner.",
          path: "/finance",
          keywords: ["finance", "income", "expenses", "spending", "revenue", "budget", "recurrence", "costs", "profit"]
        }
      ]
    },
    {
      id: "workspaces",
      title: "Workspaces and collaborators",
      items: [
        {
          id: "workspace-access",
          title: "Invitations, roles and permissions",
          description: "The workspace owner can invite collaborators, assign a role and configure read or write access for supported areas.",
          path: "/settings/collaborators",
          keywords: ["workspace", "collaborator", "invite", "role", "permission", "access", "read", "write", "sharing"]
        }
      ]
    },
    {
      id: "notifications",
      title: "Notifications",
      items: [
        {
          id: "notification-settings",
          title: "In-app and push notifications",
          description: "Manage categories, authorised devices, browser permissions and quiet hours. Reminders can cover general tasks, breeding, health, feeding and care. A successful provider response does not guarantee display on the device.",
          path: "/settings/notifications",
          keywords: ["notifications", "push", "web push", "devices", "browser permission", "quiet hours", "diagnostics", "delivery", "worker"]
        }
      ]
    },
    {
      id: "account",
      title: "Account",
      items: [
        {
          id: "settings",
          title: "Settings and preferences",
          description: "Manage your profile settings and application preferences.",
          path: "/settings",
          keywords: ["account", "profile", "preferences", "language", "settings"]
        },
        {
          id: "imports",
          title: "Import data",
          description: "Prepare a file, review the preview and check the report before completing an import.",
          path: "/imports",
          keywords: ["import", "excel", "csv", "xlsx", "data"]
        },
        {
          id: "exports",
          title: "Export and restore a backup",
          description: "Create a ZIP archive of your data or start a restore from a complete Vivarqo backup.",
          path: "/exports",
          keywords: ["export", "backup", "restore", "zip", "transfer"]
        }
      ]
    }
  ]
};

const faqs: Record<Locale, HelpFaq[]> = {
  it: [
    {
      id: "start",
      question: "Da dove mi conviene iniziare?",
      answer: "Aggiungi prima gli animali. Poi registra un'alimentazione e crea un'attività o un promemoria: così inizi a costruire uno storico utile senza dover compilare tutto subito.",
      keywords: ["iniziare", "primo accesso", "animali", "alimentazione", "attività"]
    },
    {
      id: "required-fields",
      question: "Devo compilare tutti i campi di una scheda?",
      answer: "No. Inserisci i dati che conosci e completa la scheda quando necessario. Evita di inventare valori: è meglio un campo vuoto che un dato non attendibile.",
      keywords: ["campi", "scheda", "obbligatori", "dati"]
    },
    {
      id: "task-register",
      question: "Qual è la differenza tra un'attività e un registro?",
      answer: "Un'attività serve a ricordare qualcosa da fare, spesso con una scadenza. Un registro documenta qualcosa che è già successo, come un pasto, una pesata, una muta o un movimento economico.",
      keywords: ["attività", "registro", "promemoria", "storico"]
    },
    {
      id: "documents",
      question: "Posso collegare un documento a un animale?",
      answer: "Quando carichi un documento puoi associarlo all'animale o al ciclo pertinente, se il flusso lo prevede. In questo modo lo ritrovi anche dalla relativa scheda.",
      keywords: ["documento", "allegato", "animale", "ciclo"]
    },
    {
      id: "archive",
      question: "Cosa succede se archivio un animale?",
      answer: "L'archiviazione serve a toglierlo dalla gestione ordinaria senza confonderlo con gli animali attivi. Consulta la scheda e lo storico prima di eliminarlo: archiviare ed eliminare non sono la stessa cosa.",
      keywords: ["archiviare", "archivio", "eliminare", "animale"]
    },
    {
      id: "offline",
      question: "I dati sono disponibili offline?",
      answer: "La PWA può essere installata, ma la gestione dei dati richiede la connessione. Non considerare la cache del browser un backup e non fare affidamento sulla modifica offline o sulla sincronizzazione automatica.",
      keywords: ["offline", "pwa", "connessione", "sincronizzazione", "backup"]
    },
    {
      id: "excel",
      question: "Come posso spostare i dati da un foglio Excel?",
      answer: "Per registri singoli usa Importazione CSV / XLSX e verifica la mappatura prima di confermare. Per trasferire tutto un workspace Vivarqo, incluso lo storico di inventario, i moduli di acquari, voliere e animali da compagnia, i documenti e le fotografie, usa Importa backup completo nella stessa sezione. Conserva sempre una copia originale dei file.",
      keywords: ["excel", "csv", "importazione", "file", "foglio"]
    },
    {
      id: "restore",
      question: "Come funziona il ripristino di un backup?",
      answer: "Un backup dello stesso account viene unito tramite ID: i record presenti vengono aggiornati con i valori del backup e quelli mancanti vengono aggiunti. I record creati successivamente e non presenti nell'archivio restano intatti. Per gli ID corrispondenti prevalgono i valori del backup: crea una copia attuale prima di procedere. Un backup di un altro account richiede una destinazione vuota.",
      keywords: ["backup", "ripristino", "restore", "zip", "merge", "moduli", "importazione completa"]
    },
    {
      id: "push-categories",
      question: "Quali eventi generano notifiche push?",
      answer: "Oltre agli avvisi di inventario, Vivarqo può inviare promemoria quando scadono attività generiche, di riproduzione o incubazione, sanitarie, di alimentazione e di cura. Le categorie si attivano separatamente in Impostazioni > Notifiche. Non viene inviata una push per ogni modifica a una scheda o a un registro: gli avvisi di queste categorie dipendono dalle attività con una scadenza.",
      keywords: ["notifiche", "push", "promemoria", "riproduzione", "incubazione", "salute", "alimentazione", "cura"]
    },
    {
      id: "push-enable",
      question: "Come attivo le notifiche push e quali browser posso usare?",
      answer: "Apri Impostazioni > Notifiche, attiva Push e concedi il permesso quando il browser lo richiede. Web Push richiede HTTPS, un browser con supporto a Push API, Notifications API e Service Worker (ad esempio Chrome, Edge e Firefox sui sistemi supportati; Safari su macOS 13 o successivo). Su iPhone e iPad serve iOS/iPadOS 16.4 o successivo: aggiungi prima Vivarqo alla schermata Home e aprilo dalla sua icona, poi attiva le notifiche dall'app. La disponibilità può variare in base alla versione del browser e del sistema operativo.",
      keywords: ["attivare", "abilitare", "browser", "chrome", "edge", "firefox", "safari", "iphone", "ipad", "ios", "schermata home", "permesso"]
    },
    {
      id: "push-troubleshooting",
      question: "Perché non vedo una notifica push?",
      answer: "Controlla che Push sia attivo in Vivarqo, che la categoria sia abilitata e che il browser e il sistema operativo consentano le notifiche. Verifica anche le fasce silenziose e le impostazioni di risparmio energetico del dispositivo. In Impostazioni > Notifiche puoi inviare una prova e consultare i dettagli dei tentativi. Lo stato Accettato dal servizio push indica che il provider ha accettato la richiesta, non che il dispositivo l'abbia ricevuta o mostrata. Il Centro notifiche interno resta disponibile separatamente.",
      keywords: ["notifica mancante", "non arriva", "push", "permesso", "fascia silenziosa", "diagnostica", "consegna"]
    }
  ],
  en: [
    {
      id: "start",
      question: "Where should I start?",
      answer: "Add your animals first. Then record a feeding and create a task or reminder. This builds a useful history without requiring you to fill in everything at once.",
      keywords: ["start", "first login", "animals", "feeding", "task"]
    },
    {
      id: "required-fields",
      question: "Do I need to fill in every profile field?",
      answer: "No. Enter the information you know and complete the profile later. Do not make up values: an empty field is better than unreliable data.",
      keywords: ["fields", "profile", "required", "data"]
    },
    {
      id: "task-register",
      question: "What is the difference between a task and a register?",
      answer: "A task reminds you to do something, often by a due date. A register records something that already happened, such as a feeding, weighing, shed or financial transaction.",
      keywords: ["task", "register", "reminder", "history"]
    },
    {
      id: "documents",
      question: "Can I link a document to an animal?",
      answer: "When uploading a document, you can associate it with the relevant animal or cycle where that workflow is available. It can then be found from the related profile.",
      keywords: ["document", "attachment", "animal", "cycle"]
    },
    {
      id: "archive",
      question: "What happens when I archive an animal?",
      answer: "Archiving removes it from everyday management without treating it as an active animal. Review its profile and history before deleting it: archiving and deleting are different actions.",
      keywords: ["archive", "delete", "animal"]
    },
    {
      id: "offline",
      question: "Can I use my data offline?",
      answer: "The PWA can be installed, but managing data requires a connection. Browser cache is not a backup; do not rely on offline editing or automatic synchronisation.",
      keywords: ["offline", "pwa", "connection", "sync", "backup"]
    },
    {
      id: "excel",
      question: "How can I move data from an Excel spreadsheet?",
      answer: "Use CSV / XLSX Import for individual registers and review the field mapping before confirming. To transfer an entire Vivarqo workspace, including inventory history, aquarium, aviary and companion records, documents and photos, use Import complete backup in the same section. Keep an original copy of your files.",
      keywords: ["excel", "csv", "import", "file", "spreadsheet"]
    },
    {
      id: "restore",
      question: "How does backup restoration work?",
      answer: "A backup from the same account is merged by ID: matching records are updated with values from the backup and missing records are added. Records created later and not present in the archive remain untouched. Backup values take precedence for matching IDs, so create a current backup first. A backup from another account requires an empty destination.",
      keywords: ["backup", "restore", "zip", "merge", "modules", "full import"]
    },
    {
      id: "push-categories",
      question: "Which events generate push notifications?",
      answer: "Alongside inventory alerts, Vivarqo can send reminders when general, breeding or incubation, health, feeding and care tasks become due. Enable each category separately under Settings > Notifications. A push is not sent for every profile or register edit: these categories are driven by tasks with a due date.",
      keywords: ["notifications", "push", "reminders", "breeding", "incubation", "health", "feeding", "care"]
    },
    {
      id: "push-enable",
      question: "How do I enable push notifications and which browsers are supported?",
      answer: "Open Settings > Notifications, enable Push and grant permission when your browser asks. Web Push requires HTTPS and a browser that supports the Push API, Notifications API and Service Workers (for example Chrome, Edge and Firefox on supported systems; Safari on macOS 13 or later). On iPhone and iPad, iOS/iPadOS 16.4 or later is required: first add Vivarqo to the Home Screen, open it from its icon, then enable notifications in the app. Availability can vary with browser and operating-system versions.",
      keywords: ["enable", "browser", "chrome", "edge", "firefox", "safari", "iphone", "ipad", "ios", "home screen", "permission"]
    },
    {
      id: "push-troubleshooting",
      question: "Why am I not seeing a push notification?",
      answer: "Check that Push is enabled in Vivarqo, the relevant category is enabled, and your browser and operating system allow notifications. Also review quiet hours and device battery or background restrictions. In Settings > Notifications you can send a test and inspect delivery attempts. The status Accepted by push service means the provider accepted the request; it does not prove that the device received or displayed it. The in-app notification centre remains available separately.",
      keywords: ["missing notification", "not received", "push", "permission", "quiet hours", "diagnostics", "delivery"]
    }
  ]
};

const records: Record<Locale, HelpRecord[]> = {
  it: [
    {
      id: "animal-profile",
      name: "Anagrafica animale",
      purpose: "Descrive chi è l'animale e raccoglie i suoi dati relativamente stabili.",
      example: "Nome, specie, sesso, identificativo, provenienza e stato.",
      keywords: ["animale", "scheda", "anagrafica", "profilo"]
    },
    {
      id: "feeding-register",
      name: "Registro alimentazioni",
      purpose: "Documenta i tentativi di alimentazione e il relativo esito.",
      example: "Data e ora, alimento, dimensione o peso ed esito: Mangiato, Rifiutato, Non offerto o Sconosciuto.",
      keywords: ["alimentazione", "pasto", "mangiato", "rifiutato", "non offerto", "sconosciuto", "esito"]
    },
    {
      id: "weight-register",
      name: "Registro pesi",
      purpose: "Permette di osservare l'andamento del peso nel tempo.",
      example: "Valore misurato e data della pesata. Mantieni la stessa unità quando confronti i valori.",
      keywords: ["peso", "pesata", "grammi", "kg", "misurazione"]
    },
    {
      id: "shed-register",
      name: "Registro mute",
      purpose: "Tiene traccia degli eventi di muta e delle relative osservazioni.",
      example: "Data ed eventuali note sull'esito o su anomalie osservate.",
      keywords: ["muta", "shed", "esuvia", "note"]
    },
    {
      id: "tasks",
      name: "Attività e promemoria",
      purpose: "Organizzano il lavoro futuro: non sostituiscono la registrazione di un evento già avvenuto.",
      example: "Titolo, scadenza, stato e animale collegato quando pertinente.",
      keywords: ["attività", "promemoria", "scadenza", "calendario"]
    },
    {
      id: "reproduction",
      name: "Ciclo riproduttivo",
      purpose: "Collega gli animali riproduttori e organizza le fasi del percorso riproduttivo.",
      example: "Animali coinvolti, eventi del ciclo, covate, uova, incubazione e piccoli.",
      keywords: ["riproduzione", "ciclo", "covata", "uova", "incubazione"]
    },
    {
      id: "inventory",
      name: "Inventario",
      purpose: "Tiene sotto controllo gli articoli e le quantità disponibili.",
      example: "Articolo, categoria, quantità disponibile e soglia di riordino, quando impostata.",
      keywords: ["inventario", "scorte", "articolo", "quantità"]
    },
    {
      id: "documents",
      name: "Archivio documenti",
      purpose: "Raccoglie i file caricati e i relativi collegamenti, quando previsti.",
      example: "File, categoria e collegamento all'animale o al ciclo pertinente.",
      keywords: ["documenti", "file", "allegati", "categoria"]
    },
    {
      id: "finance",
      name: "Registro economico",
      purpose: "Raccoglie movimenti economici per consultazioni e analisi.",
      example: "Entrate e uscite con data, importo e categoria.",
      keywords: ["finanze", "economia", "entrate", "uscite", "importo", "categoria"]
    }
  ],
  en: [
    {
      id: "animal-profile",
      name: "Animal profile",
      purpose: "Describes the animal and stores its relatively stable information.",
      example: "Name, species, sex, identifier, origin and status.",
      keywords: ["animal", "profile", "record"]
    },
    {
      id: "feeding-register",
      name: "Feeding register",
      purpose: "Documents feeding attempts and their outcomes.",
      example: "Date and time, food, size or weight, and outcome: Ate, Refused, Not offered or Unknown.",
      keywords: ["feeding", "meal", "ate", "refused", "not offered", "unknown", "outcome"]
    },
    {
      id: "weight-register",
      name: "Weight register",
      purpose: "Helps you observe weight changes over time.",
      example: "Measured value and weighing date. Use the same unit when comparing values.",
      keywords: ["weight", "weighing", "grams", "kg", "measurement"]
    },
    {
      id: "shed-register",
      name: "Shedding register",
      purpose: "Tracks shedding events and related observations.",
      example: "Date and optional notes about the result or anything unusual.",
      keywords: ["shed", "shedding", "notes"]
    },
    {
      id: "tasks",
      name: "Tasks and reminders",
      purpose: "Organise future work; they do not replace recording an event that already happened.",
      example: "Title, due date, status and linked animal where relevant.",
      keywords: ["task", "reminder", "due date", "calendar"]
    },
    {
      id: "reproduction",
      name: "Reproduction cycle",
      purpose: "Connects breeding animals and organises the stages of a reproductive process.",
      example: "Animals involved, cycle events, clutches, eggs, incubation and offspring.",
      keywords: ["reproduction", "cycle", "clutch", "eggs", "incubation"]
    },
    {
      id: "inventory",
      name: "Inventory",
      purpose: "Keeps track of items and available quantities.",
      example: "Item, category, available quantity and restock threshold where configured.",
      keywords: ["inventory", "supplies", "item", "quantity"]
    },
    {
      id: "documents",
      name: "Document archive",
      purpose: "Collects uploaded files and their links where available.",
      example: "File, category and link to the relevant animal or cycle.",
      keywords: ["documents", "files", "attachments", "category"]
    },
    {
      id: "finance",
      name: "Financial register",
      purpose: "Collects financial movements for review and analysis.",
      example: "Income and expenses with date, amount and category.",
      keywords: ["finance", "income", "expenses", "amount", "category"]
    }
  ]
};

const copy: Record<Locale, {
  eyebrow: string;
  title: string;
  description: string;
  searchTitle: string;
  searchPlaceholder: string;
  searchHint: string;
  clear: string;
  results: (count: number) => string;
  noResults: string;
  startTitle: string;
  startHint: string;
  guidesTitle: string;
  guidesHint: string;
  publicGuidesHint: string;
  open: string;
  publicOpen: string;
  publicCtaTitle: string;
  publicCtaHint: string;
  publicRegister: string;
  publicLogin: string;
  faqTitle: string;
  faqHint: string;
  recordsTitle: string;
  recordsHint: string;
  purpose: string;
  example: string;
  contactTitle: string;
  contactHint: string;
  contactUnavailable: string;
  contactSafety: string;
  feedbackName: string;
  feedbackNamePlaceholder: string;
  feedbackEmail: string;
  feedbackEmailPlaceholder: string;
  feedbackTitle: string;
  feedbackHint: string;
  feedbackType: string;
  feedbackSuggestion: string;
  feedbackBug: string;
  feedbackOther: string;
  feedbackMessage: string;
  feedbackPlaceholder: string;
  feedbackSend: string;
  feedbackSending: string;
  feedbackSent: string;
  feedbackUnavailable: string;
  feedbackFailure: string;
}> = {
  it: {
    eyebrow: "CENTRO ASSISTENZA",
    title: "Come possiamo aiutarti?",
    description: "Trova le istruzioni per usare Vivarqo, consulta le risposte più comuni e chiarisci il significato dei registri.",
    searchTitle: "Cerca nella guida",
    searchPlaceholder: "Cerca una funzione, un registro o una domanda…",
    searchHint: "La ricerca include guide, domande frequenti e glossario.",
    clear: "Svuota",
    results: (count) => count + (count === 1 ? " risultato" : " risultati"),
    noResults: "Nessun risultato. Prova con un termine diverso, ad esempio “alimentazione”, “muta” o “backup”.",
    startTitle: "Inizia da qui",
    startHint: "Tre passaggi pratici per iniziare a usare Vivarqo.",
    guidesTitle: "Guide per argomento",
    guidesHint: "Ogni voce apre direttamente la funzione corrispondente nell'app.",
    publicGuidesHint: "Panoramica dei moduli e delle aree disponibili in Vivarqo. Le funzioni operative richiedono un account.",
    open: "Apri",
    publicOpen: "Crea account",
    publicCtaTitle: "Vuoi usare queste funzionalità?",
    publicCtaHint: "Crea un account gratuito, configura le categorie che ti interessano e inizia a gestire i tuoi dati. Per Premium potrai confermare mensile o annuale dopo la verifica email e la configurazione iniziale.",
    publicRegister: "Crea account gratuito",
    publicLogin: "Hai già un account? Accedi",
    faqTitle: "Domande frequenti",
    faqHint: "Risposte rapide sui flussi e sulle funzioni più comuni.",
    recordsTitle: "Glossario e registri",
    recordsHint: "A cosa serve ogni registro e quali informazioni è utile annotare.",
    purpose: "A cosa serve",
    example: "Esempio di dati",
    contactTitle: "Contatta l’assistenza",
    contactHint: "Non serve creare un account. Descrivi il problema o la tua richiesta: il team Vivarqo potrà risponderti all’indirizzo email che indichi.",
    contactUnavailable: "Il modulo di assistenza non è disponibile in questo momento. Riprova più tardi.",
    contactSafety: "Non inviare password, codici di verifica o altri dati di accesso.",
    feedbackName: "Nome",
    feedbackNamePlaceholder: "Come possiamo chiamarti?",
    feedbackEmail: "La tua email",
    feedbackEmailPlaceholder: "nome@esempio.it",
    feedbackTitle: "Invia un suggerimento o una segnalazione",
    feedbackHint: "Aiutaci a migliorare Vivarqo: descrivi una funzione che manca o un problema che hai incontrato.",
    feedbackType: "Tipo di feedback",
    feedbackSuggestion: "Suggerimento",
    feedbackBug: "Segnalazione di un problema",
    feedbackOther: "Altro",
    feedbackMessage: "Messaggio",
    feedbackPlaceholder: "Descrivi il contesto e, per un problema, i passaggi per riprodurlo. Non inserire password o codici.",
    feedbackSend: "Invia feedback",
    feedbackSending: "Invio in corso…",
    feedbackSent: "Grazie, il tuo feedback è stato inviato al team.",
    feedbackUnavailable: "Il servizio di assistenza non è momentaneamente disponibile. Riprova più tardi.",
    feedbackFailure: "Non è stato possibile inviare il feedback. Riprova più tardi."
  },
  en: {
    eyebrow: "HELP CENTER",
    title: "How can we help?",
    description: "Find practical guidance for Vivarqo, read answers to common questions and understand your registers.",
    searchTitle: "Search the guide",
    searchPlaceholder: "Search for a feature, register or question…",
    searchHint: "Search covers guides, frequently asked questions and the glossary.",
    clear: "Clear",
    results: (count) => count + (count === 1 ? " result" : " results"),
    noResults: "No results found. Try a different term, such as “feeding”, “shedding” or “backup”.",
    startTitle: "Start here",
    startHint: "Three practical steps to get started with Vivarqo.",
    guidesTitle: "Guides by topic",
    guidesHint: "Each item opens the corresponding feature in the app.",
    publicGuidesHint: "An overview of Vivarqo's modules and areas. Operational features require an account.",
    open: "Open",
    publicOpen: "Create account",
    publicCtaTitle: "Ready to use these features?",
    publicCtaHint: "Create a free account, configure the categories you need and start managing your records. You can confirm Premium monthly or annual after email verification and initial setup.",
    publicRegister: "Create free account",
    publicLogin: "Already have an account? Sign in",
    faqTitle: "Frequently asked questions",
    faqHint: "Quick answers about common workflows and features.",
    recordsTitle: "Glossary and registers",
    recordsHint: "What each register is for and which information is useful to record.",
    purpose: "Purpose",
    example: "Example information",
    contactTitle: "Contact support",
    contactHint: "You do not need an account. Describe your question or issue and the Vivarqo team can reply to the email address you provide.",
    contactUnavailable: "The support form is not available right now. Please try again later.",
    contactSafety: "Do not send passwords, verification codes or other sign-in credentials.",
    feedbackName: "Name",
    feedbackNamePlaceholder: "What should we call you?",
    feedbackEmail: "Your email",
    feedbackEmailPlaceholder: "name@example.com",
    feedbackTitle: "Send a suggestion or report a problem",
    feedbackHint: "Help us improve Vivarqo: tell us which feature is missing or describe an issue you encountered.",
    feedbackType: "Feedback type",
    feedbackSuggestion: "Suggestion",
    feedbackBug: "Report a problem",
    feedbackOther: "Other",
    feedbackMessage: "Message",
    feedbackPlaceholder: "Describe the context and, for an issue, the steps to reproduce it. Do not include passwords or codes.",
    feedbackSend: "Send feedback",
    feedbackSending: "Sending…",
    feedbackSent: "Thanks, your feedback has been sent to the team.",
    feedbackUnavailable: "The support service is temporarily unavailable. Please try again later.",
    feedbackFailure: "Your feedback could not be sent. Please try again later."
  }
};

function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
}

function matchesSearch(query: string, values: string[]): boolean {
  if (!query) return true;
  const haystack = normalizeSearch(values.join(" "));
  return query.split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

function requiresPersonalWorkspace(path: string): boolean {
  return ["/exports", "/finance", "/settings/collaborators"].includes(path);
}

export function HelpCenterPage({ locale, navigate, publicMode = false }: { locale: Locale; navigate: (path: string) => void; publicMode?: boolean }) {
  const [search, setSearch] = useState("");
  const [personalWorkspace, setPersonalWorkspace] = useState(false);
  const [feedbackEnabled, setFeedbackEnabled] = useState(false);
  const [feedbackType, setFeedbackType] = useState<"suggestion" | "bug" | "other">("suggestion");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [feedbackName, setFeedbackName] = useState("");
  const [feedbackEmail, setFeedbackEmail] = useState("");
  const [feedbackSending, setFeedbackSending] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  useEffect(() => {
    let active = true;
    if (publicMode) {
      setPersonalWorkspace(true);
    } else {
      api.get<{ isPersonalWorkspace: boolean }>("/collaborators/context")
        .then((context) => { if (active) setPersonalWorkspace(context.isPersonalWorkspace); })
        .catch(() => { if (active) setPersonalWorkspace(false); });
    }
    api.get<{ enabled: boolean }>("/feedback/status")
      .then((status) => { if (active) setFeedbackEnabled(status.enabled === true); })
      .catch(() => { if (active) setFeedbackEnabled(false); });
    return () => { active = false; };
  }, [publicMode]);
  useEffect(() => {
    if (!publicMode || window.location.hash !== "#contatti") return;
    document.getElementById("contatti")?.scrollIntoView({ block: "start" });
  }, [publicMode]);
  const query = normalizeSearch(search.trim());
  const text = copy[locale];

  const visibleQuickStart = quickStart[locale].filter((item) =>
    (publicMode || personalWorkspace || !requiresPersonalWorkspace(item.path)) &&
    matchesSearch(query, [item.title, item.description, item.path, ...item.keywords])
  );
  const visibleGroups = guideGroups[locale]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        (publicMode || personalWorkspace || !requiresPersonalWorkspace(item.path)) &&
        matchesSearch(query, [group.title, item.title, item.description, item.path, ...item.keywords])
      )
    }))
    .filter((group) => group.items.length > 0);
  const visibleFaqs = faqs[locale].filter((item) =>
    matchesSearch(query, [item.question, item.answer, ...item.keywords])
  );
  const visibleRecords = records[locale].filter((record) =>
    matchesSearch(query, [record.name, record.purpose, record.example, ...record.keywords])
  );
  const resultCount = visibleQuickStart.length
    + visibleGroups.reduce((total, group) => total + group.items.length, 0)
    + visibleFaqs.length
    + visibleRecords.length;

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!feedbackEnabled || feedbackSending) return;
    setFeedbackSending(true);
    setFeedbackNotice("");
    setFeedbackError("");
    try {
      const payload = {
        type: feedbackType,
        message: feedbackMessage.trim(),
        page: window.location.pathname,
      };
      if (publicMode) {
        await api.post("/feedback/public", {
          ...payload,
          name: feedbackName.trim(),
          email: feedbackEmail.trim(),
        });
        setFeedbackName("");
        setFeedbackEmail("");
      } else {
        await api.post("/feedback", payload);
      }
      setFeedbackMessage("");
      setFeedbackNotice(text.feedbackSent);
    } catch (reason) {
      setFeedbackError(reason instanceof ApiError && reason.code === "FEEDBACK_UNAVAILABLE"
        ? text.feedbackUnavailable
        : text.feedbackFailure);
    } finally {
      setFeedbackSending(false);
    }
  }

  return (
    <div className="help-v2 page-stack">
      <PageHeader eyebrow={text.eyebrow} title={text.title} description={text.description} />

      <section className="help-v2-search" aria-labelledby="help-v2-search-title">
        <label id="help-v2-search-title" htmlFor="help-v2-search-input">{text.searchTitle}</label>
        <div className="help-v2-search-control">
          <input
            id="help-v2-search-input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={text.searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
          />
          {search && (
            <button type="button" className="help-v2-clear" onClick={() => setSearch("")}>
              {text.clear}
            </button>
          )}
        </div>
        <p className="help-v2-search-feedback" aria-live="polite">
          {query ? text.results(resultCount) : text.searchHint}
        </p>
      </section>

      {query && resultCount === 0 ? (
        <p className="help-v2-no-results" role="status">{text.noResults}</p>
      ) : (
        <>
          {visibleQuickStart.length > 0 && (
            <section className="help-v2-section" aria-labelledby="help-v2-start-title">
              <div className="help-v2-section-heading">
                <div>
                  <h2 id="help-v2-start-title">{text.startTitle}</h2>
                  <p>{text.startHint}</p>
                </div>
              </div>
              <div className="help-v2-quick-list">
                {visibleQuickStart.map((item) => (
                  <article className="help-v2-quick-row" key={item.id}>
                    <div className="help-v2-row-copy">
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                    </div>
                    <button type="button" className="help-v2-open" onClick={() => navigate(publicMode ? "/register?plan=free" : item.path)}>
                      {publicMode ? text.publicOpen : text.open}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {visibleGroups.length > 0 && (
            <section className="help-v2-section" aria-labelledby="help-v2-guides-title">
              <div className="help-v2-section-heading">
                <div>
                  <h2 id="help-v2-guides-title">{text.guidesTitle}</h2>
                  <p>{publicMode ? text.publicGuidesHint : text.guidesHint}</p>
                </div>
              </div>
              <div className="help-v2-guide-groups">
                {visibleGroups.map((group) => (
                  <section className="help-v2-guide-group" key={group.id} aria-labelledby={"help-v2-group-" + group.id}>
                    <h3 id={"help-v2-group-" + group.id}>{group.title}</h3>
                    <div className="help-v2-guide-list">
                      {group.items.map((item) => (
                        <article className="help-v2-guide-row" key={item.id}>
                          <div className="help-v2-row-copy">
                            <h4>{item.title}</h4>
                            <p>{item.description}</p>
                          </div>
                          <button type="button" className="help-v2-open" onClick={() => navigate(publicMode ? "/register?plan=free" : item.path)}>
                            {publicMode ? text.publicOpen : text.open}
                          </button>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </section>
          )}

          {visibleFaqs.length > 0 && (
            <section className="help-v2-section" aria-labelledby="help-v2-faq-title">
              <div className="help-v2-section-heading">
                <div>
                  <h2 id="help-v2-faq-title">{text.faqTitle}</h2>
                  <p>{text.faqHint}</p>
                </div>
              </div>
              <div className="help-v2-faq-list">
                {visibleFaqs.map((item) => (
                  <details className="help-v2-faq-item" key={item.id} open={Boolean(query)}>
                    <summary>{item.question}</summary>
                    <p>{item.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          )}

          {visibleRecords.length > 0 && (
            <section className="help-v2-section" aria-labelledby="help-v2-records-title">
              <div className="help-v2-section-heading">
                <div>
                  <h2 id="help-v2-records-title">{text.recordsTitle}</h2>
                  <p>{text.recordsHint}</p>
                </div>
              </div>
              <div className="help-v2-record-list">
                {visibleRecords.map((record) => (
                  <article className="help-v2-record-row" key={record.id}>
                    <h3>{record.name}</h3>
                    <div className="help-v2-record-detail">
                      <strong>{text.purpose}</strong>
                      <p>{record.purpose}</p>
                    </div>
                    <div className="help-v2-record-detail">
                      <strong>{text.example}</strong>
                      <p>{record.example}</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <section id="contatti" className="help-v2-feedback" aria-labelledby="help-v2-feedback-title">
        <div className="help-v2-section-heading">
          <div>
            <h2 id="help-v2-feedback-title">{publicMode ? text.contactTitle : text.feedbackTitle}</h2>
            <p>{publicMode ? text.contactHint : text.feedbackHint}</p>
          </div>
        </div>
        <p className="help-v2-contact-safety">{text.contactSafety}</p>
        {feedbackEnabled ? (
          <form className="help-v2-feedback-form" onSubmit={(event) => void submitFeedback(event)}>
            {publicMode && <>
              <label>
                <span>{text.feedbackName}</span>
                <input
                  type="text"
                  value={feedbackName}
                  onChange={(event) => setFeedbackName(event.target.value)}
                  placeholder={text.feedbackNamePlaceholder}
                  autoComplete="name"
                  maxLength={120}
                  required
                />
              </label>
              <label>
                <span>{text.feedbackEmail}</span>
                <input
                  type="email"
                  value={feedbackEmail}
                  onChange={(event) => setFeedbackEmail(event.target.value)}
                  placeholder={text.feedbackEmailPlaceholder}
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </label>
            </>}
            <label>
              <span>{text.feedbackType}</span>
              <select value={feedbackType} onChange={(event) => setFeedbackType(event.target.value as "suggestion" | "bug" | "other")}>
                <option value="suggestion">{text.feedbackSuggestion}</option>
                <option value="bug">{text.feedbackBug}</option>
                <option value="other">{text.feedbackOther}</option>
              </select>
            </label>
            <label>
              <span>{text.feedbackMessage}</span>
              <textarea
                value={feedbackMessage}
                onChange={(event) => setFeedbackMessage(event.target.value)}
                placeholder={text.feedbackPlaceholder}
                minLength={10}
                maxLength={5000}
                rows={5}
                required
              />
            </label>
            <div className="help-v2-feedback-actions">
              <button type="submit" className="help-v2-feedback-submit" disabled={feedbackSending || feedbackMessage.trim().length < 10 || (publicMode && (!feedbackName.trim() || !feedbackEmail.trim()))}>
                {feedbackSending ? text.feedbackSending : text.feedbackSend}
              </button>
              {feedbackNotice && <p className="help-v2-feedback-success" role="status">{feedbackNotice}</p>}
              {feedbackError && <p className="help-v2-feedback-error" role="alert">{feedbackError}</p>}
            </div>
          </form>
        ) : (
          <p className="help-v2-feedback-unavailable" role="status">{text.contactUnavailable}</p>
        )}
      </section>

      {publicMode && (
        <section className="help-v2-public-cta">
          <div>
            <h2>{text.publicCtaTitle}</h2>
            <p>{text.publicCtaHint}</p>
          </div>
          <div className="help-v2-public-cta-actions">
            <button type="button" className="help-v2-feedback-submit" onClick={() => navigate("/register?plan=free")}>{text.publicRegister}</button>
            <button type="button" className="help-v2-public-login" onClick={() => navigate("/login")}>{text.publicLogin}</button>
          </div>
        </section>
      )}

    </div>
  );
}

