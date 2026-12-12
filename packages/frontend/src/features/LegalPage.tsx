import type { ReactNode } from "react";
import type { Locale } from "../lib/domain";
import { PrivacyContact } from "../components/PrivacyContact";
import { openCookiePreferences } from "../lib/cookieConsent";

type DocumentKind = "privacy" | "cookies" | "terms" | "accessibility";
type LegalSection = { id: string; title: string; content: ReactNode };

const documentPaths: Array<{ path: string; kind: DocumentKind; label: Record<"it" | "en", string> }> = [
  { path: "/legal/privacy", kind: "privacy", label: { it: "Privacy", en: "Privacy" } },
  { path: "/legal/cookies", kind: "cookies", label: { it: "Cookie", en: "Cookies" } },
  { path: "/legal/terms", kind: "terms", label: { it: "Termini", en: "Terms" } },
  { path: "/legal/accessibility", kind: "accessibility", label: { it: "Accessibilità", en: "Accessibility" } },
];

function paragraph(it: boolean, italian: string, english: string): ReactNode {
  return <p>{it ? italian : english}</p>;
}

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
    privacy: it ? "Informativa sul trattamento dei dati personali" : "Privacy notice",
    cookies: it ? "Informativa sui cookie" : "Cookie notice",
    terms: it ? "Termini e condizioni di utilizzo" : "Terms and conditions",
    accessibility: it ? "Dichiarazione di accessibilità" : "Accessibility statement",
  };

  const version: Record<DocumentKind, string> = {
    privacy: "1.0-review",
    cookies: "1.1",
    terms: "1.0-review",
    accessibility: "0.2-review",
  };

  const sections: Record<DocumentKind, LegalSection[]> = {
    privacy: [
      {
        id: "titolare",
        title: it ? "Titolare del trattamento e contatti" : "Controller and contact details",
        content: <>
          {paragraph(it,
            "Titolare del trattamento: il soggetto giuridico o la persona fisica che gestisce Vivarqo. Prima della pubblicazione definitiva devono essere inseriti e verificati nome o ragione sociale, forma giuridica, indirizzo geografico completo, codice fiscale e, ove applicabile, partita IVA. Questi dati non sono ricavabili dal codice del software e non vengono inventati in questa bozza.",
            "Controller: the legal entity or natural person operating Vivarqo. Before final publication, the operator must insert and verify the full name or legal name, legal form, complete geographic address, tax code and, where applicable, VAT number. These facts cannot be established from the software repository and are not fabricated in this draft.")}
          <p>{it ? "Contatto per privacy e diritti degli interessati: " : "Privacy and data-subject-rights contact: "}<PrivacyContact locale={locale} /></p>
          {paragraph(it,
            "Per l'assistenza generale è disponibile il modulo pubblico del Centro Assistenza. Il recapito privacy non sostituisce i dati identificativi e geografici del titolare, che devono essere completati prima dell'entrata in vigore dell'informativa. L'eventuale DPO/RPD sarà indicato soltanto se formalmente nominato o richiesto dalla legge.",
            "General support is available through the public Help Center form. The privacy mailbox does not replace the controller's legal identity and geographic contact details, which must be completed before this notice takes effect. A DPO will be identified only if formally appointed or legally required.")}
        </>,
      },
      {
        id: "ruoli",
        title: it ? "Ruoli privacy: titolare e responsabile" : "Privacy roles: controller and processor",
        content: <>
          {paragraph(it,
            "Vivarqo tratta i dati del proprio account, della sicurezza, dell'assistenza e della fatturazione come titolare, determinando finalità e mezzi di questi trattamenti. Quando un cliente utilizza il workspace per registrare dati personali di propri collaboratori, clienti, fornitori o altri interessati, il cliente determina le finalità e Vivarqo tratta tali dati per fornire il servizio, secondo le istruzioni documentate e un accordo sul trattamento dei dati (DPA).",
            "Vivarqo acts as controller for account, security, support and billing data for which it determines purposes and means. Where a customer uses a workspace to store personal data about its staff, clients, suppliers or other individuals, that customer determines the purposes and Vivarqo processes those data to provide the service, under documented instructions and a data processing agreement (DPA).")}
          {paragraph(it,
            "La qualificazione concreta dipende dal trattamento e non soltanto dal tipo di account. Il cliente deve verificare di avere una base giuridica e un'informativa adeguate verso le persone i cui dati inserisce. Il DPA e l'elenco dei sub-responsabili sono documenti separati e devono essere accettati quando Vivarqo opera come responsabile.",
            "The actual role depends on each processing activity, not merely on the type of account. Customers must ensure they have an appropriate legal basis and privacy notice for the individuals whose data they enter. The DPA and sub-processor register are separate documents and must be agreed where Vivarqo acts as processor.")}
        </>,
      },
      {
        id: "categorie",
        title: it ? "Categorie di dati trattati" : "Categories of personal data",
        content: <>
          {paragraph(it,
            "Account e autenticazione: nome visualizzato, indirizzo email, lingua, fuso orario, hash della password, stato di verifica email, versione e data di accettazione dei Termini, token di sessione memorizzati come hash e dati tecnici di sessione. Il backend usa password hash Argon2id e token opachi; non conserva la password in chiaro.",
            "Account and authentication: display name, email address, language, time zone, password hash, email-verification status, accepted Terms version and timestamp, session tokens stored as hashes, and technical session data. The backend uses Argon2id password hashing and opaque tokens; it does not store plaintext passwords.")}
          {paragraph(it,
            "Dati inseriti nel workspace: schede di animali e altri soggetti gestiti, identificativi, specie, genealogia, cure, alimentazioni, pesi, mute, salute animale, riproduzione, incubazione, inventario, attività, note, dati economici, documenti, fotografie, registri e dati relativi ai collaboratori. I dati sugli animali non sono, di per sé, dati sanitari di una persona; eventuali dati personali di terzi inseriti nei campi liberi restano comunque dati personali.",
            "Workspace data: animal and other managed-subject profiles, identifiers, species, lineage, care, feeding, weights, sheds, animal-health records, breeding, incubation, inventory, activities, notes, financial entries, documents, photographs, logs and collaborator data. Animal-health records are not, by themselves, human health data; personal data about third parties entered in free-text fields remain personal data.")}
          {paragraph(it,
            "Documenti e media: file PDF, immagini JPEG, PNG e WebP, metadati, nome originale del file, dimensione, categoria, note, scadenze e riferimenti di archiviazione. La configurazione production predefinita salva i file con chiavi casuali in uno storage privato persistente gestito dal VPS (volume Docker); il database conserva i riferimenti e i metadati, non il contenuto binario del file. Il driver S3 è opzionale.",
            "Documents and media: PDF files, JPEG, PNG and WebP images, metadata, original filename, size, category, notes, expiry dates and storage references. The default production configuration stores files under random keys in persistent private storage managed by the VPS (Docker volume); the database stores references and metadata, not the file bytes. The S3 driver is optional.")}
          {paragraph(it,
            "Pagamenti e assistenza: identificativi cliente e abbonamento Stripe, piano, stato e periodo di fatturazione; nome, email e messaggio inviati attraverso i moduli di assistenza; richieste privacy e relativo storico di gestione. I dati completi della carta sono raccolti dal checkout del provider di pagamento e non sono previsti nel database applicativo.",
            "Payments and support: Stripe customer and subscription identifiers, plan, status and billing period; name, email and message submitted through support forms; privacy requests and their case history. Full card details are collected by the payment provider's checkout and are not intended to be stored in the application database.")}
          {paragraph(it,
            "Dati tecnici: user-agent, hash HMAC dell'indirizzo IP nelle sessioni, timestamp, identificativi di richiesta, eventi di sicurezza, tentativi di notifica e dati diagnostici strettamente necessari. Non chiediamo agli utenti di inserire dati personali di categorie particolari o dati sanitari di persone; i campi liberi non devono essere usati per questo scopo.",
            "Technical data: user-agent, HMAC hash of the IP address in session records, timestamps, request identifiers, security events, notification attempts and strictly necessary diagnostic data. Users are not asked to provide special-category personal data or human health data; free-text fields must not be used for that purpose.")}
        </>,
      },
      {
        id: "finalita-basi",
        title: it ? "Finalità e basi giuridiche" : "Purposes and legal bases",
        content: <>
          {paragraph(it,
            "Erogazione del servizio e gestione dell'account: registrazione, verifica email, autenticazione, sessioni, workspace, collaboratori, importazioni, esportazioni, documenti, fotografie, promemoria e preferenze. Base giuridica: esecuzione del contratto o misure precontrattuali richieste dall'interessato.",
            "Service delivery and account management: registration, email verification, authentication, sessions, workspaces, collaborators, imports, exports, documents, photos, reminders and preferences. Legal basis: performance of the contract or pre-contractual steps requested by the individual.")}
          {paragraph(it,
            "Pagamenti e abbonamenti: creazione del checkout, aggiornamento dello stato dell'abbonamento, gestione dei pagamenti non riusciti e cancellazione. Base giuridica: esecuzione del contratto e, per gli obblighi amministrativi e fiscali applicabili, adempimento di obblighi di legge.",
            "Payments and subscriptions: checkout creation, subscription-status updates, failed-payment handling and cancellation. Legal basis: performance of the contract and, for applicable administrative and tax duties, compliance with legal obligations.")}
          {paragraph(it,
            "Sicurezza, prevenzione degli abusi, rate limiting, gestione degli incidenti e continuità del servizio. Base giuridica: legittimo interesse del gestore, da documentare e bilanciare rispetto ai diritti degli interessati; i dati tecnici sono minimizzati e i valori IP usati per le sessioni sono sottoposti a HMAC.",
            "Security, abuse prevention, rate limiting, incident management and service continuity. Legal basis: the operator's legitimate interests, which must be documented and balanced against individuals' rights; technical data are minimised and IP values used for sessions are HMAC-hashed.")}
          {paragraph(it,
            "Notifiche push: invio dei promemoria richiesti dall'utente, secondo le preferenze, le categorie abilitate e gli orari di silenzio scelti. La registrazione della subscription Web Push e l'autorizzazione del browser sono richieste dall'utente; la funzione può essere disattivata nelle impostazioni e nel browser.",
            "Push notifications: delivery of reminders requested by the user, according to selected preferences, enabled categories and quiet hours. Web Push subscription registration and browser permission are user-initiated; the feature can be disabled in application settings and in the browser.")}
          {paragraph(it,
            "Assistenza e gestione delle richieste privacy: rispondere ai messaggi, gestire le richieste di accesso, rettifica, cancellazione e altri diritti e conservare le evidenze necessarie. Base giuridica: esecuzione del contratto, obbligo legale o legittimo interesse alla gestione documentata delle richieste, secondo il caso.",
            "Support and privacy requests: answer messages, handle access, rectification, erasure and other rights requests, and retain necessary evidence. Legal basis: contract performance, legal obligation or legitimate interest in documented case management, as applicable.")}
          {paragraph(it,
            "Nel codice esaminato non è configurato un sistema di newsletter, advertising o profilazione commerciale. Non viene usato un consenso privacy generico per trattamenti necessari all'erogazione del servizio.",
            "The reviewed code does not configure newsletters, advertising or commercial profiling. Generic privacy consent is not used as the legal basis for processing necessary to provide the service.")}
        </>,
      },
      {
        id: "dati-obbligatori",
        title: it ? "Conferimento dei dati e conseguenze" : "Required data and consequences",
        content: <>
          {paragraph(it,
            "Email, credenziali e dati indispensabili all'account sono necessari per registrazione, verifica e accesso. I dati necessari a una funzione sono richiesti quando l'utente decide di utilizzarla. Il mancato conferimento dei dati indispensabili impedisce di fornire la funzione o concludere il contratto; i campi non obbligatori possono essere lasciati vuoti.",
            "Email, credentials and account-essential data are required for registration, verification and access. Data needed for a feature are requested when the user chooses to use it. Without essential data, the relevant feature or contract cannot be provided; optional fields may be left blank.")}
          {paragraph(it,
            "L'utente deve caricare soltanto dati che è autorizzato a trattare e non deve inserire dati di terzi non necessari, dati particolari o informazioni riservate in campi pubblici o note non destinate a tale scopo.",
            "Users must upload only data they are authorised to process and must not enter unnecessary third-party data, special-category data or confidential information in public fields or notes not intended for that purpose.")}
        </>,
      },
      {
        id: "destinatari",
        title: it ? "Destinatari e fornitori" : "Recipients and service providers",
        content: <>
          {paragraph(it,
            "I dati possono essere trattati da personale autorizzato e da fornitori tecnici nei limiti necessari. Lo stack prevede API, worker e PostgreSQL gestiti in container Docker, file privati persistenti sul VPS, invio email transazionale, Stripe per i pagamenti, backup Restic cifrati conservati sullo stesso VPS e un servizio browser push. Il driver S3 è opzionale e non è attivo nella configurazione predefinita. Il fornitore VPS/hosting e il gestore DNS devono essere identificati nel registro dei sub-responsabili prima della pubblicazione definitiva.",
            "Data may be processed by authorised personnel and technical providers to the extent necessary. The architecture includes a Docker-managed API, worker and PostgreSQL, persistent private files on the VPS, transactional email, Stripe payments, encrypted Restic backups kept on the same VPS and browser push services. The S3 driver is optional and is not active in the default configuration. The VPS/hosting provider and DNS operator must be identified in the sub-processor register before final publication.")}
          {paragraph(it,
            "Il provider email è selezionato tramite EMAIL_PROVIDER: il Compose di produzione usa Brevo come valore predefinito, mentre il codice supporta anche Resend. Il provider realmente attivo dipende dalla configurazione del server. Stripe gestisce il checkout e il portale abbonamenti; il suo ruolo privacy e l'entità contrattuale applicabile devono essere verificati nell'account Stripe. Sentry è opzionale e non va indicato come attivo se SENTRY_DSN non è configurato. Prometheus e Alertmanager non sono attualmente inclusi nell'infrastruttura di produzione.",
            "The email provider is selected through EMAIL_PROVIDER: production Compose defaults to Brevo, while the code also supports Resend. The actual provider depends on the server configuration. Stripe handles checkout and the subscription portal; its privacy role and applicable contracting entity must be verified in the Stripe account. Sentry is optional and must not be described as active unless SENTRY_DSN is configured. Prometheus and Alertmanager are not currently included in the production infrastructure.")}
          {paragraph(it,
            "Per i pagamenti, il checkout è ospitato da Stripe. I servizi push dei browser possono ricevere endpoint e payload cifrati per consegnare le notifiche; il destinatario effettivo varia in base al browser e al dispositivo. Il payload applicativo evita nomi degli animali, titoli personalizzati e dettagli sanitari.",
            "For payments, checkout is hosted by Stripe. Browser push services may receive endpoints and encrypted payloads to deliver notifications; the actual recipient depends on the browser and device. Application payloads omit animal names, custom titles and health details.")}
        </>,
      },
      {
        id: "trasferimenti",
        title: it ? "Luogo del trattamento e trasferimenti internazionali" : "Processing locations and international transfers",
        content: <>
          {paragraph(it,
            "La regione effettiva del database, dei file privati e dei backup coincide con quella dell'infrastruttura VPS configurata; il fornitore, la regione fisica e gli eventuali accessi di supporto devono essere verificati nel contratto e nel pannello del provider. Email, Stripe, DNS e servizi push seguono le rispettive configurazioni e contratti. Non viene dichiarato che tutti i dati restino nello Spazio economico europeo senza una verifica dei fornitori e dei relativi sub-responsabili.",
            "The database, private files and backups are stored in the configured VPS infrastructure; its provider, physical region and any support access must be verified against the provider contract and control panel. Email, Stripe, DNS and push services depend on their respective configurations and contracts. We do not claim that all data remains in the European Economic Area without verifying all providers and subprocessors.")}
          {paragraph(it,
            "Prima dell'attivazione devono essere verificate le località, le entità contrattuali, i sub-responsabili e gli eventuali trasferimenti fuori SEE. Quando necessario, i trasferimenti devono basarsi su una decisione di adeguatezza o su garanzie appropriate, come le clausole contrattuali tipo, con valutazione delle misure supplementari applicabili.",
            "Before activation, processing locations, contracting entities, sub-processors and transfers outside the EEA must be verified. Where required, transfers must rely on an adequacy decision or appropriate safeguards, such as standard contractual clauses, together with an assessment of applicable supplementary measures.")}
        </>,
      },
      {
        id: "conservazione",
        title: it ? "Tempi di conservazione" : "Retention periods",
        content: <>
          {paragraph(it,
            "Le sessioni applicative scadono dopo 30 giorni di inattività e hanno un limite assoluto di 90 giorni; i token di verifica email scadono dopo 24 ore e quelli di reset password dopo 60 minuti. I token scaduti o consumati e le sessioni scadute sono rimossi dal worker di retention. I cookie CSRF scadono dopo 24 ore.",
            "Application sessions expire after 30 days of inactivity and have an absolute 90-day limit; email-verification tokens expire after 24 hours and password-reset tokens after 60 minutes. Expired or consumed tokens and expired sessions are removed by the retention worker. CSRF cookies expire after 24 hours.")}
          {paragraph(it,
            "Le esportazioni ZIP sono create con una scadenza di 24 ore; il worker rimuove l'oggetto privato e il relativo record dopo la scadenza. Le importazioni e le relative anteprime/report hanno una data di scadenza registrata nel job e vengono eliminate dal worker quando scadono; il periodo specifico è determinato dalla creazione del job e va mantenuto coerente con la funzione utilizzata.",
            "ZIP exports are created with a 24-hour expiry; the worker removes the private object and its record after expiry. Imports and their previews/reports have an expiry recorded on the job and are deleted by the worker when expired; the specific period is set when the job is created and must remain consistent with the relevant feature.")}
          {paragraph(it,
            "La cronologia dei tentativi di consegna Web Push completati, falliti o non più validi viene mantenuta per 90 giorni e poi eliminata dal worker. Le richieste privacy, i log del server, i record contabili del provider di pagamento e il tombstone tecnico creato alla cancellazione dell'account seguono criteri distinti: il relativo piano di retention deve essere approvato e configurato prima di dichiarare una cancellazione completa da tutti i sistemi.",
            "Completed, failed or obsolete Web Push delivery attempts are retained for 90 days and then removed by the worker. Privacy requests, server logs, payment-provider accounting records and the technical tombstone created on account deletion follow separate criteria: their retention schedule must be approved and configured before claiming complete erasure from all systems.")}
          {paragraph(it,
            "Il backup production è configurato per creare snapshot Restic cifrati con retention di 7 giornalieri, 5 settimanali e 12 mensili, quando il timer systemd è attivo. Gli snapshot includono un dump PostgreSQL e i file privati. Il repository è conservato sullo stesso filesystem della VPS: non è una copia off-site e non protegge dalla perdita del disco o dell'host. I backup possono contenere dati già cancellati dai sistemi primari fino alla scadenza delle copie. Se viene attivato il driver S3, la protezione degli oggetti richiede una procedura separata.",
            "Production backups are configured to create encrypted Restic snapshots with retention of 7 daily, 5 weekly and 12 monthly snapshots when the systemd timer is enabled. Snapshots include a PostgreSQL dump and private files. The repository is stored on the same VPS filesystem: it is not off-site and does not protect against loss of the disk or host. Backups may contain data already deleted from primary systems until the copies expire. If the S3 driver is enabled, object protection requires a separate backup procedure.")}
        </>,
      },
      {
        id: "diritti",
        title: it ? "Diritti degli interessati" : "Data subject rights",
        content: <>
          {paragraph(it,
            "Nei limiti previsti dal GDPR puoi chiedere accesso, rettifica, cancellazione, limitazione, portabilità e opposizione; puoi inoltre revocare un consenso quando il trattamento si basa sul consenso, senza pregiudicare la liceità del trattamento precedente. Puoi presentare un reclamo al Garante per la protezione dei dati personali o all'autorità di controllo competente.",
            "Subject to the GDPR, you may request access, rectification, erasure, restriction, portability and objection; you may also withdraw consent where processing is based on consent, without affecting the lawfulness of prior processing. You may lodge a complaint with the Italian Data Protection Authority or the competent supervisory authority.")}
          {paragraph(it,
            "Le richieste possono essere inviate al recapito privacy indicato sopra o attraverso il Centro privacy autenticato dell'applicazione. Le richieste sono tracciate per stato e cronologia. Il titolare risponde, di regola, entro un mese; in casi complessi il termine può essere esteso di ulteriori due mesi, informando l'interessato entro il primo mese. Può essere richiesta un'informazione aggiuntiva proporzionata per verificare l'identità.",
            "Requests may be sent to the privacy contact above or through the authenticated in-app Privacy Center. Requests are tracked by status and history. The controller normally responds within one month; in complex cases the period may be extended by a further two months, with notice within the first month. Proportionate additional information may be requested to verify identity.")}
        </>,
      },
      {
        id: "cancellazione",
        title: it ? "Cancellazione dell'account e dei contenuti" : "Account and content deletion",
        content: <>
          {paragraph(it,
            "La cancellazione dell'account richiede la password corrente e una conferma esplicita. Il backend tenta prima di annullare l'abbonamento Stripe, rimuove i file privati e cancella i principali record gestionali, le sessioni, le notifiche e i riferimenti ai documenti; infine sostituisce l'identità dell'account con un record tecnico pseudonimizzato. Se la cancellazione dei file o l'annullamento dell'abbonamento non riescono, l'operazione non viene completata e deve essere ripetuta o gestita dall'assistenza.",
            "Account deletion requires the current password and an explicit confirmation. The backend first attempts to cancel the Stripe subscription, removes private files and deletes the main workspace records, sessions, notifications and document references; it then replaces the account identity with a pseudonymised technical record. If private-file deletion or subscription cancellation fails, the operation is not completed and must be retried or handled by support.")}
          {paragraph(it,
            "Le copie di backup e gli archivi di terzi non vengono riscritti istantaneamente dalla cancellazione operativa: seguono le rispettive finestre di retention e le regole del fornitore. I documenti soggetti a obbligo legale di conservazione possono essere mantenuti nella misura strettamente necessaria.",
            "Backups and third-party archives are not rewritten instantly by live account deletion; they follow their respective retention windows and provider rules. Documents subject to legal retention duties may be kept to the strictly necessary extent.")}
        </>,
      },
      {
        id: "sicurezza",
        title: it ? "Sicurezza e decisioni automatizzate" : "Security and automated decisions",
        content: <>
          {paragraph(it,
            "Il codice applicativo include hash Argon2id delle password, token casuali memorizzati come hash, cookie HttpOnly/SameSite e Secure in produzione, protezione CSRF, controlli di autorizzazione, rate limiting, upload limitati per formato e dimensione e accesso autenticato ai file privati. Il service worker memorizza la shell e gli asset statici e non intercetta le API né la rotta delle metriche.",
            "Application code includes Argon2id password hashing, random tokens stored as hashes, HttpOnly/SameSite cookies and Secure cookies in production, CSRF protection, authorisation checks, rate limiting, file-type and size-limited uploads, and authenticated access to private files. The service worker caches the application shell and static assets and does not intercept API routes or the metrics endpoint.")}
          {paragraph(it,
            "Il repository Restic cifra le copie di backup, ma ciò non implica che i volumi applicativi in esecuzione o il disco VPS siano cifrati. Non si dichiarano come già attive cifratura del disco, replica S3, monitoraggio Prometheus/Alertmanager o un particolare provider VPS: tali controlli dipendono dalla configurazione infrastrutturale e devono essere verificati sul server reale. Il servizio non adotta decisioni automatizzate o profilazione che producano effetti giuridici o analogamente significativi sull'utente.",
            "Restic encrypts backup copies, but this does not mean that live application volumes or the VPS disk are encrypted. Disk encryption, S3 replication, Prometheus/Alertmanager monitoring or a particular VPS provider are not represented as active controls: those measures depend on infrastructure configuration and must be verified on the live server. The service does not use automated decision-making or profiling producing legal or similarly significant effects on users.")}
        </>,
      },
      {
        id: "minori-modifiche",
        title: it ? "Minori e modifiche dell'informativa" : "Children and notice updates",
        content: <>
          {paragraph(it,
            "Vivarqo è un gestionale destinato a persone in grado di assumere obblighi contrattuali e non è progettato per essere rivolto ai minori. Le condizioni di accesso per eventuali utenti minorenni devono essere definite dal gestore prima del lancio. La versione e la data di aggiornamento dell'informativa sono riportate nell'intestazione; modifiche sostanziali saranno comunicate con modalità adeguate.",
            "Vivarqo is a management service intended for people able to enter contractual obligations and is not designed for children. The operator must define access conditions for any underage users before launch. The notice version and update date appear in its heading; material changes will be communicated through appropriate means.")}
        </>,
      },
    ],
    cookies: [
      {
        id: "ambito",
        title: it ? "A cosa serve questa informativa" : "About this notice",
        content: <>
          {paragraph(it,
            "Quando utilizzi Vivarqo, il browser può salvare piccoli file chiamati cookie e altre informazioni sul dispositivo. Questi strumenti permettono di mantenere attivo l'accesso, proteggere le operazioni, ricordare alcune scelte e caricare correttamente l'applicazione. In questa informativa trovi spiegato quali strumenti utilizziamo e come puoi gestirli.",
            "When you use Vivarqo, your browser may store small files called cookies and other information on your device. These tools help keep you signed in, protect your actions, remember some choices and load the application correctly. This notice explains which tools we use and how you can manage them.")}
        </>,
      },
      {
        id: "cookie-necessari",
        title: it ? "Cookie necessari" : "Essential cookies",
        content: <>
          {paragraph(it,
            "Vivarqo utilizza cookie tecnici necessari per fornire le funzioni che richiedi. Un cookie mantiene attivo il tuo accesso all'account, così non devi autenticarti a ogni passaggio. Quando scegli di uscire, il cookie di accesso viene eliminato; in ogni caso, la sessione scade dopo 30 giorni di inattività e non può durare più di 90 giorni dalla sua creazione.",
            "Vivarqo uses essential technical cookies to provide the features you request. One cookie keeps you signed in to your account, so you do not have to authenticate again at every step. When you choose to sign out, the sign-in cookie is deleted. In any case, the session expires after 30 days of inactivity and cannot last longer than 90 days from its creation.")}
          {paragraph(it,
            "Un secondo cookie tecnico contribuisce a proteggere le operazioni che inviano o modificano informazioni, riducendo il rischio di richieste non autorizzate. Questo cookie ha una durata massima di 24 ore.",
            "A second technical cookie helps protect actions that send or change information, reducing the risk of unauthorised requests. This cookie lasts for up to 24 hours.")}
          {paragraph(it,
            "Questi cookie sono sempre attivi perché sono necessari per l'accesso e la sicurezza dell'account. Non vengono utilizzati per mostrarti pubblicità o per seguirti mentre navighi su altri siti.",
            "These cookies are always active because they are needed for account access and security. They are not used to show you advertising or track you while you browse other websites.")}
        </>,
      },
      {
        id: "memoria-dispositivo",
        title: it ? "Informazioni salvate sul dispositivo" : "Information stored on your device",
        content: <>
          {paragraph(it,
            "Il browser può ricordare alcune preferenze per rendere più semplice l'utilizzo di Vivarqo. Per esempio, può memorizzare la presa visione di questa informativa, il completamento della guida iniziale, la visualizzazione della checklist e il piano scelto durante la registrazione. Queste informazioni servono a ricordare le tue scelte e non vengono utilizzate per creare profili pubblicitari o seguirti su altri siti.",
            "Your browser may remember some preferences to make Vivarqo easier to use. For example, it may store that you have read this notice, whether you have completed the introductory guide, how you display the checklist and the plan selected during registration. This information is used to remember your choices and is not used to create advertising profiles or track you on other websites.")}
          {paragraph(it,
            "Per velocizzare il caricamento, il browser può inoltre conservare alcune parti dell'interfaccia e i file necessari a visualizzarla. Questa memoria non contiene i dati privati del tuo account, le schede degli animali, i registri, i documenti o gli allegati. Per consultare e aggiornare i tuoi dati è necessaria una connessione Internet: Vivarqo non consente di modificare i dati dell'account offline e sincronizzarli in un secondo momento.",
            "To make loading faster, your browser may also keep some parts of the interface and the files needed to display it. This stored information does not contain your private account data, animal profiles, records, documents or attachments. An Internet connection is required to view and update your data: Vivarqo does not let you edit account data offline and synchronise those changes later.")}
          {paragraph(it,
            "Le preferenze restano sul dispositivo finché non le modifichi o non cancelli i dati del sito dalle impostazioni del browser. Alcune informazioni temporanee, come il piano scelto durante la registrazione, vengono rimosse quando sono state utilizzate. Cancellare i dati del sito può far ricomparire la guida iniziale o la richiesta di presa visione dell'informativa.",
            "Preferences remain on your device until you change them or clear the site's data in your browser settings. Some temporary information, such as the plan selected during registration, is removed once it has been used. Clearing the site's data may show the introductory guide or this notice acknowledgement again.")}
        </>,
      },
      {
        id: "notifiche-servizi-esterni",
        title: it ? "Notifiche e servizi esterni" : "Notifications and external services",
        content: <>
          {paragraph(it,
            "Le notifiche push sono facoltative e vengono attivate solo se scegli di abilitarle e concedi l'autorizzazione richiesta dal browser. Il browser e il servizio di notifiche del dispositivo gestiscono le informazioni necessarie per consegnare i messaggi. Puoi disattivare le notifiche dalle impostazioni di Vivarqo oppure revocare l'autorizzazione nelle impostazioni del browser o del dispositivo.",
            "Push notifications are optional and are enabled only when you choose to turn them on and grant the permission requested by your browser. Your browser and your device's notification service handle the information needed to deliver messages. You can turn notifications off in Vivarqo settings or revoke permission in your browser or device settings.")}
          {paragraph(it,
            "Quando scegli un piano a pagamento o apri la gestione dell'abbonamento, vieni reindirizzato a una pagina gestita da Stripe. Su quella pagina Stripe può utilizzare cookie e strumenti propri, disciplinati dalla sua informativa. Quando ti trovi sul sito di Stripe, consulta le informazioni pubblicate da quel servizio.",
            "When you choose a paid plan or open subscription management, you are redirected to a page operated by Stripe. Stripe may use its own cookies and tools on that page, as explained in its privacy and cookie information. When you are on Stripe's website, refer to the information published by that service.")}
        </>,
      },
      {
        id: "analisi-pubblicita",
        title: it ? "Analisi e pubblicità" : "Analytics and advertising",
        content: <>
          {paragraph(it,
            "Vivarqo non utilizza pixel pubblicitari né strumenti per creare profili pubblicitari o seguirti su altri siti. Le statistiche opzionali sono gestite da Umami, installato sull'infrastruttura che ospita Vivarqo. Il tracker viene caricato soltanto dopo che hai attivato e salvato la preferenza “Statistiche aggregate (Umami)”; fino ad allora non invia eventi. Puoi revocare la scelta in qualsiasi momento dal pannello delle preferenze cookie. Le statistiche riguardano soltanto le pagine pubbliche del sito e alcuni eventi del percorso di registrazione. Non vengono inviati nome, email, identificativi dell'account, dati del workspace o informazioni sugli animali. Il tracker analytics di Umami non imposta cookie né archivia l'indirizzo IP come campo delle statistiche: lo elabora insieme allo user-agent per generare un identificativo di sessione pseudonimo con rotazione giornaliera. Può ricavare informazioni approssimative su browser, sistema operativo, dispositivo e area geografica. L'indirizzo IP può comunque essere trattato nei log tecnici e di sicurezza del servizio o dell'infrastruttura. Le statistiche sono conservate nel database Umami separato sulla stessa infrastruttura VPS di Vivarqo; nell'installazione self-hosted non è impostata una cancellazione automatica e i dati restano fino alla loro eliminazione manuale. La revoca interrompe la raccolta successiva e non cancella retroattivamente le statistiche già raccolte. Non condividiamo questi dati con piattaforme pubblicitarie.",
            "Vivarqo does not use advertising pixels or tools to create advertising profiles or follow you across other websites. Optional website statistics are handled by Umami, self-hosted on the infrastructure that hosts Vivarqo. The tracker loads only after you enable and save the “Aggregate analytics (Umami)” preference; until then it sends no events. You can withdraw your choice at any time from the cookie preferences panel. Statistics cover only public website pages and selected events in the registration journey. We do not send your name, email address, account identifiers, workspace data or animal information. The Umami analytics tracker does not set cookies or store the IP address as an analytics field: it processes the IP address together with the User-Agent to generate a pseudonymous session identifier that rotates daily. It may derive approximate information about browser, operating system, device and geographic area. The IP address may still be processed in technical and security logs of the service or infrastructure. Statistics are stored in a separate Umami database on the same VPS infrastructure as Vivarqo; the self-hosted installation has no automatic deletion configured, so data remain until manually deleted. Withdrawing consent stops future collection and does not retroactively delete statistics already collected. We do not share these data with advertising platforms.")}
        </>,
      },
      {
        id: "gestione-cookie",
        title: it ? "Come puoi gestire i cookie" : "How to manage cookies",
        content: <>
          {paragraph(it,
            "Puoi consultare, bloccare o cancellare i cookie e le altre informazioni salvate da Vivarqo attraverso le impostazioni del browser che utilizzi. Le modalità cambiano a seconda del browser; in genere trovi queste opzioni nella sezione dedicata a privacy, sicurezza o dati dei siti. Puoi anche cancellare soltanto i dati relativi a Vivarqo, senza eliminare quelli degli altri siti.",
            "You can review, block or delete cookies and other information stored by Vivarqo through your browser settings. The steps vary by browser; these options are usually available in the privacy, security or site-data section. You can also clear only the data associated with Vivarqo without deleting information from other websites.")}
          {paragraph(it,
            "Se cancelli i dati di Vivarqo, potresti dover accedere nuovamente al tuo account e alcune preferenze potrebbero essere ripristinate. Se blocchi i cookie tecnici necessari, l'accesso e alcune funzioni potrebbero non funzionare correttamente.",
            "If you clear Vivarqo's data, you may need to sign in again and some preferences may be reset. If you block essential technical cookies, sign-in and some features may not work correctly.")}
          {paragraph(it,
            "I cookie strettamente necessari sono utilizzati per fornire il servizio che hai richiesto e, nei casi previsti dalla normativa applicabile, non richiedono un consenso separato. Le statistiche Umami sono facoltative: puoi attivarle, rifiutarle o revocarle nel pannello preferenze. La scelta viene memorizzata sul dispositivo. La revoca impedisce nuovi invii dal tracker ma non cancella automaticamente i dati già raccolti.",
            "Strictly necessary cookies are used to provide the service you have requested and, where permitted by applicable law, do not require separate consent. Umami analytics are optional: you can enable, reject or withdraw them in the preferences panel. Your choice is stored on your device. Withdrawal prevents future tracker requests but does not automatically delete data already collected.")}
          <button type="button" className="btn btn-secondary" onClick={openCookiePreferences}>
            {it ? "Gestisci preferenze cookie" : "Manage cookie preferences"}
          </button>
        </>,
      },
      {
        id: "aggiornamenti",
        title: it ? "Aggiornamenti dell'informativa" : "Updates to this notice",
        content: <>
          {paragraph(it,
            "Questa informativa può essere aggiornata quando cambiano le funzionalità di Vivarqo o gli strumenti utilizzati. La versione e la data dell'ultimo aggiornamento sono indicate all'inizio della pagina. In caso di modifiche rilevanti, forniremo un avviso adeguato e, quando necessario, ti chiederemo di esprimere una nuova scelta.",
            "This notice may be updated when Vivarqo's features or the tools it uses change. The version and latest update date are shown at the top of the page. If there are significant changes, we will provide an appropriate notice and, where required, ask you to make a new choice.")}
        </>,
      },
    ],
    terms: [
      {
        id: "gestore-servizio",
        title: it ? "Gestore e servizio" : "Operator and service",
        content: <>
          {paragraph(it,
            "Gestore: il soggetto che opera Vivarqo, la cui identità giuridica, sede geografica, codice fiscale/partita IVA e recapiti devono essere inseriti prima della pubblicazione definitiva. Vivarqo è un software gestionale online per organizzare schede animali, registri di cura, alimentazioni, pesi, mute, attività, riproduzione, inventario, documenti, dati economici, notifiche, collaboratori, importazioni, esportazioni e condivisioni volontarie.",
            "Operator: the person or entity operating Vivarqo. Its legal identity, geographic address, tax/VAT number and contact details must be inserted before final publication. Vivarqo is an online management application for animal profiles, care logs, feeding, weights, sheds, activities, breeding, inventory, documents, financial records, notifications, collaborators, imports, exports and voluntary sharing.")}
          {paragraph(it,
            "Vivarqo è uno strumento organizzativo e di archiviazione. Non fornisce diagnosi, prescrizioni o consulenza veterinaria, certificazioni genealogiche ufficiali, consulenza legale o fiscale, né sostituisce obblighi di registrazione, identificazione, detenzione, benessere o tracciabilità previsti dalla legge.",
            "Vivarqo is an organisational and record-keeping tool. It does not provide veterinary diagnoses, prescriptions or advice, official pedigree certifications, legal or tax advice, and does not replace statutory duties concerning registration, identification, possession, welfare or traceability.")}
        </>,
      },
      {
        id: "account-uso",
        title: it ? "Account e uso consentito" : "Accounts and permitted use",
        content: <>
          {paragraph(it,
            "Per creare un account occorre fornire nome visualizzato, email e password, confermare i Termini e verificare l'indirizzo email. L'utente deve mantenere riservate le credenziali, proteggere i dispositivi, aggiornare i dati e segnalare accessi non autorizzati. Le sessioni possono essere revocate e sono soggette a scadenza.",
            "To create an account, users provide a display name, email and password, accept the Terms and verify the email address. Users must keep credentials confidential, protect devices, keep details current and report unauthorised access. Sessions can be revoked and are subject to expiry.")}
          {paragraph(it,
            "È vietato usare il servizio per attività illecite, violare diritti di terzi, tentare accessi non autorizzati, interferire con sicurezza o disponibilità, caricare malware o contenuti di cui non si dispone dei diritti o delle autorizzazioni necessarie.",
            "Users must not use the service unlawfully, infringe third-party rights, attempt unauthorised access, interfere with security or availability, upload malware or upload content for which they lack the required rights or permissions.")}
        </>,
      },
      {
        id: "piani",
        title: it ? "Piani, prezzi e limiti" : "Plans, prices and limits",
        content: <>
          {paragraph(it,
            "Il piano Free costa 0 euro e, secondo la configurazione predefinita del prodotto, consente fino a 15 animali, 30 documenti attivi e 512 MiB di spazio privato complessivo. Il piano Premium elimina i limiti numerici su animali e documenti, ma mantiene un limite predefinito di 2 GiB di storage privato e consente fino a 2 collaboratori aggiuntivi attivi.",
            "The Free plan costs €0 and, under the product's default configuration, includes up to 15 animals, 30 active documents and 512 MiB of combined private storage. Premium removes animal-count and document-count limits but has a default 2 GiB private-storage allowance and up to 2 additional active collaborators.")}
          {paragraph(it,
            "Il prezzo Premium mensile mostrato nell'applicazione è 4,99 euro, con rinnovo mensile. Il prezzo Premium annuale è 49,99 euro, con rinnovo annuale. La tariffazione è in EUR. Non è previsto un periodo di prova gratuito nel flusso di checkout esaminato. I limiti possono essere modificati per il futuro; le modifiche materiali saranno comunicate prima di incidere sul piano in corso, nei limiti previsti dalla legge.",
            "The monthly Premium price displayed in the application is €4.99, recurring monthly. The annual Premium price is €49.99, recurring yearly. Billing is in EUR. The reviewed checkout flow does not configure a free trial. Limits may be changed prospectively; material changes will be communicated before affecting an ongoing plan, subject to applicable law.")}
          {paragraph(it,
            "Il trattamento IVA e fiscale, l'identità del soggetto che emette eventuali documenti fiscali e il totale finale devono corrispondere alla configurazione effettiva dell'account Stripe e alle informazioni mostrate prima della conferma del pagamento. Non viene dichiarato in questa bozza che i prezzi siano IVA inclusa o esclusa: il gestore deve verificarlo e renderlo esplicito nel checkout e nei documenti fiscali. Per i contratti con consumatori, il prezzo totale per ciascun periodo di fatturazione deve essere mostrato prima dell'ordine comprensivo delle imposte applicabili. La configurazione Stripe e il checkout effettivamente pubblicato devono essere verificati: il repository, da solo, non consente di stabilire se i prezzi indicati includano IVA, quale aliquota sia applicata o quale soggetto emetta il documento fiscale. Fino a tale verifica questa bozza non può essere considerata informazione precontrattuale completa.",
            "VAT and tax treatment, the identity of the party issuing any tax documents and the final total must match the actual Stripe account configuration and the information shown before payment confirmation. This draft does not claim that prices include or exclude VAT: the operator must verify this and make it explicit at checkout and in tax documents. For consumer contracts, the total price for each billing period must be displayed before the order, inclusive of applicable taxes. The actual Stripe configuration and deployed checkout must be checked: the repository alone does not establish whether the listed prices include VAT, which rate applies or which party issues the tax document. Until that verification is complete, this draft cannot be treated as complete pre-contract information.")}
        </>,
      },
      {
        id: "pagamenti",
        title: it ? "Pagamenti, rinnovi e disdetta" : "Payments, renewals and cancellation",
        content: <>
          {paragraph(it,
            "Il pagamento avviene tramite Stripe Checkout. Il metodo di pagamento e i dettagli della carta sono gestiti dal provider, non dal database applicativo. L'abbonamento Premium si rinnova automaticamente alla periodicità scelta fino alla disdetta. Il portale Stripe consente di gestire il metodo di pagamento e di richiedere la cancellazione.",
            "Payments are made through Stripe Checkout. Payment methods and card details are handled by the provider, not the application database. Premium renews automatically at the selected interval until cancelled. The Stripe portal allows customers to manage payment methods and request cancellation.")}
          {paragraph(it,
            "Quando Stripe conferma una cancellazione a fine periodo, il piano resta attivo fino alla data già pagata e poi torna Free. In caso di pagamento scaduto, il backend applica una finestra di tolleranza predefinita di 7 giorni; terminata la finestra, le autorizzazioni Premium possono cessare secondo lo stato sincronizzato con Stripe. La cancellazione dell'account tenta di annullare anche l'abbonamento Stripe prima di eliminare i dati.",
            "When Stripe confirms cancellation at period end, the plan remains active until the paid-through date and then returns to Free. For overdue payments, the backend applies a default 7-day grace period; after that period, Premium entitlements may end according to the status synchronised with Stripe. Account deletion also attempts to cancel the Stripe subscription before erasing data.")}
          {paragraph(it,
            "Non sono previsti costi di attivazione separati nel checkout attualmente esaminato. Eventuali sconti, promozioni o modifiche di prezzo devono essere mostrati in modo chiaro prima dell'acquisto e registrati nella configurazione commerciale.",
            "The reviewed checkout does not configure a separate activation fee. Any discounts, promotions or price changes must be clearly displayed before purchase and recorded in the commercial configuration.")}
        </>,
      },
      {
        id: "recesso",
        title: it ? "Diritto di recesso, rimborsi e conformità" : "Withdrawal, refunds and conformity",
        content: <>
          {paragraph(it,
            "Se l'utente agisce come consumatore e il contratto Premium è concluso a distanza, dispone in via generale di 14 giorni dalla conclusione del contratto per esercitare il recesso, senza dover indicare una motivazione, salvo le eccezioni previste dalla legge. Restano applicabili eventuali termini più favorevoli o diversi imposti dalla normativa vigente. Il modulo tipo di recesso previsto dal Codice del consumo può essere utilizzato, ma non è l'unico mezzo per esprimere in modo inequivocabile la volontà di recedere.",
            "Where the user acts as a consumer and the Premium contract is concluded at a distance, the consumer generally has 14 days from contract conclusion to withdraw without giving a reason, subject to statutory exceptions. Any more favourable or different mandatory rights under applicable law remain unaffected. The model withdrawal form under the Italian Consumer Code may be used, but it is not the only way to make an unequivocal withdrawal declaration.")}
          {paragraph(it,
            "L'avvio del servizio durante il periodo di recesso deve essere trattato separatamente dall'accettazione dei Termini. Quando la legge lo richiede, il consumatore deve formulare una richiesta espressa di iniziare la prestazione prima della scadenza del periodo di recesso. Se poi recede, può essere tenuto a corrispondere l'importo proporzionale alla parte di servizio già fornita, nei casi e alle condizioni previsti dalla legge. L'avvio del servizio o il pagamento, da soli, non comportano la perdita automatica del diritto di recesso. Per i servizi, la perdita del diritto dopo la completa esecuzione richiede i presupposti specifici dell'articolo 59; per il contenuto digitale non fornito su supporto materiale si applicano i distinti presupposti previsti dalla stessa disposizione.",
            "Starting the service during the withdrawal period must be handled separately from accepting the Terms. Where required by law, the consumer must expressly request performance to begin before the withdrawal period expires. If the consumer then withdraws, they may have to pay a proportionate amount for the service already supplied, in the cases and under the conditions provided by law. Starting the service or making payment does not, by itself, automatically remove the right to withdraw. For service contracts, loss of the right after full performance requires the specific conditions in Article 59; digital content supplied on a non-tangible medium is subject to the separate conditions in that provision.")}
          {paragraph(it,
            "Il checkout attualmente esaminato non registra ancora una richiesta separata di avvio anticipato né la relativa evidenza. Fino all'implementazione e alla verifica del flusso, Vivarqo non presume una rinuncia al recesso e non fonda un addebito proporzionale su un consenso che non è stato raccolto. La disdetta dell'abbonamento Premium tramite il portale Stripe impedisce il rinnovo secondo le opzioni effettivamente offerte dal portale; la cancellazione a fine periodo mantiene l'accesso fino alla data già pagata. La disdetta non equivale automaticamente a recesso, risoluzione o richiesta di rimborso. Il servizio digitale è soggetto alla garanzia legale di conformità prevista dal Codice del consumo. Restano disponibili, ricorrendone i presupposti, i rimedi di ripristino della conformità, riduzione del prezzo e risoluzione del contratto, oltre agli altri diritti inderogabili del consumatore. Nessuna clausola limita tali tutele.",
            "The checkout currently reviewed does not yet record a separate request for immediate performance or the related evidence. Until that flow is implemented and verified, Vivarqo does not assume a waiver of withdrawal and does not base a proportional charge on consent that has not been collected. Cancelling Premium through the Stripe portal prevents renewal according to the options actually offered by the portal; cancellation at the end of the billing period preserves access until the paid-through date. Cancellation is not automatically equivalent to withdrawal, termination or a refund request. The digital service is subject to the statutory conformity guarantee under the Italian Consumer Code. Where the legal conditions are met, consumers retain remedies including bringing the service into conformity, a price reduction or termination, together with all other mandatory rights. No clause limits those protections.")}
        </>,
      },
      {
        id: "contenuti",
        title: it ? "Contenuti, proprietà e condivisioni" : "Content, ownership and sharing",
        content: <>
          {paragraph(it,
            "L'utente mantiene i diritti sui dati, documenti e immagini caricati. Concede al gestore una licenza limitata, non esclusiva e non trasferibile a conservare, elaborare, riprodurre tecnicamente e rendere disponibili tali contenuti nella sola misura necessaria a erogare le funzioni richieste, eseguire backup e garantire sicurezza e assistenza. La licenza termina quando i contenuti vengono cancellati, salvo copie di backup o conservazioni imposte dalla legge.",
            "Users retain rights in uploaded data, documents and images. They grant the operator a limited, non-exclusive and non-transferable licence to store, process, technically reproduce and make those materials available only as necessary to provide requested features, perform backups and ensure security and support. The licence ends when content is deleted, subject to backup copies and legally required retention.")}
          {paragraph(it,
            "Documenti e dati del workspace restano privati per impostazione predefinita. Le schede pubbliche sono attivate volontariamente e mostrano soltanto i campi selezionati dall'utente; i link possono essere copiati e diffusi da terzi. Revocare il link impedisce ulteriori accessi tramite Vivarqo, ma non elimina copie o screenshot già ottenuti da altri.",
            "Workspace documents and data are private by default. Public profiles are enabled voluntarily and show only fields selected by the user; links may be copied and redistributed by third parties. Revoking a link prevents further access through Vivarqo but cannot remove copies or screenshots already obtained by others.")}
          {paragraph(it,
            "L'utente dichiara di avere il diritto di caricare e condividere i contenuti e si assume la responsabilità delle autorizzazioni, dell'esattezza dei registri e degli obblighi relativi agli animali e alla propria attività.",
            "Users represent that they are entitled to upload and share the content and remain responsible for permissions, accuracy of records and duties relating to animals and their activities.")}
        </>,
      },
      {
        id: "disponibilita",
        title: it ? "Disponibilità, assistenza ed esportazione" : "Availability, support and export",
        content: <>
          {paragraph(it,
            "Il servizio è una web application accessibile tramite browser e può essere installato come PWA quando il browser e il dispositivo supportano tale funzione. Per autenticazione, consultazione e registrazione dei dati è necessaria una connessione Internet. Il service worker conserva nella cache la shell e alcuni asset statici: non è prevista la modifica offline dei dati privati né una sincronizzazione differita delle operazioni. In assenza di connessione alcune funzioni non sono disponibili. Non viene garantita la compatibilità con ogni browser, sistema operativo o dispositivo; requisiti minimi e versioni supportate devono essere pubblicati dopo una verifica sulla build distribuita. Il servizio può essere soggetto a manutenzioni programmate o urgenti, aggiornamenti, sospensioni di sicurezza e interruzioni dovute a connettività, provider o cause fuori dal controllo del gestore. Non è promesso uno SLA, un uptime percentuale o un tempo di ripristino non espressamente concordato. Restano ferme le garanzie inderogabili previste dalla legge, inclusi gli obblighi di conformità e aggiornamento dei servizi digitali applicabili al caso concreto.",
            "The service is a web application accessed through a browser and may be installed as a PWA where the browser and device support that feature. An Internet connection is required to authenticate, view and record data. The service worker caches the application shell and certain static assets; private data cannot be edited offline and operations are not queued for later synchronisation. Some features are unavailable without a connection. Compatibility with every browser, operating system or device is not guaranteed; minimum requirements and supported versions must be published after testing the deployed build. The service may be subject to scheduled or urgent maintenance, updates, security suspensions and interruptions caused by connectivity, providers or events beyond the operator's control. No SLA, uptime percentage or recovery time is promised unless expressly agreed. Mandatory statutory guarantees remain unaffected, including the conformity and update obligations applicable to digital services in the circumstances concerned.")}
          {paragraph(it,
            "L'utente può esportare i dati tramite le funzioni disponibili nell'applicazione. Gli archivi ZIP generati sono temporanei e, in base al codice attuale, hanno una scadenza di 24 ore. Prima della cancellazione dell'account l'utente dovrebbe generare e scaricare l'esportazione che desidera conservare.",
            "Users may export data through the features available in the application. Generated ZIP archives are temporary and, under the current code, expire after 24 hours. Before deleting an account, users should generate and download any export they wish to retain.")}
        </>,
      },
      {
        id: "cessazione",
        title: it ? "Sospensione, cessazione e cancellazione" : "Suspension, termination and deletion",
        content: <>
          {paragraph(it,
            "Il gestore può limitare o sospendere l'accesso quando necessario per sicurezza, abuso, violazione dei Termini o obbligo di legge, adottando misure proporzionate e comunicando le ragioni quando consentito. L'utente può cessare l'uso del servizio e richiedere la cancellazione dell'account dalle impostazioni. La cancellazione elimina i dati gestionali e i file dai sistemi primari quando il flusso termina correttamente; backup e conservazioni legali seguono i rispettivi tempi.",
            "The operator may restrict or suspend access where necessary for security, abuse, breach of the Terms or legal obligation, using proportionate measures and communicating reasons where permitted. Users may stop using the service and request account deletion through settings. Successful deletion removes workspace data and files from primary systems; backups and legally required retention follow their respective periods.")}
          {paragraph(it,
            "La cancellazione dell'account non annulla automaticamente eventuali obblighi di pagamento già maturati né elimina documenti che il gestore debba conservare per obbligo legale. In caso di problemi con la cancellazione o con il rimborso, l'utente può contattare il servizio di assistenza.",
            "Account deletion does not automatically cancel payment obligations already accrued or erase documents the operator must retain by law. If deletion or refund issues arise, users may contact support.")}
        </>,
      },
      {
        id: "modifiche-legge",
        title: it ? "Modifiche ai Termini e legge applicabile" : "Changes to the Terms and governing law",
        content: <>
          {paragraph(it,
            "La versione e la data dei Termini sono indicate nell'intestazione. Il backend registra la versione e la data accettate al momento della registrazione. Il codice attuale non impone ancora in automatico una nuova accettazione a tutti gli account esistenti quando la versione cambia: prima di rendere efficaci modifiche sostanziali il gestore deve attivare un flusso di comunicazione e, quando necessario, di nuova accettazione. Questa pagina resta quindi una bozza fino a tale decisione.",
            "The version and date of the Terms appear in the heading. The backend records the version and date accepted at registration. The current code does not yet automatically require all existing accounts to re-accept when the version changes: before material changes take effect, the operator must implement notice and, where required, renewed acceptance. This page therefore remains a draft pending that decision.")}
          {paragraph(it,
            "Per il servizio rivolto al mercato italiano si assume, come impostazione preliminare, l'applicazione della legge italiana, fatti salvi i diritti inderogabili dei consumatori e le norme imperative del paese di residenza abituale del consumatore. Foro competente e dati del gestore devono essere verificati in base alla forma giuridica e ai mercati effettivamente serviti; non viene introdotto un foro esclusivo che possa derogare alle tutele inderogabili.",
            "For a service directed to the Italian market, the preliminary assumption is that Italian law applies, without prejudice to mandatory consumer rights and overriding rules of the consumer's habitual-residence country. Jurisdiction and operator details must be checked against the actual legal form and markets served; no exclusive forum is imposed where it would override mandatory protections.")}
        </>,
      },
    ],
    accessibility: [
      {
        id: "stato",
        title: it ? "Stato della dichiarazione" : "Statement status",
        content: <>
          {paragraph(it,
            "Questa dichiarazione descrive gli obiettivi e lo stato delle verifiche di accessibilità di Vivarqo. Il prodotto adotta come obiettivo progettuale WCAG 2.2 livello AA, ma questa pagina non certifica che tutte le schermate, i contenuti e i flussi rispettino integralmente tale livello, EN 301 549 o l'European Accessibility Act.",
            "This statement describes Vivarqo's accessibility objectives and current review status. The product uses WCAG 2.2 Level AA as a design target, but this page does not certify that every screen, content item and workflow fully conforms to that level, EN 301 549 or the European Accessibility Act.")}
          {paragraph(it,
            "Il D.Lgs. 82/2022 attua in Italia la disciplina europea sui requisiti di accessibilità per determinati prodotti e servizi. Gli obblighi si applicano dal 28 giugno 2025 ai servizi rientranti nel campo di applicazione, inclusi i servizi di commercio elettronico rivolti ai consumatori. L'offerta di un abbonamento e la conclusione del contratto tramite un sito o un'app possono rendere necessaria una valutazione specifica dell'applicabilità a Vivarqo. Le microimprese che forniscono servizi sono esentate dagli obblighi del decreto. L'esenzione non può essere presunta dal solo fatto che il gestore sia una persona fisica o una nuova attività: occorre verificare la definizione europea di microimpresa, il numero di addetti, i dati economici e la natura del servizio offerto. Le Linee guida AgID sull'accessibilità dei servizi, versione 1.0 del 4 marzo 2026, costituiscono il riferimento operativo nazionale da considerare nella valutazione. La valutazione di applicabilità per il gestore effettivo di Vivarqo non è deducibile dal repository e resta da completare. Indipendentemente dall'obbligo formale, Vivarqo mantiene l'obiettivo di migliorare l'accessibilità del prodotto.",
            "Italian Legislative Decree 82/2022 implements the European accessibility requirements for certain products and services. The obligations apply from 28 June 2025 to services within scope, including e-commerce services provided to consumers. Offering a subscription and concluding the contract through a website or application may require a specific assessment of whether Vivarqo falls within scope. Micro-enterprises providing services are exempt from the obligations of the decree. The exemption cannot be assumed merely because the operator is an individual or a new business: the EU definition of a micro-enterprise, headcount, financial figures and the nature of the service must be checked. The AgID Guidelines on service accessibility, version 1.0 dated 4 March 2026, are the relevant national operational guidance to consider. Applicability for the actual Vivarqo operator cannot be determined from the repository and remains to be assessed. Regardless of any formal exemption, Vivarqo retains accessibility as a product-design objective.")}
        </>,
      },
      {
        id: "obiettivi",
        title: it ? "Misure e obiettivi tecnici" : "Technical measures and objectives",
        content: <>
          {paragraph(it,
            "Gli obiettivi includono navigazione da tastiera, focus visibile, ordine logico, etichette e messaggi accessibili, contrasto adeguato, controlli con target touch, layout responsive, ridimensionamento del testo e supporto alle tecnologie assistive. Il codice include controlli automatici con axe/Playwright e verifiche su temi chiaro e scuro; questi controlli sono una parte del processo e non sostituiscono la valutazione manuale.",
            "Objectives include keyboard navigation, visible focus, logical order, accessible labels and status messages, adequate contrast, touch targets, responsive layouts, text resizing and assistive-technology support. The code includes automated axe/Playwright checks and light/dark theme checks; these are only part of the process and do not replace manual evaluation.")}
        </>,
      },
      {
        id: "limiti",
        title: it ? "Verifiche effettuate e limitazioni" : "Checks performed and limitations",
        content: <>
          {paragraph(it,
            "La presenza di test automatici nel repository non equivale a un audit completo. Prima di dichiarare una conformità devono essere verificati manualmente i flussi principali, i moduli, i dialoghi, gli errori, il calendario, le tabelle, la navigazione mobile e le pagine pubbliche, oltre all'uso con screen reader e tastiera. Le barriere residue devono essere registrate con priorità e piano di correzione.",
            "The presence of automated tests in the repository is not equivalent to a full audit. Before claiming conformance, the main workflows, forms, dialogs, errors, calendar, tables, mobile navigation and public pages must be manually reviewed, including screen-reader and keyboard use. Remaining barriers must be recorded with priorities and a remediation plan.")}
          {paragraph(it,
            "Non viene dichiarato un livello di conformità già raggiunto né una certificazione indipendente. La dichiarazione sarà aggiornata dopo una verifica effettiva del prodotto distribuito e la valutazione degli obblighi applicabili al gestore.",
            "No achieved conformance level or independent certification is claimed. This statement will be updated after review of the deployed product and assessment of the operator's applicable obligations.")}
        </>,
      },
      {
        id: "segnalazioni",
        title: it ? "Segnalazioni e richiesta di formato accessibile" : "Reporting barriers and requesting accessible formats",
        content: <>
          {paragraph(it,
            "Per segnalare una barriera o chiedere assistenza nell'accesso a una funzione è possibile utilizzare il modulo pubblico del Centro Assistenza. Indica la pagina interessata, l'operazione che stavi tentando, il dispositivo, il browser e, se possibile, la tecnologia assistiva utilizzata. Non inviare password, token o dati riservati nel modulo.",
            "To report an accessibility barrier or request help accessing a feature, use the public Help Center form. Include the affected page, the action you were attempting, your device, browser and, where possible, the assistive technology used. Do not submit passwords, tokens or confidential data through the form.")}
          {paragraph(it,
            "Il gestore deve designare un referente, definire un canale alternativo accessibile e pubblicare un recapito geografico e digitale verificato prima di approvare questa dichiarazione.",
            "The operator must appoint a contact person, define an accessible alternative channel and publish verified geographic and digital contact details before approving this statement.")}
        </>,
      },
    ],
  };

  const contact: Record<DocumentKind, { title: string; text: string }> = {
    privacy: {
      title: it ? "Contatto privacy" : "Privacy contact",
      text: it ? "Per esercitare i diritti o inviare richieste relative ai dati personali:" : "To exercise your rights or submit a personal-data request:",
    },
    cookies: {
      title: it ? "Domande e contatti" : "Questions and contact",
      text: it ? "Per domande su questa informativa o sui cookie utilizzati da Vivarqo, puoi contattare il servizio privacy:" : "For questions about this notice or the cookies used by Vivarqo, you can contact the privacy team:",
    },
    terms: {
      title: it ? "Assistenza e comunicazioni" : "Support and notices",
      text: it ? "Per assistenza utilizza il modulo pubblico del Centro Assistenza. Per richieste privacy:" : "For support, use the public Help Center form. For privacy requests:",
    },
    accessibility: {
      title: it ? "Segnalazioni di accessibilità" : "Accessibility contact",
      text: it ? "Utilizza il modulo pubblico del Centro Assistenza e indica la barriera incontrata:" : "Use the public Help Center form and describe the barrier encountered:",
    },
  };

  const draftNotice = it
    ? "BOZZA COMPLETA PER REVISIONE — I testi sono stati allineati al codice e alla configurazione documentata, ma non sono approvati né pronti per essere considerati definitivi. Restano bloccanti l'identità e la sede del titolare, i recapiti obbligatori, i fornitori e le regioni effettivi, la fiscalità e il prezzo totale comprensivo di imposte, il flusso di richiesta di avvio anticipato del servizio e la funzione online di recesso con conferma e ricevuta richiesta dall'articolo 54-bis del Codice del consumo. Non sono stati inventati dati societari, fiscali, contratti o indirizzi."
    : "COMPLETE REVIEW DRAFT — The text has been aligned with the code and documented configuration, but it has not been approved and must not be treated as final. Publication blockers remain: the controller's identity and address, mandatory contact details, actual providers and processing regions, tax treatment and total price including taxes, the express request for early service performance, and the online withdrawal function with confirmation and receipt required by Article 54-bis of the Italian Consumer Code. No corporate, tax, contractual or address details have been fabricated.";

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

      {kind !== "cookies" && <aside className="legal-draft-notice" role="alert">
        <strong>{it ? "Bozza completa da revisionare" : "Complete draft for review"}</strong>
        <p>{draftNotice}</p>
      </aside>}

      <div className="legal-document-heading">
        <p className="legal-eyebrow">{it ? "VIVARQO · DOCUMENTAZIONE LEGALE" : "VIVARQO · LEGAL DOCUMENTATION"}</p>
        <h1>{title[kind]}</h1>
        <p className="legal-document-description">
          {kind === "cookies"
            ? (it ? "Questa informativa descrive i cookie e gli strumenti simili utilizzati da Vivarqo, le loro finalità e le modalità per gestirli." : "This notice describes the cookies and similar tools used by Vivarqo, why they are used and how to manage them.")
            : (it
              ? "Versione di lavoro basata sulle funzionalità effettivamente presenti nel repository. La pubblicazione definitiva richiede la conferma dei dati indicati nella nota di revisione."
              : "Working version based on features actually present in the repository. Final publication requires confirmation of the items listed in the review notice.")}
        </p>
        <div className="legal-document-meta" aria-label={it ? "Versione del documento" : "Document version"}>
          <span><strong>{it ? "Versione" : "Version"}</strong> {version[kind]}</span>
          <span><strong>{it ? "Aggiornamento" : "Updated"}</strong> {kind === "cookies" ? (it ? "12 dicembre 2026" : "12 December 2026") : "10 dicembre 2026"}</span>
          {kind !== "cookies" && <span><strong>{it ? "Stato" : "Status"}</strong> {it ? "In revisione · non efficace" : "Under review · not effective"}</span>}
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
          <p><PrivacyContact locale={locale} /></p>
        </section>
      </article>

      <footer className="legal-footer">
        <span>Vivarqo · 2026</span>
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
