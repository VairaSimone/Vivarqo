# Accordo sul trattamento dei dati personali (DPA) — Vivarqo

**Versione:** 0.1-review · **Data:** 10 dicembre 2026  
**Stato:** modello contrattuale da completare e sottoscrivere; non è un accordo già in vigore.

> Questo modello si applica soltanto quando il cliente agisce come titolare del trattamento e Vivarqo tratta dati personali per suo conto. Non sostituisce la valutazione dei ruoli per ogni trattamento. Prima dell'uso devono essere identificati il titolare-cliente, il gestore di Vivarqo, gli allegati e i sub-responsabili effettivi.

## 1. Parti e ambito

**Titolare / Cliente:** [ragione sociale o nome, forma giuridica, indirizzo, codice fiscale/partita IVA, contatto privacy].

**Responsabile / Gestore Vivarqo:** [ragione sociale o nome, forma giuridica, indirizzo, codice fiscale/partita IVA, contatto privacy]. Questi dati devono coincidere con l'identità reale del gestore del servizio; non sono precompilati perché non risultano dal repository.

Il presente accordo disciplina il trattamento dei dati personali che il Responsabile effettua per conto del Titolare nell'erogazione del workspace Vivarqo. Non disciplina i trattamenti per i quali il gestore di Vivarqo determina autonomamente finalità e mezzi, quali gestione del proprio account, sicurezza della piattaforma, supporto, fatturazione e adempimenti propri.

## 2. Oggetto, durata e natura del trattamento

Il trattamento consiste nell'hosting, organizzazione, consultazione, conservazione, elaborazione, esportazione, cancellazione e messa a disposizione dei dati inseriti dal Titolare e dai suoi utenti autorizzati, per la durata del servizio e secondo le istruzioni documentate del Titolare.

Le operazioni effettivamente abilitate dipendono dai moduli e dalle funzioni utilizzate. Il Responsabile non utilizza i dati del workspace per advertising, vendita di dati o profilazione commerciale.

## 3. Tipologia di dati e interessati

Categorie di dati potenzialmente trattate: dati identificativi e di contatto, informazioni professionali, dati inseriti in schede e registri, note, documenti, immagini, dati di inventario e transazioni, informazioni relative a collaboratori, clienti, fornitori o altri soggetti inseriti dal Titolare.

Categorie di interessati: personale e collaboratori del Titolare, clienti, fornitori, referenti, contatti e altre persone i cui dati il Titolare inserisce nel workspace. Le informazioni relative agli animali non sono di per sé dati personali, ma possono essere associate a persone identificabili.

Il Titolare non deve inserire categorie particolari di dati personali o dati sanitari umani salvo che ciò sia strettamente necessario, lecito e previamente concordato per iscritto con il Responsabile.

## 4. Istruzioni documentate

Il Responsabile tratta i dati soltanto:
- per erogare le funzioni del servizio richieste dal Titolare;
- secondo le istruzioni documentate del Titolare, incluse quelle contenute nel contratto e nelle impostazioni del workspace;
- per adempiere a obblighi di legge applicabili al Responsabile, informando il Titolare prima del trattamento salvo divieto di legge;
- per sicurezza, prevenzione abusi e difesa di diritti, nei limiti consentiti e documentati.

Il Responsabile informa il Titolare se ritiene che un'istruzione violi il GDPR o altra normativa applicabile e può sospendere la parte interessata fino a chiarimento.

## 5. Riservatezza e autorizzati

Il Responsabile garantisce che le persone autorizzate al trattamento siano vincolate alla riservatezza, ricevano istruzioni adeguate e accedano ai dati soltanto nella misura necessaria alle proprie mansioni. Gli accessi amministrativi devono essere limitati, autenticati e revocati quando non più necessari.

## 6. Misure di sicurezza

Le misure tecniche e organizzative documentate nell'architettura applicativa comprendono, tra l'altro:
- password sottoposte ad hashing Argon2id e token opachi memorizzati come hash;
- sessioni con cookie HttpOnly, SameSite=Lax e Secure in produzione, revoca e scadenza;
- protezione CSRF, controlli di autorizzazione e rate limiting;
- separazione dei workspace e controlli di ownership;
- file privati con chiavi casuali, controlli di formato e dimensione e download autenticati;
- accesso ai segreti tramite file montati nei container, non tramite valori hardcoded nel codice;
- backup PostgreSQL e strumenti di backup cifrato off-site, la cui effettiva attivazione deve essere verificata sull'infrastruttura;
- service worker che non memorizza le API private nella cache.

Le misure dipendenti dall'infrastruttura — cifratura dei dischi, protezione del bucket, versioning/replica S3, restore off-site, firewall, logging e monitoraggio — devono essere verificate nel deployment. Il presente elenco descrive capacità e controlli progettati, non certifica che ogni controllo infrastrutturale sia già attivo.

## 7. Sub-responsabili

Il Titolare autorizza in via generale il ricorso ai sub-responsabili elencati nell'allegato B, previa verifica e aggiornamento dell'elenco. Il Responsabile impone ai sub-responsabili obblighi di protezione dei dati sostanzialmente equivalenti a quelli del presente accordo e rimane responsabile verso il Titolare per gli obblighi del sub-responsabile, nei limiti dell'art. 28 GDPR.

