import type { ReactNode } from "react";
import type { Locale } from "../lib/domain";
import { PrivacyContact } from "../components/PrivacyContact";

type DocumentKind = "privacy" | "cookies" | "terms" | "accessibility";
type LegalSection = { id: string; title: string; content: ReactNode };

const documentPaths: Array<{ path: string; kind: DocumentKind; label: Record<"it" | "en", string> }> = [
  { path: "/legal/privacy", kind: "privacy", label: { it: "Privacy", en: "Privacy" } },
  { path: "/legal/cookies", kind: "cookies", label: { it: "Cookie", en: "Cookies" } },
  { path: "/legal/terms", kind: "terms", label: { it: "Termini", en: "Terms" } },
  { path: "/legal/accessibility", kind: "accessibility", label: { it: "Accessibilità", en: "Accessibility" } },
];

export function LegalPage({ path, locale, navigate }: {
  path: string;
  locale: Locale;
  navigate: (path: string) => void;
}) {
  const it = locale === "it";
  const kind: DocumentKind = path === "/legal/privacy"
    ? "privacy"
    : path === "/legal/cookies"
      ? "cookies"
      : path === "/legal/accessibility"
        ? "accessibility"
        : "terms";

  const title: Record<DocumentKind, string> = {
    privacy: it ? "Informativa privacy" : "Privacy notice",
    cookies: it ? "Informativa cookie" : "Cookie notice",
    terms: it ? "Termini e condizioni" : "Terms and conditions",
    accessibility: it ? "Dichiarazione di accessibilità" : "Accessibility statement",
  };

  const version: Record<DocumentKind, string> = {
    privacy: "0.3",
    cookies: "0.3",
    terms: "0.2",
    accessibility: it ? "Da assegnare" : "Not assigned",
  };

  const sections: Record<DocumentKind, LegalSection[]> = {
    privacy: [
      {
        id: "titolare",
        title: it ? "Titolare del trattamento" : "Data controller",
        content: <>
          <p>{it
            ? "Titolare: [RAGIONE SOCIALE / NOME E COGNOME], sede [INDIRIZZO COMPLETO], C.F./P.IVA [DATI]. PEC: [PEC, se presente]. Indicare un DPO/RPD soltanto se formalmente nominato."
            : "Controller: [LEGAL NAME], registered address [FULL ADDRESS], tax/VAT number [DETAILS]. Certified email: [PEC, if any]. Name a DPO only if one has been formally appointed."}</p>
          <p>{it ? "Contatto privacy: " : "Privacy contact: "}<PrivacyContact locale={locale} /></p>
          <p>{it
            ? "I dati identificativi del titolare, la sede, il codice fiscale/partita IVA e gli eventuali altri recapiti devono essere completati e verificati prima di pubblicare l'informativa come definitiva."
            : "The controller's legal identity, address, tax/VAT number and any other contact details must be completed and verified before this notice is published as final."}</p>
        </>,
      },
      {
        id: "dati-finalita",
        title: it ? "Dati trattati, finalità e basi giuridiche" : "Data, purposes and legal bases",
        content: <>
          <p>{it
            ? "In funzione delle caratteristiche utilizzate, Vivarqo può trattare dati identificativi e di autenticazione (nome visualizzato, email, hash della password e sessioni), dati gestionali inseriti dall'utente (schede animali, registri di cura, pesi, attività, riproduzioni, inventario, documenti e dati economici), preferenze, notifiche, dati di condivisione e informazioni tecniche necessarie alla sicurezza e al funzionamento."
            : "Depending on the features used, Vivarqo may process identification and authentication data (display name, email, password hash and sessions), user-entered records (animal profiles, care logs, weights, activities, reproduction, inventory, documents and financial records), preferences, notifications, sharing data and technical information needed for security and operation."}</p>
          <p>{it
            ? "Le finalità comprendono creazione e gestione dell'account, erogazione delle funzioni richieste, assistenza, gestione dei pagamenti, sicurezza e adempimento di obblighi di legge. La base giuridica va verificata per ciascun flusso: esecuzione del contratto o misure precontrattuali, obbligo legale e, ove applicabile, legittimo interesse documentato. Il consenso va richiesto soltanto quando costituisce la base appropriata."
            : "Purposes include account management, delivery of requested features, support, payments, security and compliance with legal obligations. The legal basis must be verified for each processing activity: contract or pre-contractual steps, legal obligation and, where applicable, documented legitimate interests. Consent should be requested only where it is the appropriate legal basis."}</p>
          <p>{it
            ? "L'utente deve evitare di inserire dati personali di terzi o categorie particolari di dati che non siano necessari. Le finalità, le categorie e le basi indicate sono una mappatura preliminare da validare."
            : "Users should avoid entering third-party personal data or special categories of data that are not necessary. The purposes, categories and legal bases above are preliminary and require validation."}</p>
        </>,
      },
      {
        id: "destinatari-trasferimenti",
        title: it ? "Destinatari, responsabili e trasferimenti" : "Recipients, processors and transfers",
        content: <>
          <p>{it
            ? "Devono essere indicati i fornitori effettivamente utilizzati, con ragione sociale, ruolo, sede, categorie di dati e sub-responsabili: hosting/runtime [DA COMPLETARE], database e backup [DA COMPLETARE], object storage [DA COMPLETARE], email transazionali [DA COMPLETARE], pagamenti [ENTITÀ CONTRATTUALE DA VERIFICARE], CDN, monitoraggio e supporto [DA COMPLETARE]."
            : "The notice must identify the providers actually used, including legal entity, role, location, data categories and subprocessors: hosting/runtime [TO COMPLETE], database and backups [TO COMPLETE], object storage [TO COMPLETE], transactional email [TO COMPLETE], payments [CONTRACTING ENTITY TO VERIFY], CDN, monitoring and support [TO COMPLETE]."}</p>
          <p>{it
            ? "Prima del rilascio devono essere verificati gli accordi ex art. 28 GDPR, le regioni effettive di trattamento, gli accessi dei fornitori e gli eventuali trasferimenti fuori dallo Spazio economico europeo, con le relative garanzie. Non si dichiara che i dati restino nell'UE senza evidenze."
            : "Before release, verify GDPR Article 28 agreements, actual processing regions, provider access and any transfers outside the European Economic Area, together with the applicable safeguards. Do not claim that data stays in the EU without evidence."}</p>
        </>,
      },
      {
        id: "conservazione",
        title: it ? "Tempi di conservazione" : "Retention periods",
        content: <>
          <p>{it
            ? "I periodi e i criteri definitivi non sono ancora approvati. Devono essere definiti separatamente per account attivi e cancellati, dati gestionali, file e storage, log di sicurezza e audit, notifiche, backup e documenti contabili: [PERIODI E CRITERI APPROVATI DA INSERIRE]."
            : "Final retention periods and criteria have not yet been approved. They must be defined separately for active and deleted accounts, operational records, files and storage, security and audit logs, notifications, backups and accounting documents: [INSERT APPROVED PERIODS AND CRITERIA]."}</p>
          <p>{it
            ? "I dati necessari per obblighi di legge possono essere conservati per il periodo previsto dalla normativa. Devono essere verificati anche la cancellazione dai fornitori e i cicli di rotazione dei backup."
            : "Data required by law may be retained for the applicable statutory period. Deletion by providers and backup rotation cycles must also be verified."}</p>
        </>,
      },
      {
        id: "diritti",
        title: it ? "Diritti degli interessati e reclamo" : "Data subject rights and complaints",
        content: <>
          <p>{it
            ? "Nei limiti e alle condizioni previsti dal GDPR, puoi chiedere accesso, rettifica, cancellazione, limitazione e portabilità dei dati, opporti ai trattamenti basati sul legittimo interesse e revocare il consenso quando applicabile. Puoi inoltre proporre reclamo al Garante per la protezione dei dati personali."
            : "Subject to the conditions set out in the GDPR, you may request access, rectification, erasure, restriction and portability, object to processing based on legitimate interests and withdraw consent where applicable. You may also lodge a complaint with the competent supervisory authority."}</p>
          <p>{it ? "Per esercitare questi diritti puoi scrivere a " : "To exercise these rights, you can email "}<PrivacyContact locale={locale} />. {it
            ? "Il titolare dovrà verificare in modo proporzionato l'identità del richiedente e rispondere nei termini previsti dalla normativa."
            : "The controller must verify the requester's identity proportionately and respond within the statutory time limits."}</p>
        </>,
      },
      {
        id: "sicurezza-automatismi",
        title: it ? "Sicurezza, decisioni automatizzate e minori" : "Security, automated decisions and minors",
        content: <>
          <p>{it
            ? "Nel codice applicativo sono presenti misure quali hash delle password, gestione delle sessioni, protezione CSRF e controlli di autorizzazione. Cifratura infrastrutturale, gestione delle chiavi, monitoraggio, patching, incident response e ulteriori misure devono essere confermati sull'ambiente effettivamente distribuito prima di essere descritti come operativi."
            : "The application code includes safeguards such as password hashing, session management, CSRF protection and authorization checks. Infrastructure encryption, key management, monitoring, patching, incident response and other safeguards must be confirmed in the deployed environment before being described as operational."}</p>
          <p>{it
            ? "L'eventuale presenza di decisioni automatizzate con effetti giuridici o analogamente significativi deve essere verificata e descritta: [DA VERIFICARE]. Età minima e paesi in cui il servizio è offerto: [DA DEFINIRE]."
            : "Any automated decisions producing legal or similarly significant effects must be checked and described: [TO VERIFY]. Minimum age and countries where the service is offered: [TO DEFINE]."}</p>
        </>,
      },
      {
        id: "violazioni-aggiornamenti",
        title: it ? "Violazioni dei dati e aggiornamenti" : "Data breaches and updates",
        content: <>
          <p>{it
            ? "Il titolare deve definire una procedura per registrare e valutare gli incidenti, contenere le violazioni e notificare il Garante entro 72 ore quando previsto, nonché informare gli interessati quando richiesto. Questa procedura organizzativa deve essere verificata prima del rilascio."
            : "The controller must define a procedure to record and assess incidents, contain breaches and notify the supervisory authority within 72 hours where required, as well as inform affected individuals when required. This organizational procedure must be verified before release."}</p>
          <p>{it
            ? "Le modifiche sostanziali a finalità, fornitori, tempi di conservazione o diritti esercitabili richiedono l'aggiornamento dell'informativa e della relativa versione."
            : "Material changes to purposes, providers, retention periods or available rights require an update to this notice and its version."}</p>
        </>,
      },
    ],
    cookies: [
      {
        id: "ambito",
        title: it ? "Ambito dell'informativa" : "Scope of this notice",
        content: <>
          <p>{it
            ? "Questa informativa riguarda cookie e strumenti analoghi, inclusi local/session storage, SDK, pixel, tag, identificatori, service worker e richieste di rete verso servizi esterni. La classificazione dipende dalla funzione e dalla finalità effettiva, non dal nome tecnico o dalla sola durata."
            : "This notice covers cookies and similar technologies, including local/session storage, SDKs, pixels, tags, identifiers, service workers and network requests to external services. Classification depends on actual function and purpose, not merely on a technical name or lifetime."}</p>
        </>,
      },
      {
        id: "strumenti-tecnici",
        title: it ? "Strumenti tecnici e storage" : "Technical technologies and storage",
        content: <>
          <p>{it
            ? "L'applicazione utilizza strumenti tecnici necessari ad autenticazione, sicurezza e funzionamento delle funzioni richieste. Cookie di sessione e meccanismi CSRF devono essere inventariati sulla build effettivamente distribuita, indicando nome, dominio, durata, contenuto, finalità e fornitore."
            : "The application uses technical technologies needed for authentication, security and requested functionality. Session cookies and CSRF mechanisms must be inventoried in the deployed build, including name, domain, lifetime, contents, purpose and provider."}</p>
          <p>{it
            ? "La versione esaminata salva inoltre in localStorage la presa visione delle preferenze cookie (chiave tecnica: vivarqo:cookie-preferences), con versione, data della scelta e stato di presa visione. Questo salvataggio non equivale al consenso a strumenti facoltativi."
            : "The reviewed version also stores cookie-notice acknowledgment in localStorage (technical key: vivarqo:cookie-preferences), including the policy version, timestamp and acknowledgment status. This storage does not constitute consent to optional technologies."}</p>
        </>,
      },
      {
        id: "analytics-marketing",
        title: it ? "Analytics, marketing e identificatori di terze parti" : "Analytics, marketing and third-party identifiers",
        content: <>
          <p>{it
            ? "Nel repository esaminato non risultano configurati servizi facoltativi espliciti di analytics o marketing: il registro OPTIONAL_COOKIE_SERVICES è vuoto. Questo rilievo non dimostra che la build pubblicata, il CDN, l'hosting, il monitoraggio o altri componenti infrastrutturali non impostino cookie o identificatori."
            : "The reviewed repository does not configure explicit optional analytics or marketing services: the OPTIONAL_COOKIE_SERVICES registry is empty. This does not prove that the deployed build, CDN, hosting, monitoring or other infrastructure components set no cookies or identifiers."}</p>
          <p>{it
            ? "Prima della pubblicazione occorre eseguire un audit su dominio e build reali, in una sessione browser pulita, verificando richieste di rete, cookie, storage, script e componenti caricati prima e dopo l'accesso."
            : "Before publication, audit the real domain and build in a clean browser session, inspecting network requests, cookies, storage, scripts and components loaded before and after sign-in."}</p>
        </>,
      },
      {
        id: "preferenze",
        title: it ? "Preferenze e presa visione" : "Preferences and acknowledgment",
        content: <>
          <p>{it
            ? "Poiché il registro dei servizi facoltativi è attualmente vuoto, l'interfaccia propone una presa visione informativa (\"Ho capito\") e la memorizza localmente. Non viene raccolto un consenso generico per servizi che non risultano configurati. La preferenza può essere riaperta dall'interfaccia quando disponibile."
            : "Because the optional-services registry is currently empty, the interface offers an informational acknowledgment (\"Got it\") and stores it locally. It does not collect generic consent for services that are not configured. Preferences can be reopened from the interface where available."}</p>
          <p>{it
            ? "Se in futuro vengono aggiunti strumenti non essenziali che richiedono consenso, dovranno essere descritti singolarmente, restare bloccati fino alla scelta valida dell'utente, prevedere rifiuto semplice quanto l'accettazione e consentire modifica o revoca. La UI e questa informativa dovranno essere aggiornate insieme."
            : "If non-essential technologies requiring consent are added in future, each must be described, remain blocked until the user makes a valid choice, provide rejection as easy as acceptance and allow changes or withdrawal. The interface and this notice must be updated together."}</p>
        </>,
      },
      {
        id: "verifiche",
        title: it ? "Inventario e verifiche prima del rilascio" : "Inventory and pre-release checks",
        content: <>
          <p>{it
            ? "Devono essere verificati cookie di sessione e CSRF, local/session storage, service worker, richieste verso provider esterni, strumenti di monitoraggio e componenti di hosting/CDN. Per ciascun elemento registrare finalità, durata, dominio, fornitore, categoria e base giuridica o necessità tecnica."
            : "Session and CSRF cookies, local/session storage, service workers, external provider requests, monitoring tools and hosting/CDN components must be checked. For each item, record purpose, lifetime, domain, provider, category and legal basis or technical necessity."}</p>
          <p>{it
            ? "L'esito dell'audit, la data e le evidenze devono essere conservati. I dati identificativi del titolare sono riportati nella sezione dedicata."
            : "The audit result, date and supporting evidence must be retained. The controller's identifying details are listed in the dedicated section."}</p>
        </>,
      },
    ],
    terms: [
      {
        id: "gestore-servizio",
        title: it ? "Gestore e natura del servizio" : "Operator and nature of the service",
        content: <>
          <p>{it
            ? "Gestore: [RAGIONE SOCIALE / NOME E COGNOME], sede [INDIRIZZO], C.F./P.IVA [DATI], email [CONTATTO], PEC [SE PRESENTE]. Vivarqo è un software per organizzare schede animali, registri di cura, attività, riproduzioni, documenti, inventario, dati economici, notifiche e condivisioni volontarie."
            : "Operator: [LEGAL NAME], address [ADDRESS], tax/VAT number [DETAILS], email [CONTACT], certified email [IF ANY]. Vivarqo is software for organizing animal profiles, care logs, activities, reproduction, documents, inventory, financial records, notifications and voluntary sharing."}</p>
          <p>{it
            ? "Vivarqo è uno strumento organizzativo: non fornisce diagnosi o prescrizioni veterinarie, certificazioni genealogiche né consulenza fiscale o legale."
            : "Vivarqo is an organizational tool. It does not provide veterinary diagnoses or prescriptions, pedigree certifications, or tax or legal advice."}</p>
        </>,
      },
      {
        id: "account-uso",
        title: it ? "Account e uso consentito" : "Accounts and acceptable use",
        content: <>
          <p>{it
            ? "L'utente deve fornire informazioni accurate, mantenere riservate le credenziali, proteggere i dispositivi e utilizzare il servizio nel rispetto della legge. Può caricare soltanto dati e documenti che è autorizzato a trattare e non deve tentare accessi non autorizzati, compromettere il servizio o caricare codice malevolo."
            : "Users must provide accurate information, keep credentials confidential, protect their devices and use the service lawfully. They may upload only data and documents they are authorized to process and must not attempt unauthorized access, compromise the service or upload malicious code."}</p>
          <p>{it
            ? "L'utente resta responsabile della detenzione, del benessere, della gestione e della conformità normativa delle attività relative agli animali e dei dati che inserisce."
            : "Users remain responsible for animal possession, welfare, management and legal compliance, as well as for the data they enter."}</p>
        </>,
      },
      {
        id: "contenuti-condivisioni",
        title: it ? "Contenuti, documenti e condivisioni" : "Content, documents and sharing",
        content: <>
          <p>{it
            ? "I documenti e i dati dell'account restano privati salvo le funzioni di condivisione attivate esplicitamente dall'utente. Le pagine pubbliche espongono i soli campi selezionati; link e contenuti possono comunque essere copiati, inoltrati o salvati da terzi."
            : "Documents and account data remain private unless the user explicitly enables sharing. Public pages expose only selected fields; links and content may nevertheless be copied, forwarded or saved by third parties."}</p>
          <p>{it
            ? "La revoca di una condivisione disabilita la pagina sul servizio, ma non può eliminare copie o screenshot già acquisiti all'esterno. L'utente deve verificare di avere titolo a pubblicare i contenuti."
            : "Revoking a share disables the page on the service, but cannot remove copies or screenshots already obtained elsewhere. Users must ensure they are entitled to publish the content."}</p>
        </>,
      },
      {
        id: "piani-pagamenti",
        title: it ? "Piani, prezzi e pagamenti" : "Plans, pricing and payments",
        content: <>
          <p>{it
            ? "Piani, funzioni e limiti, prezzi finali, trattamento IVA, periodicità, eventuali prove, rinnovi, data degli addebiti, soggetto che incassa, documenti fiscali e modalità di pagamento devono essere riportati in modo identico a checkout e configurazione effettiva: [DETTAGLI COMMERCIALI DA COMPLETARE]."
            : "Plans, features and limits, final prices, VAT treatment, billing periods, trials, renewals, charge dates, payment recipient, tax documents and payment methods must match the actual checkout and configuration: [COMMERCIAL TERMS TO COMPLETE]."}</p>
          <p>{it
            ? "Devono inoltre essere definite le conseguenze di pagamenti rifiutati, sospensioni, cambi di piano, disdetta e decorrenza della cessazione. Questa sezione non descrive prezzi o condizioni attualmente approvati."
            : "The consequences of failed payments, suspension, plan changes, cancellation and effective termination must also be defined. This section does not state any currently approved prices or commercial terms."}</p>
        </>,
      },
      {
        id: "recesso-rimborsi",
        title: it ? "Recesso, cessazione e rimborsi" : "Withdrawal, termination and refunds",
        content: <>
          <p>{it
            ? "Diritto di recesso dei consumatori, eventuali eccezioni, richieste espresse o consensi previsti dalla legge, modalità di esercizio, rimborsi, reclami e procedura di cessazione: [DISCIPLINA DA COMPLETARE E SOTTOPORRE A REVISIONE LEGALE]."
            : "Consumer withdrawal rights, any exceptions, express requests or consents required by law, exercise procedure, refunds, complaints and termination process: [TERMS TO COMPLETE AND SUBMIT FOR LEGAL REVIEW]."}</p>
          <p>{it
            ? "Nessuna clausola può limitare i diritti inderogabili riconosciuti dalla normativa applicabile."
            : "No clause may limit mandatory rights granted by applicable law."}</p>
        </>,
      },
      {
        id: "disponibilita-dati",
        title: it ? "Disponibilità, esportazione e cancellazione dei dati" : "Availability, export and data deletion",
        content: <>
          <p>{it
            ? "Manutenzioni, disponibilità del servizio, assistenza e tempi di ripristino devono essere descritti soltanto se esistono impegni effettivi: [LIVELLI DI SERVIZIO DA DEFINIRE]. L'utente può utilizzare le funzioni disponibili per esportare i propri dati e richiedere la cancellazione dell'account."
            : "Maintenance, service availability, support and recovery times must be described only where actual commitments exist: [SERVICE LEVELS TO DEFINE]. Users can use the available features to export their data and request account deletion."}</p>
          <p>{it
            ? "Devono essere precisati gli effetti della cancellazione su abbonamento, file, link pubblici, backup e dati che devono essere conservati per obbligo legale: [TEMPI ED EFFETTI DA COMPLETARE]."
            : "The effects of deletion on subscriptions, files, public links, backups and data that must be retained by law must be specified: [PERIODS AND EFFECTS TO COMPLETE]."}</p>
        </>,
      },
      {
        id: "responsabilita-controversie",
        title: it ? "Responsabilità, modifiche e controversie" : "Liability, changes and disputes",
        content: <>
          <p>{it
            ? "La responsabilità del gestore è regolata dalla normativa applicabile, inclusi i diritti inderogabili dei consumatori e le disposizioni sui servizi digitali. Non possono essere escluse responsabilità che la legge non consente di escludere. Legge applicabile e foro competente devono essere definiti dopo aver verificato sede, mercati serviti e qualifica dell'utente."
            : "The operator's liability is governed by applicable law, including mandatory consumer rights and digital-services rules. Liability that cannot legally be excluded remains unaffected. Governing law and jurisdiction must be defined after checking the operator's location, target markets and the user's status."}</p>
          <p>{it
            ? "Le modalità di comunicazione delle modifiche ai Termini, la data di efficacia e l'eventuale nuova accettazione devono essere definite e implementate prima della pubblicazione definitiva."
            : "How changes to these Terms are communicated, when they take effect and when renewed acceptance is required must be defined and implemented before final publication."}</p>
        </>,
      },
    ],
    accessibility: [
      {
        id: "stato-dichiarazione",
        title: it ? "Stato della dichiarazione" : "Statement status",
        content: <>
          <p>{it
            ? "Vivarqo intende rendere il servizio utilizzabile da persone con esigenze di accessibilità diverse. Questa pagina descrive un impegno e lo stato preliminare delle verifiche: non costituisce una dichiarazione di conformità alle WCAG, alla norma EN 301 549 o all'European Accessibility Act (EAA)."
            : "Vivarqo aims to make the service usable by people with different accessibility needs. This page describes an objective and the preliminary status of checks; it is not a statement of conformance with WCAG, EN 301 549 or the European Accessibility Act (EAA)."} </p>
          <p>{it
            ? "La normativa applicabile e gli eventuali obblighi specifici devono essere valutati in relazione al servizio, al soggetto che lo gestisce e ai mercati in cui viene offerto."
            : "Applicable rules and any specific obligations must be assessed in relation to the service, its operator and the markets in which it is offered."}</p>
        </>,
      },
      {
        id: "obiettivi-accessibilita",
        title: it ? "Obiettivi di accessibilità" : "Accessibility objectives",
        content: <>
          <p>{it
            ? "Gli obiettivi di progettazione comprendono navigazione da tastiera, ordine del focus coerente e visibile, etichette comprensibili, messaggi di stato annunciabili, contrasto adeguato, ingrandimento del testo, layout responsive e controlli utilizzabili con tecnologie assistive."
            : "Design objectives include keyboard navigation, logical and visible focus order, understandable labels, announceable status messages, adequate contrast, text resizing, responsive layouts and controls usable with assistive technologies."}</p>
          <p>{it
            ? "Questi obiettivi non attestano che ogni pagina o flusso li soddisfi già. Le funzionalità e i contenuti devono essere verificati anche nei casi di errore, caricamento, moduli complessi e uso da mobile."
            : "These objectives do not certify that every page or workflow already meets them. Features and content must also be checked in error states, loading states, complex forms and mobile use."}</p>
        </>,
      },
      {
        id: "audit-accessibilita",
        title: it ? "Verifiche effettuate e limitazioni note" : "Testing performed and known limitations",
        content: <>
          <p>{it
            ? "Alla data di questa bozza non sono disponibili evidenze sufficienti di un audit manuale completo, di test sistematici con screen reader e tecnologie assistive o di una valutazione formale rispetto agli standard applicabili. Non vengono quindi dichiarati un livello WCAG raggiunto o una conformità EAA."
            : "As of this draft, sufficient evidence is not available for a complete manual audit, systematic screen-reader and assistive-technology testing, or a formal assessment against applicable standards. No achieved WCAG level or EAA conformance is therefore claimed."}</p>
          <p>{it
            ? "Prima del rilascio devono essere completati test automatici e manuali, verifica da tastiera, prove con tecnologie assistive, controllo del contrasto e documentazione delle barriere residue con relative priorità."
            : "Before release, automated and manual checks, keyboard testing, assistive-technology testing, contrast review and documentation of remaining barriers with priorities must be completed."}</p>
        </>,
      },
      {
        id: "segnalazioni-accessibilita",
        title: it ? "Segnalazione di problemi di accessibilità" : "Reporting accessibility issues",
        content: <>
          <p>{it
            ? "Per segnalare una barriera o richiedere un formato accessibile: [EMAIL ACCESSIBILITÀ O CANALE DI CONTATTO DA DEFINIRE]. Indica la pagina interessata, l'operazione che stavi tentando, il dispositivo, il browser e la tecnologia assistiva utilizzata, se presente."
            : "To report an accessibility barrier or request an accessible format: [ACCESSIBILITY EMAIL OR CONTACT CHANNEL TO DEFINE]. Include the affected page, the action you were attempting, your device, browser and assistive technology, if any."}</p>
          <p>{it
            ? "Il recapito e una procedura di risposta devono essere definiti e verificati prima di pubblicare questa dichiarazione come definitiva."
            : "The contact channel and a response procedure must be defined and verified before this statement is published as final."}</p>
        </>,
      },
    ],
  };

  const contact: Record<DocumentKind, { title: string; text: string }> = {
    privacy: {
      title: it ? "Contatti privacy" : "Privacy contact",
      text: it ? "Per richieste relative ai dati personali e per esercitare i diritti:" : "For personal-data requests and to exercise your rights:",
    },
    cookies: {
      title: it ? "Contatti" : "Contact",
      text: it ? "Per domande su cookie e strumenti analoghi:" : "For questions about cookies and similar technologies:",
    },
    terms: {
      title: it ? "Assistenza e comunicazioni" : "Support and notices",
      text: it ? "Gestore e contatto per assistenza o reclami: [DATI E EMAIL SUPPORTO DA COMPLETARE]." : "Operator and contact for support or complaints: [OPERATOR DETAILS AND SUPPORT EMAIL TO COMPLETE].",
    },
    accessibility: {
      title: it ? "Contatto accessibilità" : "Accessibility contact",
      text: it ? "Recapito per segnalazioni e richieste accessibili: [CONTATTO ACCESSIBILITÀ DA DEFINIRE]." : "Contact for accessibility reports and requests: [ACCESSIBILITY CONTACT TO DEFINE].",
    },
  };

  const draftNotice = it
    ? "BOZZA NON APPROVATA — Questo documento non è una versione definitiva e non deve essere presentato come tale. Mancano ancora verifiche e/o dati del titolare, recapiti, fornitori, conservazione e condizioni effettive. La dichiarazione di accessibilità non certifica conformità WCAG, EN 301 549 o EAA."
    : "UNAPPROVED DRAFT — This document is not final and must not be presented as such. Controller details, contact channels, providers, retention and/or actual terms still require verification. The accessibility statement does not certify WCAG, EN 301 549 or EAA conformance.";

  return (
    <main className="legal-page">
      <header className="legal-header">
        <a className="legal-brand" href="/login" aria-label="Vivarqo">
          <span className="brand-mark" aria-hidden="true">V</span>
          <strong>Vivarqo</strong>
        </a>
        <div className="legal-header-actions">
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => navigate("/login")}>
            {it ? "Accedi" : "Sign in"}
          </button>
          <button className="btn btn-primary btn-sm" type="button" onClick={() => navigate("/register")}>
            {it ? "Crea account" : "Create account"}
          </button>
        </div>
      </header>

      <aside className="legal-draft-notice" role="alert">
        <strong>{it ? "Documento in bozza" : "Draft document"}</strong>
        <p>{draftNotice}</p>
      </aside>

      <div className="legal-document-heading">
        <p className="legal-eyebrow">{it ? "VIVARQO · DOCUMENTAZIONE LEGALE" : "VIVARQO · LEGAL DOCUMENTATION"}</p>
        <h1>{title[kind]}</h1>
        <p className="legal-document-description">
          {it
            ? "Informazioni sul servizio e sulle condizioni applicabili. Consulta le sezioni e verifica sempre lo stato preliminare del documento."
            : "Information about the service and applicable terms. Browse the sections and keep the draft status in mind."}
        </p>
        <div className="legal-document-meta" aria-label={it ? "Versione del documento" : "Document version"}>
          <span><strong>{it ? "Versione" : "Version"}</strong> {version[kind]} · {it ? "bozza" : "draft"}</span>
          <span><strong>{it ? "Approvazione" : "Approval"}</strong> {it ? "non ancora avvenuta" : "pending"}</span>
          <span><strong>{it ? "Data di efficacia" : "Effective date"}</strong> {it ? "non definita" : "not defined"}</span>
        </div>
      </div>

      <details className="legal-toc">
        <summary>{it ? "Indice del documento" : "Document contents"}</summary>
        <nav aria-label={it ? "Indice delle sezioni" : "Section index"}>
          <ol>
            {sections[kind].map((section, index) => (
              <li key={section.id}>
                <a href={"#" + section.id}>
                  <span>{index + 1}.</span> {section.title}
                </a>
              </li>
            ))}
            <li><a href="#contatti"><span>{sections[kind].length + 1}.</span> {contact[kind].title}</a></li>
          </ol>
        </nav>
      </details>

      <article className="legal-document" aria-label={title[kind]}>
        {sections[kind].map((section, index) => (
          <section id={section.id} key={section.id} aria-labelledby={section.id + "-title"}>
            <h2 id={section.id + "-title"}>
              <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              {section.title}
            </h2>
            <div className="legal-section-content">{section.content}</div>
          </section>
        ))}
        <section id="contatti" className="legal-contact" aria-labelledby="contatti-title">
          <h2 id="contatti-title">
            <span aria-hidden="true">{String(sections[kind].length + 1).padStart(2, "0")}</span>
            {contact[kind].title}
          </h2>
          <p>{contact[kind].text}</p>
          {(kind === "privacy" || kind === "cookies") && <p><PrivacyContact locale={locale} /></p>}
        </section>
      </article>

      <footer className="legal-footer">
        <span>Vivarqo · {new Date().getFullYear()}</span>
        <nav aria-label={it ? "Altri documenti legali" : "Other legal documents"}>
          {documentPaths.map((document) => (
            <a key={document.path} href={document.path} aria-current={document.kind === kind ? "page" : undefined}>
              {document.label[locale]}
            </a>
          ))}
        </nav>
        <button className="btn btn-secondary btn-sm" type="button" onClick={() => navigate("/login")}>
          {it ? "Torna all'app" : "Back to app"}
        </button>
      </footer>
    </main>
  );
}
