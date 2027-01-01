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
    privacy: "1.1",
    cookies: "1.2",
    terms: "1.2",
    accessibility: "1.0",
  };

  const sections: Record<DocumentKind, LegalSection[]> = {
    privacy: [
      {
        id: "titolare",
        title: it ? "Titolare del trattamento e contatti" : "Data controller and contact details",
        content: <>
          {paragraph(it,
            "Il titolare del trattamento è Simone Vaira, persona fisica che esercita l’attività con partita IVA 13308020018. Sede legale: Via Varaita 10, 10126 Torino (TO), Italia. PEC: simonevaira@postecertifica.it. Il recapito email per le comunicazioni privacy è pubblicato nel Centro privacy dell’applicazione.",
            "The data controller is Simone Vaira, an individual operating under Italian VAT number 13308020018. Registered address: Via Varaita 10, 10126 Turin (TO), Italy. Certified email (PEC): simonevaira@postecertifica.it. The email contact for privacy communications is displayed in the application's Privacy Center.")}
          <p>{it ? "Email per le comunicazioni privacy: " : "Email for privacy communications: "}<PrivacyContact locale={locale} /></p>
          {paragraph(it,
            "Le richieste relative ai dati personali possono essere inviate alla PEC, al recapito email privacy o tramite il Centro privacy autenticato di Vivarqo.",
            "Requests concerning personal data may be sent to the PEC address, the privacy email address or through Vivarqo's authenticated Privacy Center.")}
        </>,
      },
      {
        id: "ruoli",
        title: it ? "Ruoli privacy" : "Privacy roles",
        content: <>
          {paragraph(it,
            "Simone Vaira opera come titolare autonomo per i dati relativi alla registrazione e gestione degli account Vivarqo, all’autenticazione, alla sicurezza della piattaforma, all’assistenza, alla gestione del servizio e ai rapporti contrattuali e di fatturazione.",
            "Simone Vaira acts as an independent controller for data relating to Vivarqo account registration and management, authentication, platform security, support, service operation and contractual and billing relationships.")}
          {paragraph(it,
            "Quando un cliente utilizza il proprio workspace per registrare informazioni personali riferite a collaboratori, clienti, fornitori o altri interessati, il cliente determina le finalità e i mezzi di tale trattamento e agisce, di regola, come titolare. Vivarqo tratta tali dati per conto del cliente e secondo le sue istruzioni, nei limiti necessari a fornire il servizio. In questi casi i ruoli e gli obblighi sono disciplinati anche dall’accordo sul trattamento dei dati (DPA) applicabile.",
            "When a customer uses a workspace to record personal information about collaborators, customers, suppliers or other individuals, the customer generally determines the purposes and means of that processing and acts as controller. Vivarqo processes those data on the customer's behalf and in accordance with the customer's instructions, to the extent necessary to provide the service. In those cases, the respective roles and obligations are also governed by the applicable Data Processing Agreement (DPA).")}
          {paragraph(it,
            "Il cliente deve disporre di una base giuridica valida, fornire agli interessati le informazioni richieste e inserire soltanto dati che è autorizzato a trattare. La qualificazione dei ruoli dipende dal trattamento concreto e non soltanto dal tipo di account.",
            "The customer must have a valid legal basis, provide individuals with the required information and enter only data it is authorised to process. The allocation of roles depends on the actual processing activity and not merely on the type of account.")}
        </>,
      },
      {
        id: "categorie",
        title: it ? "Categorie di dati personali trattati" : "Categories of personal data processed",
        content: <>
          {paragraph(it,
            "Account e autenticazione: nome visualizzato, indirizzo email, lingua, fuso orario, hash della password, stato di verifica email, versione e data di accettazione dei Termini, token di sessione memorizzati come hash e informazioni tecniche relative alle sessioni. Le password non sono conservate in chiaro: il backend utilizza hashing Argon2id.",
            "Account and authentication: display name, email address, language, time zone, password hash, email-verification status, accepted Terms version and timestamp, session tokens stored as hashes and technical session information. Passwords are not stored in plaintext: the backend uses Argon2id password hashing.")}
          {paragraph(it,
            "Dati del workspace: schede di animali e altri soggetti gestiti, identificativi, specie, morfologia, genealogia, sesso, date, cure, alimentazioni, pesi, mute, informazioni sulla salute degli animali, riproduzione, incubazione, acquari, voliere, inventario, attività, promemoria, note, dati economici e informazioni sui collaboratori. Le informazioni sulla salute degli animali non costituiscono, di per sé, dati relativi alla salute di una persona.",
            "Workspace data: animal and managed-subject profiles, identifiers, species, morphology, lineage, sex, dates, care, feeding, weights, sheds, animal-health information, breeding, incubation, aquariums, aviaries, inventory, activities, reminders, notes, financial entries and collaborator information. Animal-health information is not, in itself, human health data.")}
          {paragraph(it,
            "Documenti e media: file PDF e immagini JPEG, PNG e WebP, fotografie, nome originale, dimensione, categoria, note, scadenze e metadati di archiviazione. I file privati sono conservati nello spazio di archiviazione associato al server IONOS; il database contiene i relativi riferimenti e metadati.",
            "Documents and media: PDF files and JPEG, PNG and WebP images, photographs, original filenames, file sizes, categories, notes, expiry dates and storage metadata. Private files are stored in the storage space associated with the IONOS server; the database contains the related references and metadata.")}
          {paragraph(it,
            "Condivisioni pubbliche: quando l’utente attiva un collegamento pubblico a una scheda animale, il sistema può rendere visibili, secondo i campi selezionati dall’utente, nome, specie, morfologia, sesso, data di nascita, fotografia e descrizione. La pagina è accessibile a chiunque disponga del collegamento e la condivisione può essere revocata dall’utente.",
            "Public sharing: when a user enables a public link to an animal profile, the system may display, according to the fields selected by the user, the animal's name, species, morph, sex, date of birth, photograph and description. The page is accessible to anyone who has the link, and the user can revoke the share.")}
          {paragraph(it,
            "Pagamenti, acquisti e assistenza: identificativi cliente e abbonamento Stripe, piano, stato e periodo di fatturazione; per gli acquisti una tantum dei modelli QR, identificativo del modello, importo e valuta, identificativi della sessione Checkout e del PaymentIntent Stripe, stato dell'operazione (inclusi pagamento in attesa, completato, scaduto, fallito, rimborsato o contestato), date degli eventi e riferimenti necessari a gestire rimborsi e contestazioni. Sono inoltre trattati l'indirizzo email e i dati minimi inclusi nelle comunicazioni di conferma dell'acquisto. Rientrano in questa categoria anche nome, email, categoria e contenuto dei messaggi inviati attraverso i moduli di assistenza, nonché richieste privacy, stato della pratica e cronologia delle comunicazioni. I dati completi della carta sono gestiti dal checkout del fornitore di pagamento e non sono memorizzati nel database applicativo.",
            "Payments, purchases and support: Stripe customer and subscription identifiers, plan, status and billing period; for one-time QR layout purchases, the layout identifier, amount and currency, Stripe Checkout Session and PaymentIntent identifiers, transaction status (including pending, paid, expired, failed, refunded or disputed), event dates and references needed to handle refunds and disputes. The email address and the minimum information included in purchase-confirmation communications are also processed. This category also includes names, email addresses, categories and message contents submitted through support forms, as well as privacy requests, case status and communication history. Full card details are handled by the payment provider's checkout and are not stored in the application database.")}
          {paragraph(it,
            "Accettazioni e dichiarazioni contrattuali dei consumatori: versione, fonte e data/ora di accettazione dei Termini; per gli acquisti QR, modello e acquisto collegato, eventuale dichiarazione separata di richiesta di fornitura immediata e riconoscimento della perdita del recesso, testo esatto/versione e data/ora; per il recesso online, tipo e riferimento del contratto, descrizione e data di conclusione, nome dichiarato, email verificata, testo della dichiarazione, data/ora server, stato della pratica e riferimenti della ricevuta e delle comunicazioni al gestore. La dichiarazione relativa alla fornitura immediata è una dichiarazione prevista dalla disciplina dei consumatori, non il consenso GDPR alle statistiche o al marketing.",
            "Consumer contract acceptances and declarations: the version, source and date/time of Terms acceptance; for QR purchases, the linked layout and purchase, any separate request for immediate supply and acknowledgement of loss of withdrawal rights, its exact text/version and timestamp; for online withdrawal, the contract type and reference, description and conclusion date, declared name, verified email, declaration text, server timestamp, case status and receipt/operator communication references. The immediate-supply declaration is a consumer-law declaration, not GDPR consent for analytics or marketing.")}
          {paragraph(it,
            "Notifiche e dati tecnici: endpoint delle notifiche push, chiavi tecniche necessarie alla consegna cifrata, preferenze, categorie e tentativi di consegna; user-agent, informazioni sul browser e dispositivo, timestamp, identificativi di richiesta, eventi di sicurezza e dati diagnostici. Gli indirizzi IP possono essere trattati nei log tecnici dell’infrastruttura; nelle sessioni applicative il valore utilizzato è sottoposto a HMAC.",
            "Notifications and technical data: push-notification endpoints, technical keys required for encrypted delivery, preferences, categories and delivery attempts; User-Agent, browser and device information, timestamps, request identifiers, security events and diagnostic data. IP addresses may be processed in infrastructure logs; in application session records, the value used is HMAC-hashed.")}
          {paragraph(it,
            "Statistiche facoltative: se l’utente presta il consenso, Umami riceve dati relativi alle sole pagine pubbliche autorizzate, titolo della pagina, referrer limitato all’origine (e al percorso per collegamenti interni), parametri UTM ammessi ed eventi selezionati del percorso di registrazione con il solo piano scelto. L’indirizzo IP e lo User-Agent sono elaborati per generare un identificativo pseudonimo con rotazione giornaliera. Non vengono inviati nome, email, identificativo account, dati del workspace o informazioni sugli animali.",
            "Optional analytics: if the user gives consent, Umami receives information about approved public pages only, page title, referrer limited to the origin (and path for internal links), approved UTM parameters and selected registration events containing only the selected plan. The IP address and User-Agent are processed to generate a pseudonymous identifier that rotates daily. Name, email, account identifier, workspace data and animal information are not sent.")}
        </>,
      },
      {
        id: "finalita-basi",
        title: it ? "Finalità del trattamento e basi giuridiche" : "Purposes and legal bases",
        content: <>
          {paragraph(it,
            "Erogazione del servizio e gestione dell’account: registrazione, verifica dell’indirizzo email, autenticazione, sessioni, workspace, gestione dei collaboratori, importazioni, esportazioni, documenti, fotografie, promemoria e preferenze. Base giuridica: esecuzione del contratto o misure precontrattuali richieste dall’interessato, ai sensi dell’art. 6, par. 1, lett. b), GDPR.",
            "Service delivery and account management: registration, email verification, authentication, sessions, workspaces, collaborator management, imports, exports, documents, photographs, reminders and preferences. Legal basis: performance of a contract or steps taken at the individual's request prior to entering into a contract, under Article 6(1)(b) GDPR.")}
          {paragraph(it,
            "Pagamenti, abbonamenti e acquisti una tantum dei modelli QR: gestione dell'ordine, verifica del pagamento e sblocco del modello per l'account. Base giuridica: esecuzione del contratto, art. 6, par. 1, lett. b), GDPR. Gli adempimenti amministrativi, fiscali e contabili si basano sull'obbligo legale, art. 6, par. 1, lett. c), GDPR.",
            "Payments, subscriptions and one-time QR layout purchases: order handling, payment verification and unlocking the layout for the account. Legal basis: performance of a contract, Article 6(1)(b) GDPR. Administrative, tax and accounting obligations rely on the legal-obligation basis under Article 6(1)(c) GDPR.")}
          {paragraph(it,
            "Gestione delle dichiarazioni online di recesso e delle prove di accettazione/fornitura digitale: ricezione della dichiarazione, conservazione della prova e invio della ricevuta su supporto durevole. Base giuridica: esecuzione del contratto, art. 6, par. 1, lett. b); obbligo legale, art. 6, par. 1, lett. c), e tutela dei diritti, art. 6, par. 1, lett. f), quando applicabili e nei limiti necessari. La dichiarazione di avvio anticipato prevista dal Codice del consumo non è il consenso GDPR per le statistiche.",
            "Online withdrawal declarations and digital-supply/Terms acceptance evidence: receiving the declaration, retaining evidence and sending the receipt on a durable medium. Legal basis: performance of a contract, Article 6(1)(b); legal obligation, Article 6(1)(c), and establishment/exercise/defence of legal claims, Article 6(1)(f), where applicable and limited to what is necessary. The consumer-law immediate-supply declaration is not GDPR consent for analytics.")}
          {paragraph(it,
            "Prevenzione e gestione delle frodi, delle contestazioni di pagamento e tutela dei diritti: trattamento dei riferimenti transazionali e degli eventi di pagamento nella misura necessaria. Base giuridica: legittimo interesse del titolare, art. 6, par. 1, lett. f), GDPR, previo bilanciamento con i diritti degli interessati.",
            "Fraud prevention, payment-dispute handling and protection of legal claims: processing of transaction references and payment events to the extent necessary. Legal basis: the controller's legitimate interests under Article 6(1)(f) GDPR, subject to balancing against individuals' rights.")}
          {paragraph(it,
            "Sicurezza, prevenzione degli abusi, protezione degli account, rate limiting, gestione degli incidenti e continuità del servizio. Base giuridica: legittimo interesse del titolare a proteggere la piattaforma, gli utenti e i propri sistemi, ai sensi dell’art. 6, par. 1, lett. f), GDPR, nel rispetto del bilanciamento con i diritti e le libertà degli interessati.",
            "Security, abuse prevention, account protection, rate limiting, incident management and service continuity. Legal basis: the controller's legitimate interest in protecting the platform, users and its systems, under Article 6(1)(f) GDPR, subject to balancing against the rights and freedoms of individuals.")}
          {paragraph(it,
            "Assistenza e gestione delle richieste privacy: ricezione, classificazione, risposta e tracciamento delle richieste, nonché gestione delle comunicazioni con gli utenti. La base giuridica è, secondo il caso, l’esecuzione del contratto, l’adempimento di obblighi di legge o il legittimo interesse a gestire e documentare le richieste.",
            "Support and privacy requests: receipt, classification, response and tracking of requests, and management of communications with users. Depending on the case, the legal basis is contract performance, compliance with legal obligations or the legitimate interest in handling and documenting requests.")}
          {paragraph(it,
            "Notifiche push: invio dei promemoria richiesti dall’utente, secondo le preferenze, le categorie abilitate e gli orari di silenzio impostati. La funzione è attivata dall’utente e richiede anche il consenso tecnico del browser o del dispositivo alla ricezione delle notifiche.",
            "Push notifications: delivery of reminders requested by the user, according to selected preferences, enabled categories and quiet hours. The feature is enabled by the user and also requires the browser or device's technical permission to receive notifications.")}
          {paragraph(it,
            "Statistiche aggregate delle pagine pubbliche tramite Umami: misurazione delle visite e degli eventi selezionati del percorso di registrazione. Base giuridica: consenso facoltativo e revocabile, ai sensi dell’art. 6, par. 1, lett. a), GDPR. Il tracker non viene caricato prima della scelta positiva dell’utente.",
            "Aggregate analytics on public pages through Umami: measurement of visits and selected registration-funnel events. Legal basis: optional and withdrawable consent under Article 6(1)(a) GDPR. The tracker is not loaded before the user makes an affirmative choice.")}
          {paragraph(it,
            "Non sono configurati newsletter, pubblicità comportamentale o profilazione commerciale. Vivarqo non adotta decisioni basate esclusivamente su trattamenti automatizzati che producano effetti giuridici o incidano analogamente in modo significativo sugli utenti.",
            "Newsletters, behavioural advertising and commercial profiling are not configured. Vivarqo does not make decisions based solely on automated processing that produce legal effects or similarly significantly affect users.")}
        </>,
      },
      {
        id: "conferimento",
        title: it ? "Conferimento dei dati" : "Provision of personal data",
        content: <>
          {paragraph(it,
            "I dati identificativi e di contatto necessari alla registrazione e all’accesso sono indispensabili per creare e utilizzare un account. I dati richiesti per una singola funzione sono necessari per erogare quella funzione. Il mancato conferimento dei dati obbligatori può impedire la registrazione, l’esecuzione del contratto o l’utilizzo della funzione richiesta; i campi facoltativi possono essere lasciati vuoti.",
            "Identity and contact data required for registration and access are necessary to create and use an account. Data requested for a specific feature are necessary to provide that feature. Failure to provide mandatory data may prevent registration, performance of the contract or use of the requested feature; optional fields may be left blank.")}
          {paragraph(it,
            "L’utente deve inserire soltanto dati che è autorizzato a trattare e deve evitare di inserire nei campi liberi dati sanitari riferiti a persone, categorie particolari di dati o informazioni di terzi non necessarie.",
            "Users must enter only data they are authorised to process and should avoid entering human health data, special categories of personal data or unnecessary third-party information in free-text fields.")}
        </>,
      },
      {
        id: "condivisione",
        title: it ? "Condivisione pubblica delle schede" : "Public sharing of profiles",
        content: <>
          {paragraph(it,
            "La funzione di condivisione consente all’utente di generare un collegamento pubblico a una scheda animale e di scegliere quali campi mostrare. Chiunque possieda il collegamento può consultare i dati selezionati senza autenticarsi. Le pagine condivise sono contrassegnate per non essere indicizzate dai motori di ricerca, ma tale impostazione non garantisce riservatezza né impedisce a chi riceve il collegamento di copiarlo o inoltrarlo.",
            "The sharing feature allows users to create a public link to an animal profile and choose which fields to display. Anyone with the link can view the selected data without signing in. Shared pages are marked not to be indexed by search engines, but this setting does not guarantee confidentiality or prevent recipients from copying or forwarding the link.")}
          {paragraph(it,
            "L’utente che attiva la condivisione è responsabile della scelta dei dati pubblicati e deve verificare di avere titolo e base giuridica per renderli accessibili. Può disattivare il collegamento dalle funzioni di gestione delle condivisioni. Il collegamento può essere rappresentato anche da un codice QR stampato su un'etichetta: chiunque scansioni il codice può raggiungere la stessa pagina pubblica e consultare i campi abilitati dall'utente. La stampa e la distribuzione fisica dell'etichetta non rendono privata la condivisione.",
            "The user who enables sharing is responsible for selecting the published data and must ensure that they are entitled and have a legal basis to make those data accessible. The link can be disabled through the sharing-management features. The link may also be represented by a QR code printed on a label: anyone scanning that code can reach the same public page and view the fields enabled by the user. Printing and physically distributing the label do not make the share private.")}
        </>,
      },
      {
        id: "destinatari",
        title: it ? "Destinatari e fornitori di servizi" : "Recipients and service providers",
        content: <>
          {paragraph(it,
            "Il fornitore dell’infrastruttura VPS e dell’hosting applicativo è IONOS SE. Sull’infrastruttura IONOS sono ospitati i container applicativi, il database PostgreSQL, i file privati, il servizio Umami e i backup Restic configurati. La località fisica del server dipende dal datacenter associato al servizio IONOS acquistato dal titolare.",
            "The VPS infrastructure and application hosting provider is IONOS SE. Application containers, the PostgreSQL database, private files, the Umami service and configured Restic backups are hosted on IONOS infrastructure. The physical server location depends on the data centre associated with the IONOS service purchased by the controller.")}
          {paragraph(it,
            "Per gli abbonamenti e per gli acquisti una tantum dei modelli QR Vivarqo utilizza Stripe Checkout; per la gestione degli abbonamenti è disponibile anche il portale Stripe. Stripe riceve i dati necessari alla sessione di pagamento, alla verifica dell'incasso e, se abilitati, alla gestione di ricevute, rimborsi e contestazioni. I dati inseriti nella procedura ospitata da Stripe sono trattati secondo le informative e le condizioni di quel servizio. Il ruolo privacy di Stripe può variare in base alla specifica operazione e alle finalità perseguite.",
            "For subscriptions and one-time QR layout purchases, Vivarqo uses Stripe Checkout; the Stripe portal is also available for subscription management. Stripe receives the data needed to create the payment session, verify payment and, where enabled, handle receipts, refunds and disputes. Data entered into the Stripe-hosted flow are processed under that service's notices and terms. Stripe's privacy role may vary according to the specific operation and purposes involved.")}
          {paragraph(it,
            "Le email transazionali (ad esempio verifica dell’indirizzo email, recupero dell’accesso e comunicazioni di servizio) sono inviate tramite il provider configurato per l’infrastruttura Vivarqo: Brevo nella configurazione predefinita del deployment; il software supporta anche Resend se selezionato. Il provider riceve i dati necessari all’invio, quali indirizzo email, mittente, oggetto e contenuto del messaggio.",
            "Transactional emails (such as email verification, account recovery and service communications) are sent through the provider configured for Vivarqo: Brevo in the deployment's default configuration; the software also supports Resend if selected. The provider receives the data needed to send the message, such as email address, sender, subject and message content.")}
          {paragraph(it,
            "Le notifiche push sono recapitate attraverso i servizi push associati al browser e al sistema operativo scelti dall’utente. Tali servizi possono ricevere l’endpoint del dispositivo e il payload cifrato necessario alla consegna. I messaggi push generati dall’applicazione non includono nomi degli animali, titoli personalizzati o dettagli sanitari.",
            "Push notifications are delivered through the push services associated with the browser and operating system selected by the user. Those services may receive the device endpoint and encrypted payload required for delivery. Application-generated push messages do not include animal names, custom titles or health details.")}
          {paragraph(it,
            "Le statistiche Umami sono ospitate autonomamente sull’infrastruttura IONOS e utilizzano un database PostgreSQL separato: non è previsto un fornitore esterno di analytics SaaS. L’accesso ai dati è limitato alle persone autorizzate e ai fornitori che ne abbiano necessità per l’erogazione dei servizi.",
            "Umami analytics are self-hosted on IONOS infrastructure and use a separate PostgreSQL database; no external analytics SaaS provider is configured. Access to data is limited to authorised personnel and providers that need it to deliver the services.")}
        </>,
      },
      {
        id: "trasferimenti",
        title: it ? "Luogo del trattamento e trasferimenti internazionali" : "Processing locations and international transfers",
        content: <>
          {paragraph(it,
            "I dati applicativi, i database, i file privati e i backup sono conservati sull’infrastruttura IONOS nella località associata al server selezionato dal titolare nel proprio account IONOS. La località fisica e l’eventuale accesso tecnico da altre sedi dipendono dal prodotto, dal datacenter e dalle condizioni contrattuali effettivamente attivati.",
            "Application data, databases, private files and backups are stored on IONOS infrastructure in the location associated with the server selected by the controller in its IONOS account. The physical location and any technical access from other locations depend on the product, data centre and contractual terms actually enabled.")}
          {paragraph(it,
            "Stripe, il provider email eventualmente configurato e i servizi push del browser trattano i dati secondo le rispettive condizioni, informative e localizzazioni. In relazione a tali servizi possono verificarsi trattamenti o trasferimenti al di fuori dello Spazio economico europeo. Quando richiesto dal GDPR, tali trasferimenti sono effettuati sulla base di una decisione di adeguatezza oppure di garanzie appropriate, incluse le clausole contrattuali tipo e le eventuali misure supplementari applicabili.",
            "Stripe, the configured email provider and browser push services process data under their respective terms, privacy notices and locations. Processing or transfers outside the European Economic Area may occur in connection with those services. Where required by the GDPR, such transfers are based on an adequacy decision or appropriate safeguards, including standard contractual clauses and any applicable supplementary measures.")}
        </>,
      },
      {
        id: "conservazione",
        title: it ? "Tempi di conservazione" : "Retention periods",
        content: <>
          {paragraph(it,
            "I dati del workspace, i documenti e le fotografie sono conservati per la durata dell’account e secondo le operazioni richieste dall’utente, fatti salvi gli obblighi di legge e i dati necessari alla tutela dei diritti.",
            "Workspace data, documents and photographs are retained for the duration of the account and according to the operations requested by the user, subject to legal obligations and data needed to protect rights.")}
          {paragraph(it,
            "Le sessioni applicative scadono dopo 30 giorni di inattività e hanno un limite assoluto di 90 giorni. I token di verifica email scadono dopo 24 ore; i token di reset password dopo 60 minuti. I cookie CSRF hanno durata di 24 ore. I token scaduti o consumati e le sessioni scadute sono rimossi dal worker di manutenzione.",
            "Application sessions expire after 30 days of inactivity and have an absolute limit of 90 days. Email-verification tokens expire after 24 hours; password-reset tokens expire after 60 minutes. CSRF cookies last 24 hours. Expired or consumed tokens and expired sessions are removed by the maintenance worker.")}
          {paragraph(it,
            "Le esportazioni ZIP sono disponibili per 24 ore; alla scadenza il worker rimuove il file privato e il relativo record. Le importazioni e le relative anteprime/report sono eliminati dopo la scadenza registrata nel job; il periodo dipende dal tipo di importazione e dalla funzione utilizzata.",
            "ZIP exports are available for 24 hours; after expiry, the worker removes the private file and its record. Imports and their previews/reports are deleted after the expiry recorded on the job; the period depends on the type of import and feature used.")}
          {paragraph(it,
            "I tentativi di consegna delle notifiche push completati, falliti o non più validi sono conservati per 90 giorni e poi eliminati automaticamente. Le iscrizioni push restano associate all’account finché l’utente non le disattiva, rimuove il dispositivo o l’endpoint risulta non valido.",
            "Completed, failed or obsolete push-delivery attempts are retained for 90 days and then automatically deleted. Push subscriptions remain linked to the account until the user disables them, removes the device or the endpoint becomes invalid.")}
          {paragraph(it,
            "Le statistiche Umami sono soggette a una procedura di pulizia programmata con periodo configurato di 365 giorni. Il relativo dump è conservato in uno snapshot Restic analytics separato, mantenendo l’ultimo snapshot verificato; in caso di errore della pulizia o della creazione del nuovo backup, l’ultimo snapshot valido può contenere temporaneamente dati più vecchi.",
            "Umami analytics are subject to a scheduled cleanup procedure configured for a 365-day retention period. The related dump is stored in a separate Restic analytics snapshot, retaining the latest verified snapshot; if cleanup or creation of a new backup fails, the last valid snapshot may temporarily contain older data.")}
          {paragraph(it,
            "I backup applicativi Restic sono configurati con una retention di 7 snapshot giornalieri, 5 settimanali e 12 mensili. Sono cifrati e conservati sullo stesso server IONOS, nello stesso filesystem della VPS: non costituiscono una copia off-site. I dati cancellati dai sistemi principali possono rimanere nelle copie di backup fino alla scadenza o sostituzione degli snapshot.",
            "Application Restic backups are configured with retention of 7 daily, 5 weekly and 12 monthly snapshots. They are encrypted and stored on the same IONOS server and VPS filesystem; they are not an off-site copy. Data deleted from primary systems may remain in backup copies until the snapshots expire or are replaced.")}
          {paragraph(it,
            "Le richieste privacy e la relativa cronologia sono conservate per il tempo necessario alla loro gestione, alla dimostrazione delle attività svolte e alla tutela dei diritti del titolare e degli interessati. I record degli acquisti QR, inclusi modello, importo, valuta, stato e riferimenti Stripe, restano attualmente associati al record utente pseudonimizzato anche dopo la cancellazione dell'account; non è configurata una scadenza automatica specifica per tali record. Il periodo di conservazione e la minimizzazione dei riferimenti tecnici devono essere definiti e implementati. I log tecnici e di sicurezza sono conservati secondo le esigenze di sicurezza, diagnosi e continuità del servizio e le impostazioni di rotazione dell’infrastruttura. I dati contabili e fiscali sono conservati per i periodi previsti dalla normativa applicabile.",
            "Le richieste privacy e la relativa cronologia sono conservate per il tempo necessario alla loro gestione, alla dimostrazione delle attività svolte e alla tutela dei diritti. Le evidenze commerciali e contrattuali (acquisti QR, accettazioni dei Termini, dichiarazioni di recesso e contratti Premium) sono conservate in forma minimizzata durante il rapporto. Quando l'account viene cancellato, tali evidenze sono scollegate dall'account e dal tombstone; per gli acquisti QR vengono rimossi anche URL temporanei di Checkout e percorsi di ritorno. Il codice applica una scadenza tecnica di dieci anni dalla cancellazione dell'account e il worker elimina i record scollegati alla scadenza. Le dichiarazioni di recesso in stato `received` o `processing` e i relativi contratti QR/Premium restano conservati oltre la scadenza finché la pratica non passa a uno stato terminale. Tale durata tecnica deve essere verificata rispetto agli obblighi contabili, fiscali e di tutela dei diritti effettivamente applicabili; non significa che ogni identificativo tecnico Stripe debba essere conservato per dieci anni. Il tombstone pseudonimizzato non ha ancora una scadenza automatica documentata. I log tecnici e di sicurezza sono conservati secondo le esigenze di sicurezza, diagnosi e continuità del servizio e le impostazioni di rotazione dell'infrastruttura. I dati contabili e fiscali sono conservati per i periodi previsti dalla normativa applicabile.")}
        </>,
      },
      {
        id: "diritti",
        title: it ? "Diritti degli interessati" : "Data-subject rights",
        content: <>
          {paragraph(it,
            "Nei limiti e alle condizioni previste dal GDPR, l’interessato può chiedere accesso ai dati personali, rettifica, cancellazione, limitazione del trattamento e portabilità, e può opporsi ai trattamenti basati sul legittimo interesse. Quando il trattamento si basa sul consenso, l’interessato può revocarlo in qualsiasi momento, senza pregiudicare la liceità del trattamento effettuato prima della revoca.",
            "Subject to the conditions and limits set out in the GDPR, individuals may request access to their personal data, rectification, erasure, restriction of processing and data portability, and may object to processing based on legitimate interests. Where processing is based on consent, individuals may withdraw it at any time without affecting the lawfulness of processing before withdrawal.")}
          {paragraph(it,
            "Le richieste possono essere inviate alla PEC simonevaira@postecertifica.it, al recapito email privacy indicato nella pagina o tramite il Centro privacy autenticato di Vivarqo. Il titolare risponde senza ingiustificato ritardo e, di regola, entro un mese dal ricevimento. In casi complessi o per il numero delle richieste, il termine può essere prorogato di ulteriori due mesi, informando l’interessato entro il primo mese e indicando i motivi della proroga.",
            "Requests may be sent to the certified email address (PEC) simonevaira@postecertifica.it, to the privacy email address shown on this page or through Vivarqo's authenticated Privacy Center. The controller responds without undue delay and normally within one month of receipt. In complex cases or where there are numerous requests, the period may be extended by a further two months; the individual will be informed within the first month and given the reasons for the extension.")}
          {paragraph(it,
            "Il titolare può chiedere informazioni aggiuntive strettamente necessarie a verificare l’identità del richiedente, quando sussistono ragionevoli dubbi. L’interessato ha inoltre diritto di proporre reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it) o all’autorità di controllo competente.",
            "Where there are reasonable doubts, the controller may request additional information strictly necessary to verify the identity of the requester. Individuals also have the right to lodge a complaint with the Italian Data Protection Authority (www.garanteprivacy.it) or the competent supervisory authority.")}
        </>,
      },
      {
        id: "cancellazione",
        title: it ? "Cancellazione dell’account e dei dati" : "Account and data deletion",
        content: <>
          {paragraph(it,
            "La cancellazione dell’account richiede l’autenticazione con la password corrente e una conferma esplicita. Il backend tenta prima di annullare l’abbonamento Stripe; se il provider non conferma l’annullamento, la procedura viene interrotta. La procedura rimuove quindi i file privati e i principali record gestionali, le sessioni, i token, le notifiche, le iscrizioni push e i riferimenti ai documenti. Le righe di acquisto dei modelli QR non vengono eliminate da questo flusso: restano associate al record utente pseudonimizzato per mantenere lo storico transazionale e i riferimenti necessari alla gestione dei pagamenti; non hanno attualmente una scadenza automatica specifica.",
            "Account deletion requires authentication with the current password and explicit confirmation. The backend first attempts to cancel the Stripe subscription; if the provider does not confirm cancellation, the procedure is stopped. The procedure then removes private files and the main management records, sessions, tokens, notifications, push subscriptions and document references. QR layout purchase rows are not removed by this flow: they remain associated with the pseudonymised user record to preserve transaction history and the references needed for payment handling; no specific automatic expiry is currently configured for them.")}
          {paragraph(it,
            "Al termine, il record dell’account viene sostituito con un identificativo tecnico pseudonimizzato. Se la cancellazione dei file o l’annullamento dell’abbonamento non riescono, la procedura non è considerata completata e deve essere ripetuta o gestita tramite assistenza.",
            "At the end of the procedure, the account record is replaced with a pseudonymised technical identifier. If file deletion or subscription cancellation fails, the procedure is not considered complete and must be retried or handled through support.")}
          {paragraph(it,
            "La cancellazione dai sistemi principali non modifica immediatamente i backup già creati né gli archivi autonomi dei fornitori. Le copie di backup seguono i termini di conservazione indicati sopra; i dati che devono essere mantenuti per obblighi fiscali, contabili o per la tutela di diritti possono essere conservati per il periodo strettamente necessario.",
            "Deletion from primary systems does not immediately modify existing backups or independent provider archives. Backup copies follow the retention periods stated above; data that must be retained for tax, accounting or legal-claim purposes may be kept for the strictly necessary period.")}
        </>,
      },
      {
        id: "sicurezza",
        title: it ? "Sicurezza del trattamento" : "Security of processing",
        content: <>
          {paragraph(it,
            "Il servizio applica misure tecniche e organizzative coerenti con la natura dei dati e i rischi del trattamento. Tra le misure implementate nel software rientrano hashing Argon2id delle password, memorizzazione hash dei token, cookie di sessione HttpOnly e Secure in produzione, protezione CSRF, controlli di autorizzazione, limitazione delle richieste, validazione dei file caricati e accesso autenticato ai documenti privati.",
            "The service applies technical and organisational measures appropriate to the nature of the data and the risks of processing. Measures implemented in the software include Argon2id password hashing, hashed token storage, HttpOnly and Secure session cookies in production, CSRF protection, authorisation checks, request rate limiting, uploaded-file validation and authenticated access to private documents.")}
          {paragraph(it,
            "I backup Restic sono cifrati. Tale cifratura riguarda le copie di backup e non implica automaticamente che il disco o i volumi del server in esercizio siano cifrati. L’accesso all’infrastruttura e ai dati è limitato ai soggetti autorizzati.",
            "Restic backups are encrypted. This encryption applies to backup copies and does not automatically mean that the live server disk or volumes are encrypted. Access to infrastructure and data is restricted to authorised persons.")}
        </>,
      },
      {
        id: "minori-aggiornamenti",
        title: it ? "Minori e aggiornamenti dell’informativa" : "Children and updates to this notice",
        content: <>
          {paragraph(it,
            "Vivarqo è un servizio gestionale destinato a persone in grado di assumere validamente gli obblighi contrattuali connessi all’utilizzo del servizio e non è progettato specificamente per i minori. Le persone che non hanno la capacità richiesta devono utilizzare il servizio soltanto con l’assistenza o l’autorizzazione del proprio rappresentante legale, quando prevista.",
            "Vivarqo is a management service intended for people able to validly enter into the contractual obligations associated with its use and is not specifically designed for children. Persons who lack the required legal capacity may use the service only with the assistance or authorisation of their legal representative, where required.")}
          {paragraph(it,
            "Questa informativa può essere aggiornata quando cambiano le funzionalità, i trattamenti o i fornitori utilizzati. La versione e la data di aggiornamento sono indicate all’inizio della pagina. In caso di modifiche sostanziali, gli utenti saranno informati con modalità adeguate e, quando necessario, sarà richiesto un nuovo consenso.",
            "This notice may be updated when features, processing activities or service providers change. The version and update date are shown at the beginning of the page. Users will be informed of material changes through appropriate means and, where required, renewed consent will be requested.")}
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
            "Quando acquisti un modello QR a pagamento, scegli un piano Premium o apri la gestione dell'abbonamento, vieni reindirizzato a una pagina gestita da Stripe. Su quella pagina Stripe può utilizzare cookie e strumenti propri, disciplinati dalla sua informativa. Quando ti trovi sul sito di Stripe, consulta le informazioni pubblicate da quel servizio.",
            "When you purchase a paid QR layout, choose a Premium plan or open subscription management, you are redirected to a page operated by Stripe. Stripe may use its own cookies and tools on that page, as explained in its privacy and cookie information. When you are on Stripe's website, refer to the information published by that service.")}
        </>,
      },
      {
        id: "analisi-pubblicita",
        title: it ? "Analisi e pubblicità" : "Analytics and advertising",
        content: <>
          {paragraph(it,
            "Vivarqo non utilizza pixel pubblicitari né strumenti per creare profili pubblicitari o seguirti su altri siti. Le statistiche opzionali sono gestite da Umami, installato sull'infrastruttura che ospita Vivarqo. Il tracker viene caricato soltanto dopo che hai attivato e salvato la preferenza “Statistiche aggregate (Umami)”; fino ad allora non invia eventi. Puoi revocare la scelta in qualsiasi momento dal pannello delle preferenze cookie. Le statistiche riguardano soltanto le pagine pubbliche del sito e alcuni eventi del percorso di registrazione. Non vengono inviati nome, email, identificativi dell'account, dati del workspace o informazioni sugli animali. Il tracker analytics di Umami non imposta cookie né archivia l'indirizzo IP come campo delle statistiche: lo elabora insieme allo user-agent per generare un identificativo di sessione pseudonimo con rotazione giornaliera. Può ricavare informazioni approssimative su browser, sistema operativo, dispositivo e area geografica. L'indirizzo IP può comunque essere trattato nei log tecnici e di sicurezza del servizio o dell'infrastruttura. Le statistiche sono conservate nel database Umami separato sulla stessa infrastruttura VPS di Vivarqo. Una procedura programmata elimina i dati più vecchi di 365 giorni; il relativo dump è conservato in uno snapshot Restic analytics separato, mantenendo l'ultimo snapshot verificato. In caso di errore della pulizia o della creazione del nuovo backup, l'ultimo snapshot valido può contenere temporaneamente dati più vecchi. La revoca interrompe la raccolta successiva e non cancella retroattivamente le statistiche già raccolte. Non condividiamo questi dati con piattaforme pubblicitarie.",
            "Vivarqo does not use advertising pixels or tools to create advertising profiles or follow you across other websites. Optional website statistics are handled by Umami, self-hosted on the infrastructure that hosts Vivarqo. The tracker loads only after you enable and save the “Aggregate analytics (Umami)” preference; until then it sends no events. You can withdraw your choice at any time from the cookie preferences panel. Statistics cover only public website pages and selected events in the registration journey. We do not send your name, email address, account identifiers, workspace data or animal information. The Umami analytics tracker does not set cookies or store the IP address as an analytics field: it processes the IP address together with the User-Agent to generate a pseudonymous session identifier that rotates daily. It may derive approximate information about browser, operating system, device and geographic area. The IP address may still be processed in technical and security logs of the service or infrastructure. Statistics are stored in a separate Umami database on the same VPS infrastructure as Vivarqo. A scheduled cleanup procedure deletes data older than 365 days; the related dump is stored in a separate Restic analytics snapshot, retaining the latest verified snapshot. If cleanup or creation of a new backup fails, the last valid snapshot may temporarily contain older data. Withdrawing consent stops future collection and does not retroactively delete statistics already collected. We do not share these data with advertising platforms.")}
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
            "Il servizio Vivarqo è gestito da Simone Vaira, titolare di ditta individuale, partita IVA 13308020018, con sede in Via Varaita 10, 10126 Torino (TO), Italia. PEC: simonevaira@postecertifica.it. Il recapito email per le comunicazioni è indicato nel Centro assistenza e nella sezione contatti dell'applicazione.",
            "Vivarqo is operated by Simone Vaira, a sole trader registered for Italian VAT under number 13308020018, with registered address at Via Varaita 10, 10126 Turin (TO), Italy. Certified email (PEC): simonevaira@postecertifica.it. The email contact for communications is shown in the Help Center and the application's contact section.")}
          <p>{it ? "Email di contatto: " : "Contact email: "}<PrivacyContact locale={locale} /></p>
          {paragraph(it,
            "Vivarqo è un servizio digitale online per organizzare schede di animali e altri soggetti gestiti, registri di cura, alimentazioni, pesi, mute, attività, riproduzione, incubazione, inventario, documenti, dati economici, notifiche, collaboratori, importazioni, esportazioni e condivisioni volontarie.",
            "Vivarqo is an online digital service for managing animal and other managed-subject profiles, care records, feeding, weights, sheds, activities, breeding, incubation, inventory, documents, financial records, notifications, collaborators, imports, exports and voluntary sharing.")}
          {paragraph(it,
            "Vivarqo è uno strumento organizzativo e di archiviazione. Non fornisce diagnosi, prescrizioni o consulenza veterinaria, certificazioni genealogiche ufficiali, consulenza legale o fiscale, né sostituisce gli obblighi di registrazione, identificazione, detenzione, benessere o tracciabilità previsti dalla legge.",
            "Vivarqo is an organisational and record-keeping tool. It does not provide veterinary diagnoses, prescriptions or advice, official pedigree certifications, legal or tax advice, and does not replace statutory duties concerning registration, identification, possession, welfare or traceability.")}
        </>,
      },
      {
        id: "account-uso",
        title: it ? "Account e uso consentito" : "Accounts and permitted use",
        content: <>
          {paragraph(it,
            "Per creare un account occorre indicare nome visualizzato, indirizzo email e password, accettare i presenti Termini e verificare l'indirizzo email. La registrazione non avvia un pagamento: l'eventuale acquisto Premium o di un modello QR richiede una successiva conferma nel checkout Stripe. L'utente deve mantenere riservate le credenziali, proteggere i dispositivi, aggiornare i dati e segnalare accessi non autorizzati.",
            "To create an account, users provide a display name, email address and password, accept these Terms and verify their email address. Registration does not initiate a payment: any Premium subscription or QR layout purchase requires a separate confirmation in Stripe Checkout. Users must keep credentials confidential, protect their devices, keep account details current and report unauthorised access.")}
          {paragraph(it,
            "È vietato utilizzare il servizio per attività illecite, violare diritti di terzi, tentare accessi non autorizzati, interferire con sicurezza o disponibilità, caricare malware o contenuti di cui non si dispone dei diritti o delle autorizzazioni necessarie.",
            "Users must not use the service unlawfully, infringe third-party rights, attempt unauthorised access, interfere with security or availability, upload malware or upload content for which they lack the required rights or permissions.")}
          {paragraph(it,
            "L'utente resta responsabile della correttezza dei registri, delle autorizzazioni sui dati e sui contenuti caricati e del rispetto degli obblighi normativi relativi agli animali e alla propria attività. Il servizio non è progettato specificamente per i minori; chi non dispone della capacità necessaria può utilizzarlo soltanto con l'assistenza o l'autorizzazione del rappresentante legale, quando richiesta.",
            "Users remain responsible for record accuracy, permissions relating to uploaded data and content, and compliance with legal duties concerning animals and their activities. The service is not specifically designed for children; anyone who lacks the required legal capacity may use it only with the assistance or authorisation of a legal representative where required.")}
        </>,
      },
      {
        id: "piani",
        title: it ? "Piani, prezzi e limiti" : "Plans, prices and limits",
        content: <>
          {paragraph(it,
            "Il piano Free ha un prezzo pari a 0 €. La configurazione predefinita comprende fino a 15 animali, 30 documenti attivi e 512 MiB di spazio privato complessivo.",
            "The Free plan costs €0. Its default configuration includes up to 15 animals, 30 active documents and 512 MiB of combined private storage.")}
          {paragraph(it,
            "Il piano Premium è disponibile a 4,99 € per mese oppure 49,99 € per anno. Entrambe le opzioni rimuovono i limiti numerici su animali e documenti e prevedono, nella configurazione standard, 2 GiB di spazio privato e fino a 2 collaboratori aggiuntivi attivi. La periodicità di fatturazione scelta determina il rinnovo dell'abbonamento.",
            "Premium is available for €4.99 per month or €49.99 per year. Both options remove numerical limits on animals and documents and include, under the standard configuration, 2 GiB of private storage and up to 2 additional active collaborators. The selected billing interval determines the subscription renewal period.")}
          {paragraph(it,
            "Sono inoltre disponibili modelli grafici per la stampa dei QR, acquistabili separatamente con pagamento una tantum: Minimal è gratuito; Classica e Registro costano 1,49 € ciascuno; Allevatore, Botanica, Terra e Specimen costano 1,99 € ciascuno; Abissi e Archivio vintage costano 2,29 € ciascuno; Notturno costa 2,49 €; Fiera / Expo costa 4,99 €. Questi acquisti non sono abbonamenti, non si rinnovano e non richiedono un piano Premium. Il modello Fiera / Expo genera una scheda a pagina intera in formato A4 o A3, una per animale, con i dettagli e la descrizione pubblica e, soltanto quando la foto è abilitata nella condivisione pubblica, anche la fotografia. La scheda Expo utilizza esclusivamente un QR pubblico attivo: i QR interni che richiedono l'accesso a Vivarqo non sono stampabili con questo modello. Dopo la conferma del pagamento da parte di Stripe e l'invio della conferma contrattuale su supporto durevole all'indirizzo email verificato, il modello viene sbloccato in modo permanente per l'account che ha effettuato l'acquisto. Lo sblocco non è trasferibile a un altro account. In caso di rimborso integrale o di contestazione persa, lo sblocco viene revocato; durante una contestazione aperta può essere sospeso. Gli effetti tecnici dello sblocco non limitano i diritti inderogabili al recesso, al rimborso e alla conformità.",
            "Graphic QR print layouts are also available for separate one-time purchase: Minimal is free; Classic and Registry cost €1.49 each; Breeder, Botanical, Terracotta and Specimen cost €1.99 each; Aquatic and Vintage archive cost €2.29 each; Nocturne costs €2.49; Fair / Expo costs €4.99. These purchases are not subscriptions, do not renew and do not require a Premium plan. Fair / Expo generates a full-page A4 or A3 sheet, one animal per page, with the public description and details and, only when photo sharing is enabled on the public profile, the photograph. Expo sheets use an active public QR only; internal QR links requiring Vivarqo sign-in cannot be printed with this layout. After Stripe confirms payment and the contractual confirmation has been sent on a durable medium to the verified email address, the layout is permanently unlocked for the purchasing account. The unlock is not transferable to another account. A full refund or a lost payment dispute revokes the unlock; access may be suspended while a dispute is open. These technical entitlement effects do not limit mandatory withdrawal, refund or conformity rights.")}
          {paragraph(it,
            "Il gestore dichiara di applicare il regime forfetario. Per le operazioni territorialmente rilevanti in Italia che rientrano nel regime, non esercita la rivalsa dell'IVA e quindi non aggiunge IVA al prezzo richiesto al cliente. Non si tratta di un'aliquota IVA agevolata dello 0%: è il trattamento previsto per il contribuente in regime forfetario. Fino al 31 dicembre 2026 il riferimento è l'articolo 1, comma 58, lettera a), della legge 190/2014; dal 1° gennaio 2027 il riferimento è l'articolo 234, comma 1, lettera a), del decreto legislativo 117/2026. Gli importi indicati per i modelli QR rappresentano pertanto il prezzo una tantum richiesto per le operazioni territorialmente rilevanti in Italia e coperte dal regime. Per le vendite a consumatori stabiliti in altri Paesi, in particolare per contenuti o servizi digitali forniti automaticamente, il luogo di imposizione e gli eventuali obblighi IVA dipendono dalle regole UE e nazionali applicabili, comprese le soglie e gli eventuali regimi come l'OSS. Il checkout QR attuale non raccoglie né verifica il Paese di fatturazione, non limita gli acquisti all'Italia e non utilizza Stripe Tax: gli acquisti da consumatori esteri non sono quindi tecnicamente bloccati né viene calcolata automaticamente l'eventuale IVA estera. L'offerta dei modelli QR è destinata alle operazioni territorialmente rilevanti in Italia; prima di accettare o promuovere vendite a consumatori di altri Paesi, il gestore deve verificare il trattamento fiscale applicabile e adeguare il checkout.",
            "The operator states that they apply the Italian flat-rate tax scheme (regime forfetario). For transactions territorially relevant in Italy and covered by that scheme, the operator does not charge VAT to the customer as a separate VAT charge. This is not a reduced 0% VAT rate; it is the treatment applicable to a taxpayer under the flat-rate scheme. Until 31 December 2026, the reference is Article 1(58)(a) of Law 190/2014; from 1 January 2027, the reference is Article 234(1)(a) of Legislative Decree 117/2026. The QR template amounts shown are therefore one-time prices for transactions territorially relevant in Italy and covered by the scheme. For sales to consumers established in other countries, especially automatically supplied digital content or services, the place of taxation and any VAT obligations depend on the applicable EU and national rules, including relevant thresholds and any schemes such as the One Stop Shop (OSS). The current QR Checkout does not collect or verify the billing country, restrict purchases to Italy, or use Stripe Tax: purchases by consumers abroad are therefore not technically blocked, and any foreign VAT is not calculated automatically. The QR templates are offered for transactions territorially relevant in Italy; before accepting or promoting sales to consumers in other countries, the operator must verify the applicable tax treatment and adapt Checkout.")}
          {paragraph(it,
            "Il checkout attualmente utilizzato non prevede un periodo di prova gratuito. I limiti dei piani possono essere aggiornati per il futuro; le modifiche non incidono retroattivamente sui periodi già pagati e sono comunicate con modalità adeguate, nel rispetto della normativa applicabile.",
            "The checkout currently used does not provide a free trial. Plan limits may be updated prospectively; changes do not apply retroactively to periods already paid and are communicated through appropriate means in accordance with applicable law.")}
        </>,
      },
      {
        id: "pagamenti",
        title: it ? "Pagamenti, rinnovi e disdetta" : "Payments, renewals and cancellation",
        content: <>
          {paragraph(it,
            "I pagamenti sono gestiti tramite Stripe Checkout. I dati completi della carta e gli strumenti di pagamento sono raccolti e trattati da Stripe secondo le proprie condizioni; non sono memorizzati nel database applicativo di Vivarqo. Gli acquisti dei modelli QR sono addebiti una tantum, separati dall'abbonamento Premium, e non comportano rinnovi automatici.",
            "Payments are handled through Stripe Checkout. Full card details and payment instruments are collected and processed by Stripe under its own terms; they are not stored in Vivarqo's application database. QR layout purchases are one-time charges, separate from the Premium subscription, and do not renew automatically.")}
          {paragraph(it,
            "Gli abbonamenti Premium si rinnovano automaticamente alla periodicità selezionata fino alla disdetta. L'utente può gestire il metodo di pagamento e richiedere la cancellazione tramite il portale di fatturazione Stripe, raggiungibile dall'area Abbonamento dell'applicazione.",
            "Premium subscriptions renew automatically at the selected interval until cancelled. Users can manage their payment method and request cancellation through the Stripe billing portal, accessible from the application's Subscription area.")}
          {paragraph(it,
            "Quando Stripe conferma la cancellazione con effetto a fine periodo, il piano resta attivo fino alla data già pagata e successivamente torna al piano Free. Per i pagamenti non riusciti il sistema applica una finestra di tolleranza predefinita di 7 giorni; allo scadere, le funzionalità Premium possono essere sospese o rimosse in base allo stato dell'abbonamento comunicato da Stripe.",
            "When Stripe confirms cancellation at the end of the billing period, the plan remains active until the paid-through date and then returns to Free. For failed payments, the system applies a default 7-day grace period; after it expires, Premium features may be suspended or removed according to the subscription status reported by Stripe.")}
          {paragraph(it,
            "La disdetta impedisce i rinnovi successivi secondo la data di efficacia confermata dal portale; non equivale automaticamente all'esercizio del diritto di recesso, alla risoluzione per difetto di conformità o a una richiesta di rimborso. La cancellazione dell'account tenta di annullare l'abbonamento prima di eliminare i dati.",
            "Cancellation prevents subsequent renewals according to the effective date confirmed by the portal; it is not automatically equivalent to exercising the statutory withdrawal right, terminating for lack of conformity or requesting a refund. Account deletion attempts to cancel the subscription before erasing data.")}
        </>,
      },
      {
        id: "recesso",
        title: it ? "Diritto di recesso, rimborsi e conformità" : "Withdrawal, refunds and conformity",
        content: <>
          {paragraph(it,
            "Quando l'utente agisce come consumatore e conclude a distanza un contratto per il piano Premium o per un modello QR digitale, si applica il diritto di recesso previsto dal Codice del consumo, salvo le eccezioni specifiche previste dalla legge. Il termine ordinario è di 14 giorni dalla conclusione del contratto, salvi i casi in cui la legge preveda un termine diverso o più favorevole. La funzione online di recesso è disponibile nell'area Abbonamento dell'applicazione. Per i contratti elencati (acquisti di modelli QR e contratti Premium registrati), l'utente può selezionare il contratto e utilizzare il comando «Recedere dal contratto qui»; una schermata successiva riepiloga il contratto e i dati identificativi e richiede una conferma esplicita tramite «Conferma recesso». Il modulo richiede di dichiarare che si agisce in qualità di consumatore, confermare nome e indirizzo email verificato e trasmettere una dichiarazione inequivocabile riferita al contratto selezionato. Il sistema registra il contenuto della dichiarazione e la data e ora di invio, quindi accoda una ricevuta email su supporto durevole contenente gli elementi essenziali della dichiarazione e la relativa data e ora. La funzione non limita la possibilità di esercitare il recesso con altri mezzi validi, inclusa una dichiarazione inviata alla PEC simonevaira@postecertifica.it o al recapito email indicato nei contatti; è possibile utilizzare anche il modulo tipo previsto dalla normativa, senza che sia l'unico mezzo valido.",
            "Where the user acts as a consumer and concludes a distance contract for a Premium plan or a digital QR layout, the withdrawal rights under the Italian Consumer Code apply, subject to the specific statutory exceptions. The ordinary period is 14 days from contract conclusion, except where the law provides a different or more favourable period. The online withdrawal function is available in the application's Subscription area. For the listed contracts (QR layout purchases and recorded Premium contracts), users can select a contract and use the “Withdraw from this contract here” action. A subsequent screen summarises the contract and identity details and requires a separate confirmation through “Confirm withdrawal”. The form requires the user to declare that they are acting as a consumer, confirm their name and verified email address, and submit an unequivocal statement identifying the selected contract. The system records the declaration text and submission date and time, then queues an email receipt on a durable medium containing the essential elements of the declaration and its date and time. This function does not prevent withdrawal through other valid means, including a declaration sent to simonevaira@postecertifica.it or the email address shown in the contact details. The statutory model withdrawal form may also be used, but it is not the only valid method.")}
          {paragraph(it,
"Per i contenuti digitali forniti senza supporto materiale, l'eventuale eccezione al diritto di recesso può operare soltanto quando ricorrono tutte le condizioni previste dalla legge, tra cui il previo consenso espresso del consumatore all'avvio della fornitura durante il periodo di recesso, il riconoscimento espresso della perdita del diritto e la conferma del professionista su supporto durevole. Per gli acquisti di modelli QR, il consenso all'avvio immediato è separato, esplicito e facoltativo: l'utente può completare l'acquisto anche senza prestarlo. Se il consenso non è registrato, il solo pagamento, sblocco o accesso al modello non viene considerato una perdita del diritto di recesso. Quando il consenso è prestato, Vivarqo ne conserva versione, testo esatto mostrato nel checkout e data e ora. Dopo la conferma del pagamento, il backend invia una conferma contrattuale su supporto durevole che comprende modello, prezzo, pagamento e testo della dichiarazione; il modello non viene reso disponibile prima che l'invio della conferma sia stato accettato dal provider email. L'eventuale applicazione dell'eccezione resta subordinata a tutte le condizioni di legge, compreso l'effettivo inizio della fornitura e l'invio della conferma su supporto durevole. Per gli abbonamenti e gli altri contratti di servizi digitali, l'avvio anticipato e gli eventuali importi proporzionali sono disciplinati dalle specifiche condizioni di legge: il consenso relativo ai modelli QR non si estende automaticamente a tali servizi.",
"For digital content supplied without a tangible medium, any exception to the right of withdrawal may apply only where all statutory conditions are met, including the consumer's prior express consent to begin supply during the withdrawal period, express acknowledgement of the loss of the right and the trader's confirmation on a durable medium. For QR layout purchases, consent to immediate supply is separate, express and optional: users may complete the purchase without giving it. Where consent has not been recorded, payment, unlocking or access to the layout alone is not treated as a loss of the withdrawal right. Where consent is given, Vivarqo retains its version, the exact text shown at checkout and its date and time. After payment is confirmed, the backend sends a contractual confirmation on a durable medium containing the layout, price, payment and consent declaration; the layout is not made available until the email provider has accepted the confirmation for sending. The statutory exception remains subject to all legal conditions, including supply actually beginning and confirmation being provided on a durable medium. For Premium subscriptions and other digital services, early performance and any proportionate amount are governed by their specific statutory conditions; QR-layout consent does not automatically extend to those services.")}
          {paragraph(it,
            "Il consumatore conserva le garanzie legali di conformità applicabili ai servizi digitali e, quando ne ricorrono i presupposti, i rimedi previsti dalla legge, inclusi il ripristino della conformità, la riduzione del prezzo e la risoluzione del contratto. Nessuna disposizione dei presenti Termini limita diritti inderogabili del consumatore o esclude responsabilità che non possono essere escluse per legge.",
            "Consumers retain the statutory conformity guarantees applicable to digital services and, where the legal conditions are met, the remedies provided by law, including bringing the service into conformity, a price reduction and termination. Nothing in these Terms limits mandatory consumer rights or excludes liability that cannot legally be excluded.")}
        </>,
      },
      {
        id: "contenuti",
        title: it ? "Contenuti, proprietà e condivisioni" : "Content, ownership and sharing",
        content: <>
          {paragraph(it,
            "L'utente mantiene i diritti sui dati, documenti e immagini caricati. Concede al gestore una licenza limitata, non esclusiva e non trasferibile a conservare, elaborare, riprodurre tecnicamente e rendere disponibili tali contenuti nella sola misura necessaria a erogare le funzioni richieste, eseguire backup e garantire sicurezza e assistenza. La licenza termina quando i contenuti vengono cancellati, fatti salvi i backup e gli obblighi di conservazione previsti dalla legge.",
            "Users retain rights in uploaded data, documents and images. They grant the operator a limited, non-exclusive and non-transferable licence to store, process, technically reproduce and make those materials available only as necessary to provide requested features, perform backups and ensure security and support. The licence ends when content is deleted, subject to backups and legally required retention.")}
          {paragraph(it,
            "I documenti e i dati del workspace restano privati per impostazione predefinita. Le schede pubbliche sono attivate volontariamente e mostrano soltanto i campi selezionati dall'utente. Il QR pubblico stampato su un'etichetta conduce alla scheda pubblica e rende accessibili i campi selezionati a chiunque scansioni il codice. Il link e il codice stampato possono essere copiati, fotografati o inoltrati. La revoca impedisce ulteriori accessi tramite Vivarqo, ma non permette di recuperare etichette già stampate né elimina copie o screenshot già ottenuti da terzi.",
            "Workspace documents and data are private by default. Public profiles are enabled voluntarily and show only fields selected by the user. A public QR code printed on a label leads to the public profile and makes the selected fields available to anyone who scans it. The link and printed code may be copied, photographed or forwarded. Revocation prevents further access through Vivarqo but cannot retrieve labels already printed or remove copies or screenshots already obtained by third parties.")}
          {paragraph(it,
            "L'utente dichiara di avere il diritto di caricare e condividere i contenuti e si assume la responsabilità delle autorizzazioni, dell'esattezza dei registri e degli obblighi relativi agli animali e alla propria attività.",
            "Users represent that they are entitled to upload and share the content and remain responsible for permissions, record accuracy and duties relating to animals and their activities.")}
        </>,
      },
      {
        id: "disponibilita",
        title: it ? "Disponibilità, assistenza ed esportazione" : "Availability, support and export",
        content: <>
          {paragraph(it,
            "Vivarqo è una web application accessibile tramite browser e può essere installata come applicazione PWA quando browser e dispositivo supportano tale funzione. Per autenticazione, consultazione e registrazione dei dati è necessaria una connessione Internet. Il servizio non consente di modificare i dati privati offline e sincronizzarli successivamente.",
            "Vivarqo is a web application accessed through a browser and may be installed as a PWA where the browser and device support that feature. An Internet connection is required to authenticate, view and record data. The service does not allow private data to be edited offline and synchronised later.")}
          {paragraph(it,
            "Il servizio può essere soggetto a manutenzioni programmate o urgenti, aggiornamenti, sospensioni necessarie per ragioni di sicurezza e interruzioni dovute a connettività, fornitori o cause fuori dal controllo del gestore. Non è previsto uno SLA, una percentuale di disponibilità o un tempo di ripristino garantito, salvo diverso accordo espresso. Restano ferme le garanzie inderogabili previste dalla legge.",
            "The service may be subject to scheduled or urgent maintenance, updates, security-related suspensions and interruptions caused by connectivity, providers or events beyond the operator's control. No SLA, uptime percentage or recovery time is guaranteed unless expressly agreed. Mandatory statutory guarantees remain unaffected.")}
          {paragraph(it,
            "L'utente può esportare i dati tramite le funzioni disponibili nell'applicazione. Gli archivi ZIP generati sono temporanei e scadono dopo 24 ore; alla scadenza il file privato e il relativo record vengono rimossi. Prima di cancellare l'account, l'utente è invitato a generare e scaricare l'esportazione che desidera conservare.",
            "Users may export data through the features available in the application. Generated ZIP archives are temporary and expire after 24 hours; after expiry, the private file and related record are removed. Before deleting an account, users should generate and download any export they wish to retain.")}
          {paragraph(it,
            "Per assistenza è disponibile il modulo pubblico del Centro assistenza e, per gli utenti autenticati, il canale di supporto interno all'applicazione.",
            "Support is available through the public Help Center form and, for signed-in users, the in-app support channel.")}
        </>,
      },
      {
        id: "cessazione",
        title: it ? "Sospensione, cessazione e cancellazione" : "Suspension, termination and deletion",
        content: <>
          {paragraph(it,
            "Il gestore può limitare o sospendere l'accesso quando necessario per proteggere la sicurezza, prevenire abusi, gestire una violazione dei presenti Termini o adempiere un obbligo di legge. Le misure sono proporzionate alla situazione e le ragioni vengono comunicate all'utente quando ciò è consentito e non compromette la sicurezza o gli accertamenti.",
            "The operator may restrict or suspend access where necessary to protect security, prevent abuse, address a breach of these Terms or comply with a legal obligation. Measures are proportionate to the circumstances and reasons are communicated to the user where permitted and where doing so does not compromise security or investigations.")}
          {paragraph(it,
            "L'utente può cessare l'utilizzo del servizio e richiedere la cancellazione dell'account dalle impostazioni. La procedura di cancellazione tenta prima di annullare l'abbonamento Stripe e, se l'operazione non riesce, non considera completata la cancellazione. Quando il flusso termina correttamente, i dati gestionali, le sessioni e i file vengono rimossi dai sistemi principali. Le evidenze minime di acquisto QR, accettazione dei Termini, dichiarazioni di recesso e contratti Premium sono scollegate dall'account, dal relativo identificativo e dal tombstone; gli URL temporanei di Checkout e i percorsi di ritorno vengono cancellati. Tali evidenze sono conservate in forma minimizzata per un periodo tecnico massimo di dieci anni dalla cancellazione dell'account e vengono poi eliminate dal worker di conservazione; il periodo e i singoli campi da mantenere devono comunque essere confermati rispetto agli specifici obblighi contabili, fiscali e di tutela dei diritti applicabili. Le copie di backup seguono i rispettivi cicli di rotazione e cancellazione. Le dichiarazioni di recesso in stato `received` o `processing` e i relativi contratti QR/Premium restano conservati oltre la scadenza finché la pratica non passa a uno stato terminale.",
            "Users may stop using the service and request account deletion through settings. The deletion procedure first attempts to cancel the Stripe subscription and does not treat deletion as complete if that operation fails. When the flow completes successfully, workspace data, sessions and files are removed from primary systems. Minimum evidence of QR purchases, Terms acceptance, withdrawal declarations and Premium contracts is detached from the account, its identifier and the tombstone; temporary Checkout URLs and return paths are cleared. This minimised evidence is retained for a technical maximum of ten years from account deletion and is then removed by the retention worker. The period and individual fields retained must still be confirmed against the specific accounting, tax and legal-claims obligations that apply. Backup copies follow their own rotation and deletion cycles. Withdrawal declarations with status `received` or `processing` and their related QR/Premium contract records remain retained beyond expiry until the case reaches a terminal status.")}
          {paragraph(it,
            "La cancellazione dell'account non annulla automaticamente obblighi di pagamento già maturati né elimina documenti che il gestore debba conservare per obbligo legale. Gli eventuali importi già dovuti restano soggetti alla normativa applicabile e ai diritti di recesso, rimborso e conformità riconosciuti all'utente.",
            "Account deletion does not automatically cancel payment obligations already accrued or erase documents the operator must retain by law. Any amounts already due remain subject to applicable law and to the withdrawal, refund and conformity rights available to the user.")}
        </>,
      },
      {
        id: "responsabilita",
        title: it ? "Responsabilità e obblighi dell'utente" : "Liability and user obligations",
        content: <>
          {paragraph(it,
            "L'utente è responsabile della liceità dei dati e dei contenuti caricati, delle autorizzazioni alla condivisione, della sicurezza delle credenziali e del rispetto delle norme applicabili alle proprie attività. Deve verificare le informazioni registrate e mantenere copie autonome dei dati che ritiene essenziali.",
            "Users are responsible for the lawfulness of uploaded data and content, sharing permissions, credential security and compliance with rules applicable to their activities. They must verify entered information and maintain independent copies of data they consider essential.")}
          {paragraph(it,
            "Vivarqo è uno strumento gestionale e non sostituisce il giudizio professionale di veterinari, consulenti legali o fiscali, né gli obblighi normativi dell'utente. Il gestore risponde nei limiti previsti dalla legge; nessuna disposizione esclude responsabilità inderogabili o limita i rimedi spettanti ai consumatori.",
            "Vivarqo is a management tool and does not replace the professional judgement of veterinarians, legal or tax advisers, or users' statutory duties. The operator is liable to the extent required by law; no provision excludes non-excludable liability or limits remedies available to consumers.")}
        </>,
      },
      {
        id: "modifiche-legge",
        title: it ? "Modifiche ai Termini e legge applicabile" : "Changes to the Terms and governing law",
        content: <>
          {paragraph(it,
            "La versione e la data dei Termini sono indicate nell'intestazione. Il sistema registra la versione e la data accettate durante la registrazione. Il gestore può aggiornare i Termini quando cambiano il servizio o le norme applicabili; le modifiche sostanziali vengono comunicate con modalità adeguate e, quando richiesto dalla legge o dalla natura della modifica, diventano efficaci solo dopo una nuova accettazione dell'utente. Le modifiche non incidono retroattivamente sui periodi di abbonamento già pagati, salvo quanto consentito dalla legge.",
            "The version and date of the Terms appear in the heading. The system records the version and date accepted during registration. The operator may update the Terms when the service or applicable law changes; material changes are communicated through appropriate means and, where required by law or by the nature of the change, take effect only after the user's renewed acceptance. Changes do not apply retroactively to subscription periods already paid, except as permitted by law.")}
          {paragraph(it,
            "Ai rapporti contrattuali si applica la legge italiana, fatti salvi i diritti inderogabili riconosciuti ai consumatori e l'applicazione delle norme imperative del Paese di residenza abituale del consumatore. Per i consumatori resta competente il giudice individuato dalla normativa applicabile; nessuna clausola introduce un foro esclusivo in deroga alle tutele inderogabili.",
            "These contractual relationships are governed by Italian law, without prejudice to mandatory consumer rights and the overriding rules of the consumer's habitual-residence country. For consumers, jurisdiction is determined by the applicable law; no clause imposes an exclusive forum in derogation of mandatory protections.")}
        </>,
      },
      {
        id: "contatti-contratto",
        title: it ? "Contatti contrattuali" : "Contractual contact details",
        content: <>
          {paragraph(it,
            "Per comunicazioni contrattuali, richieste relative agli abbonamenti, esercizio dei diritti e reclami puoi utilizzare la PEC simonevaira@postecertifica.it oppure il recapito email indicato nella sezione contatti. Per assistenza tecnica e segnalazioni è disponibile il modulo del Centro assistenza.",
            "For contractual communications, subscription requests, exercise of rights and complaints, you may use the certified email address simonevaira@postecertifica.it or the email contact shown in the contact section. For technical support and reports, use the Help Center form.")}
          <p>{it ? "Email: " : "Email: "}<PrivacyContact locale={locale} /></p>
        </>,
      },
    ],
    accessibility: [
      {
        id: "ambito",
        title: it ? "Ambito e impegno" : "Scope and commitment",
        content: <>
          {paragraph(it,
            "Questa dichiarazione riguarda il sito pubblico vivarqo.it e il servizio Vivarqo accessibile da browser, compresa l'interfaccia web installabile come PWA. Il servizio è gestito da Simone Vaira, titolare di ditta individuale, partita IVA 13308020018, con sede in Via Varaita 10, 10126 Torino (TO), Italia.",
            "This statement covers the public vivarqo.it website and the Vivarqo service accessed through a browser, including the web interface that can be installed as a PWA. The service is operated by Simone Vaira, an Italian sole trader registered for VAT under number 13308020018, with registered address at Via Varaita 10, 10126 Turin (TO), Italy.")}
          {paragraph(it,
            "Vivarqo considera l'accessibilità un requisito di progettazione e manutenzione del servizio. Il riferimento tecnico adottato come obiettivo è WCAG 2.2 livello AA; EN 301 549 è un ulteriore riferimento tecnico quando applicabile.",
            "Vivarqo treats accessibility as a design and maintenance requirement. WCAG 2.2 Level AA is the technical design target; EN 301 549 is an additional technical reference where applicable.")}
          {paragraph(it,
            "Questa pagina è la dichiarazione informativa pubblicata dal gestore. Non costituisce una certificazione indipendente né una dichiarazione di conformità integrale. L'eventuale applicabilità degli obblighi del D.Lgs. 82/2022 dipende dalla natura del servizio e dai requisiti soggettivi previsti dalla norma. Il decreto si applica dal 28 giugno 2025 ai servizi rientranti nel suo ambito; le microimprese che forniscono servizi sono escluse. La qualifica di microimpresa deve essere verificata sulla base del numero di addetti e dei parametri economici previsti dalla normativa europea: non è dedotta automaticamente dalla forma individuale dell'attività.",
            "This page is the operator's published accessibility information statement. It is not an independent certification or a declaration of full conformance. Whether Legislative Decree 82/2022 applies depends on the nature of the service and the criteria set by the law. The decree applies from 28 June 2025 to services within its scope; microenterprises providing services are excluded. Microenterprise status must be assessed against the headcount and financial thresholds set by EU law and is not automatically inferred from the sole-trader legal form.")}
        </>,
      },
      {
        id: "accessibilita",
        title: it ? "Caratteristiche di accessibilità implementate" : "Implemented accessibility features",
        content: <>
          {paragraph(it,
            "L'interfaccia include un collegamento per saltare direttamente al contenuto principale, indicatori di focus visibili, etichette accessibili per i controlli, messaggi di stato, navigazione da tastiera, gestione del focus in alcuni dialoghi e layout adattivi per schermi di dimensioni differenti.",
            "The interface includes a skip link to the main content, visible focus indicators, accessible control labels, status messages, keyboard navigation, focus management in certain dialogs and responsive layouts for different screen sizes.")}
          {paragraph(it,
            "Il sistema di progettazione definisce dimensioni minime leggibili per il testo operativo e i controlli, target touch di almeno 44 px per i principali controlli, e comportamenti specifici per tabelle e navigazione su dispositivi mobili. Sono disponibili temi chiaro e scuro.",
            "The design system defines readable minimum sizes for operational text and controls, touch targets of at least 44 px for primary controls, and specific table and navigation behaviours on mobile devices. Light and dark themes are available.")}
        </>,
      },
      {
        id: "verifiche",
        title: it ? "Verifiche e conformità" : "Checks and conformance",
        content: <>
          {paragraph(it,
            "La suite E2E del progetto contiene verifiche automatiche Playwright e axe sulle principali aree autenticate: oggi, animali, alimentazione, attività, calendario, riproduzione, covate, inventario, documenti, finanze, impostazioni, notifiche, abbonamento, importazioni ed esportazioni. Le scansioni utilizzano regole automatiche WCAG 2.0 e 2.1 di livello A/AA e WCAG 2.2 di livello AA, sia con tema chiaro sia con tema scuro.",
            "The project's E2E suite includes automated Playwright and axe checks on the main authenticated areas: today, animals, feeding, tasks, calendar, reproduction, clutches, inventory, documents, finances, settings, notifications, subscription, imports and exports. The scans use automated WCAG 2.0, 2.1 and 2.2 Level A/AA rules and run in both light and dark themes.")}
          {paragraph(it,
            "Sono inoltre verificati alcuni percorsi da tastiera: accesso allo skip link e al contenuto principale, navigazione tra schede tramite frecce e tasti Home, apertura e chiusura del menu mobile, gestione del focus nei dialoghi e ripristino del focus dopo la chiusura. Sono presenti test dedicati alla leggibilità del testo, alla dimensione dei controlli, ai target touch e al contrasto di alcune azioni nei due temi.",
            "Some keyboard workflows are also tested: reaching the skip link and main content, moving between tabs with arrow and Home keys, opening and closing the mobile menu, dialog focus management and focus restoration after closing. Dedicated tests cover text readability, control sizing, touch targets and the contrast of selected actions in both themes.")}
          {paragraph(it,
            "Queste verifiche automatiche coprono percorsi e componenti selezionati, non tutte le combinazioni di pagina, contenuto, dispositivo e tecnologia assistiva. Alla data di aggiornamento di questa dichiarazione non è documentato un audit manuale completo di tutte le schermate con più screen reader e tecnologie assistive. Per questo motivo il gestore non dichiara la piena conformità di ogni parte del servizio a WCAG 2.2 livello AA o a EN 301 549, né una certificazione indipendente. La valutazione è parziale e il lavoro di miglioramento prosegue.",
            "These automated checks cover selected workflows and components, not every combination of page, content, device and assistive technology. As of the date of this statement, a complete manual audit of every screen with multiple screen readers and assistive technologies has not been documented. For this reason, the operator does not claim that every part of the service fully conforms to WCAG 2.2 Level AA or EN 301 549, and does not claim independent certification. The assessment is partial and accessibility improvements remain ongoing.")}
        </>,
      },
      {
        id: "limitazioni",
        title: it ? "Limitazioni note e miglioramento continuo" : "Known limitations and continuous improvement",
        content: <>
          {paragraph(it,
            "Non è disponibile una mappatura completa e verificata di tutte le barriere residue. I controlli automatici possono non rilevare difficoltà di comprensione, ordine di lettura, uso prolungato, interazioni complesse o compatibilità con specifiche tecnologie assistive. In particolare, la navigazione di flussi estesi, tabelle complesse, calendari, grafici, importazioni e dialoghi richiede anche verifiche manuali.",
            "A complete, verified inventory of all remaining barriers is not currently available. Automated checks may not detect difficulties involving comprehension, reading order, prolonged use, complex interactions or compatibility with specific assistive technologies. In particular, extended workflows, complex tables, calendars, charts, imports and dialogs also require manual testing.")}
          {paragraph(it,
            "Le segnalazioni ricevute vengono utilizzate per individuare e dare priorità alle correzioni. La dichiarazione viene aggiornata quando cambiano in modo significativo il servizio, le verifiche o le caratteristiche di accessibilità.",
            "Reports received are used to identify and prioritise fixes. This statement is updated when the service, test coverage or accessibility features change materially.")}
        </>,
      },
      {
        id: "segnalazioni",
        title: it ? "Segnalazioni e assistenza" : "Reporting accessibility barriers and support",
        content: <>
          {paragraph(it,
            "Per segnalare una barriera o chiedere assistenza nell'accesso a una funzione, utilizza il modulo pubblico del Centro assistenza oppure invia una comunicazione alla PEC simonevaira@postecertifica.it. Nel messaggio indica la pagina interessata, l'operazione che stavi tentando, il dispositivo, il browser e, se possibile, la tecnologia assistiva utilizzata. Non inviare password, token o altri dati di accesso.",
            "To report an accessibility barrier or request help using a feature, use the public Help Center form or send a message to the certified email address (PEC) simonevaira@postecertifica.it. Include the affected page, the action you were attempting, your device, browser and, where possible, the assistive technology used. Do not send passwords, tokens or other sign-in credentials.")}
          {paragraph(it,
            "Il modulo pubblico non richiede la creazione di un account, ma può non essere temporaneamente disponibile. In alternativa è sempre possibile utilizzare la PEC indicata in questa dichiarazione.",
            "The public form does not require an account, but it may be temporarily unavailable. The PEC address stated in this declaration is available as an alternative contact channel.")}
        </>,
      },
      {
        id: "riferimenti",
        title: it ? "Riferimenti" : "References",
        content: <>
          {paragraph(it,
            "I riferimenti principali utilizzati per la progettazione e la valutazione sono le Web Content Accessibility Guidelines (WCAG) 2.2, livello AA, la norma EN 301 549 quando applicabile, il D.Lgs. 82/2022 e le Linee guida AgID sull'accessibilità dei servizi. Il riferimento normativo non rappresenta, da solo, una dichiarazione di conformità.",
            "The main references used for design and assessment are the Web Content Accessibility Guidelines (WCAG) 2.2, Level AA, EN 301 549 where applicable, Italian Legislative Decree 82/2022 and the AgID service accessibility guidelines. Referencing a standard does not, by itself, constitute a conformance claim.")}
          <p><a href="https://www.agid.gov.it/it/ambiti-intervento/accessibilita-usabilita" target="_blank" rel="noreferrer">AgID — Accessibilità e usabilità</a></p>
          <p><a href="https://www.normattiva.it/eli/id/2022/07/01/22G00089/CONSOLIDATED/20260101" target="_blank" rel="noreferrer">D.Lgs. 82/2022 — Normattiva</a></p>
        </>,
      },
    ],
  };

  const contact: Record<DocumentKind, { title: string; text: string }> = {
    privacy: {
      title: it ? "Contatto privacy" : "Privacy contact",
      text: it ? "Per esercitare i diritti o inviare richieste relative ai dati personali, utilizza la PEC o il recapito email indicati nell’informativa:" : "To exercise your rights or submit a personal-data request, use the PEC or email contact details stated in this notice:",
    },
    cookies: {
      title: it ? "Domande e contatti" : "Questions and contact",
      text: it ? "Per domande su questa informativa o sui cookie utilizzati da Vivarqo, puoi contattare il servizio privacy:" : "For questions about this notice or the cookies used by Vivarqo, you can contact the privacy team:",
    },
    terms: {
      title: it ? "Assistenza e comunicazioni" : "Support and notices",
      text: it ? "Per assistenza utilizza il modulo pubblico del Centro Assistenza. Per comunicazioni contrattuali e richieste relative ai dati personali:" : "For support, use the public Help Center form. For contractual communications and personal-data requests:",
    },
    accessibility: {
      title: it ? "Segnalazioni di accessibilità" : "Accessibility contact",
      text: it ? "Utilizza il modulo pubblico del Centro Assistenza e indica la barriera incontrata:" : "Use the public Help Center form and describe the barrier encountered:",
    },
  };

  return (
    <main className="legal-page">
      <header className="legal-header">
        <a className="legal-brand" href={it ? "/login" : "/en/login"} aria-label="Vivarqo">
          <span className="brand-mark" aria-hidden="true">V</span>
          <strong>Vivarqo</strong>
        </a>
        <div className="legal-header-actions">
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => navigate(it ? "/login" : "/en/login")}>
            {it ? "Accedi" : "Sign in"}
          </button>
          <button className="btn btn-primary btn-sm" type="button" onClick={() => navigate(it ? "/register" : "/en/register")}>
            {it ? "Crea account" : "Create account"}
          </button>
        </div>
      </header>



      <div className="legal-document-heading">
        <p className="legal-eyebrow">{it ? "VIVARQO · DOCUMENTAZIONE LEGALE" : "VIVARQO · LEGAL DOCUMENTATION"}</p>
        <h1>{title[kind]}</h1>
        <p className="legal-document-description">
          {kind === "cookies"
            ? (it ? "Questa informativa descrive i cookie e gli strumenti simili utilizzati da Vivarqo, le loro finalità e le modalità per gestirli." : "This notice describes the cookies and similar tools used by Vivarqo, why they are used and how to manage them.")
            : kind === "privacy"
              ? (it ? "Informazioni sul titolare, sui dati trattati, sulle finalità, sui fornitori e sui diritti delle persone che utilizzano Vivarqo." : "Information about the controller, data processed, purposes, service providers and the rights of people who use Vivarqo.")
              : kind === "terms"
                ? (it ? "Condizioni di accesso e utilizzo di Vivarqo, piani, pagamenti, rinnovi, diritti degli utenti e responsabilità." : "Terms governing access to and use of Vivarqo, plans, payments, renewals, user rights and responsibilities.")
                : kind === "accessibility"
                  ? (it ? "Dichiarazione del gestore sulle caratteristiche di accessibilità, sulle verifiche automatizzate e sui canali per segnalare eventuali barriere." : "The operator's statement about accessibility features, automated checks and channels for reporting barriers.")
                  : ""}
        </p>
        <div className="legal-document-meta" aria-label={it ? "Versione del documento" : "Document version"}>
          <span><strong>{it ? "Versione" : "Version"}</strong> {version[kind]}</span>
          <span><strong>{it ? "Aggiornamento" : "Updated"}</strong> {kind === "privacy" || kind === "terms" || kind === "cookies" ? (it ? "31 dicembre 2026" : "31 December 2026") : (it ? "12 dicembre 2026" : "12 December 2026")}</span>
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
            <a key={document.path} href={(it ? "" : "/en") + document.path + "/"} aria-current={document.kind === kind ? "page" : undefined}>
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