L'attuale repository non identifica ancora il provider VPS, il provider S3 effettivo e il destinatario del repository Restic. Tali soggetti non possono essere considerati approvati o aggiunti come sub-responsabili finché non vengono identificati con ragione sociale, paese, servizio e accordi applicabili.

Il Titolare deve essere informato delle modifiche proposte all'elenco con un preavviso ragionevole, così da poter sollevare obiezioni motivate.

## 8. Trasferimenti internazionali

Il Responsabile non effettua trasferimenti di dati fuori dallo SEE se non in base a istruzioni documentate e a un meccanismo previsto dal Capo V GDPR. Prima dell'attivazione devono essere registrati località, entità contrattuali, accessi remoti, sub-responsabili, decisioni di adeguatezza o garanzie appropriate e, ove necessario, valutazioni d'impatto del trasferimento.

Il presente modello non contiene una dichiarazione che i dati rimangano nell'UE: le regioni effettive devono essere verificate.

## 9. Assistenza al Titolare e diritti degli interessati

Tenendo conto della natura del trattamento, il Responsabile assiste il Titolare, nella misura ragionevole e tecnicamente possibile, con misure idonee per rispondere alle richieste di accesso, rettifica, cancellazione, limitazione, portabilità e opposizione. Il Responsabile inoltra al Titolare le richieste che riceve direttamente quando riguardano dati del workspace e non risponde nel merito senza istruzioni, salvo obbligo di legge.

## 10. Violazioni dei dati personali

Il Responsabile informa il Titolare senza ingiustificato ritardo dopo essere venuto a conoscenza di una violazione dei dati personali che riguarda il trattamento svolto per suo conto, fornendo le informazioni disponibili per consentire al Titolare di valutare gli obblighi di notifica e comunicazione. Il canale, i referenti e il termine operativo massimo devono essere compilati nell'allegato C; proposta operativa da valutare: prima segnalazione entro 24 ore dalla conferma ragionevole dell'incidente, con aggiornamenti successivi.

Il Titolare resta responsabile della valutazione e dell'eventuale notifica all'autorità di controllo entro 72 ore da quando ne è venuto a conoscenza, quando prevista dall'art. 33 GDPR, e della comunicazione agli interessati nei casi dell'art. 34.

## 11. Assistenza su DPIA, autorità e audit

Il Responsabile assiste il Titolare, nei limiti delle informazioni disponibili, per valutazioni d'impatto, consultazioni preventive e richieste dell'autorità di controllo. Mette a disposizione le informazioni necessarie a dimostrare il rispetto degli obblighi dell'art. 28 e consente audit ragionevoli, con preavviso, riservatezza, minimizzazione dei dati e modalità che non compromettano la sicurezza degli altri clienti.

## 12. Restituzione e cancellazione

Alla cessazione del servizio, il Titolare può esportare i dati secondo le funzioni disponibili prima della chiusura dell'account. Il Responsabile cancella o restituisce i dati personali trattati per conto del Titolare secondo la scelta documentata del Titolare, salvo obblighi legali di conservazione.

La cancellazione dai sistemi primari e dagli object storage deve essere coordinata con la retention dei backup. I dati presenti nelle copie di backup non sono necessariamente rimossi immediatamente e saranno sovrascritti o cancellati secondo la finestra di conservazione documentata nell'allegato C. Il Responsabile deve impedire il ripristino di dati cancellati nei sistemi attivi, salvo ripristino di emergenza controllato e successiva riapplicazione delle cancellazioni registrate.

## 13. Prevalenza e sottoscrizione

Il presente DPA integra i Termini di Vivarqo per i trattamenti descritti. In caso di conflitto sulle istruzioni e sulla protezione dei dati per conto del Titolare, prevale il presente accordo per la specifica attività di trattamento.

**Titolare / Cliente**  
Nome e qualifica: [DA COMPILARE]  
Data e firma: [DA COMPILARE]

**Responsabile / Gestore Vivarqo**  
Nome e qualifica: [DA COMPILARE]  
Data e firma: [DA COMPILARE]

---

## Allegato A — Descrizione del trattamento

- Oggetto: erogazione del workspace Vivarqo e delle funzionalità selezionate.
- Durata: durata del contratto, più le finestre di export, cancellazione e backup indicate nell'informativa e nella policy di retention.
- Interessati: collaboratori, clienti, fornitori e altri soggetti i cui dati siano inseriti dal Titolare.
- Dati: dati identificativi, contatti, dati professionali, note, documenti, immagini e registri inseriti dal Titolare.
- Operazioni: raccolta, registrazione, organizzazione, conservazione, consultazione, modifica, esportazione, comunicazione ai sub-responsabili autorizzati e cancellazione.

## Allegato B — Sub-responsabili

Usare il registro `docs/legal/SUBPROCESSORS.md`. Prima della sottoscrizione, completare per ciascun fornitore: ragione sociale, paese, ruolo, servizio, categorie di dati, località di trattamento, DPA e trasferimenti.

## Allegato C — Sicurezza, incidenti e retention

Usare `docs/legal/DATA-RETENTION-AND-ERASURE.md` e `docs/legal/INCIDENT-RESPONSE.md`, dopo aver approvato e implementato le parti contrassegnate come proposte o da verificare.
