# Registro interno delle attività di trattamento — Vivarqo

**Versione:** 0.1-review · **Aggiornamento:** 10 dicembre 2026  
**Uso:** documento interno di accountability. Il titolare deve determinare se l'art. 30 GDPR impone il registro in base alla propria realtà organizzativa e alle eccezioni applicabili; il presente schema non sostituisce tale valutazione.

## 1. Identità e responsabilità

- Titolare della piattaforma: [identità legale del gestore Vivarqo da completare].
- Referente privacy: `PRIVACY_CONTACT_EMAIL` (valore attuale nel template: `simonevairavs@gmail.com`; verificare che sia presidiato).
- DPO/RPD: non risultante dal repository; indicare solo se nominato o richiesto.
- Responsabili interni: [assegnare nominativi/ruoli e sostituti].
- Data ultima revisione: 10 dicembre 2026.

## 2. Attività del titolare Vivarqo

| Attività | Interessati | Dati | Finalità | Base giuridica preliminare | Destinatari |
|---|---|---|---|---|---|
| Account e autenticazione | Utenti registrati | Nome, email, password hash, token/sessioni, preferenze, lingua, timezone, termini accettati | Erogare l'account e prevenire accessi abusivi | Contratto; legittimo interesse per sicurezza | VPS/DB, provider email per verifica e reset |
| Pagamenti e abbonamenti | Utenti abbonati | Customer/subscription ID, piano, stato, periodi, email | Checkout, rinnovo, disdetta, aggiornamento entitlement | Contratto; obblighi fiscali/contabili | Stripe e provider infrastrutturali |
| Acquisti una tantum dei modelli QR | Utenti che acquistano un modello di stampa | Account ID; modello; importo e valuta; Checkout Session ID; PaymentIntent ID; stato, date, rimborsi e contestazioni; email e riferimenti di conferma | Creare la sessione di pagamento, verificare l'incasso, sbloccare il modello per l'account, conservare lo storico acquisti e gestire rimborsi/contestazioni | Esecuzione del contratto, art. 6(1)(b); obblighi fiscali/contabili, art. 6(1)(c); prevenzione frodi e tutela dei diritti, art. 6(1)(f) nei limiti necessari | Stripe, provider email e hosting/DB Vivarqo |
| Accettazione dei Termini e richiesta di fornitura digitale immediata | Utenti registrati e acquirenti di modelli QR | User ID; versione e fonte dei Termini; data/ora di accettazione; riferimento acquisto/modello; eventuale testo/versione e timestamp della richiesta di fornitura immediata e del riconoscimento della perdita del recesso | Dimostrare la versione dei Termini accettata e la dichiarazione separata prestata o non prestata; determinare la sequenza di fornitura del contenuto digitale | Esecuzione del contratto, art. 6(1)(b); obbligo legale e tutela dei diritti, artt. 6(1)(c)/(f) quando applicabili | Vivarqo DB, provider email, Stripe per i dati di pagamento |
| Dichiarazioni online di recesso | Consumatori con acquisti QR o contratti Premium registrati | User ID; contratto e riferimento; data di conclusione; nome; email verificata; testo esatto della dichiarazione; data/ora server; stato; ricevuta e comunicazioni | Ricevere e registrare la dichiarazione, confermarne la trasmissione su supporto durevole e gestire i passaggi successivi | Esecuzione del contratto, art. 6(1)(b); obblighi legali e tutela dei diritti, artt. 6(1)(c)/(f) nei limiti applicabili | Vivarqo DB, provider email, personale autorizzato |
| Supporto e feedback | Utenti e mittenti dei form | Nome, email, messaggio, dati tecnici minimizzati | Rispondere e gestire le richieste | Contratto; legittimo interesse o misure precontrattuali | Provider email e hosting |
| Privacy requests | Utenti e interessati | Tipo richiesta, testo, stato, eventi, assegnatario e risposte | Gestire esercizio dei diritti e dimostrare il processo | Obbligo legale/legittimo interesse, da validare | VPS/DB, personale autorizzato |
| Sicurezza e rate limiting | Utenti e client | User-agent, HMAC IP, request id, timestamp, eventi | Prevenire abusi, investigare incidenti e proteggere il servizio | Legittimo interesse documentato | Hosting; eventuale Sentry se attivato |
| Notifiche push | Utenti che le attivano | Endpoint browser, chiavi subscription, preferenze e tentativi di consegna | Consegnare promemoria richiesti | Funzione richiesta; preferenze browser | Browser push services, VPS/DB |
| Statistiche web opzionali | Visitatori del sito pubblico | URL pubblico con UTM ammessi, titolo, referrer ridotto, user-agent, identificativo pseudonimo di sessione e dati approssimativi di browser/dispositivo/area | Misurare traffico e conversioni del sito; nessuna profilazione pubblicitaria | Consenso facoltativo e revocabile | Umami self-hosted su VPS, database PostgreSQL separato; provider hosting da identificare |
| Gestione workspace per conto clienti | Collaboratori, clienti, fornitori e altri soggetti inseriti dal cliente | Dati inseriti nei registri, documenti, immagini e note | Fornire le funzionalità richieste dal cliente | Istruzioni del titolare-cliente; art. 28 DPA | VPS, DB, object storage, backup, email/servizi effettivamente incaricati |

Basi giuridiche e ruoli sono preliminari: il titolare deve approvarli per ciascun flusso. Il rapporto relativo ai dati caricati nei workspace richiede un DPA quando Vivarqo opera come responsabile.

## 3. Trattamenti svolti per conto dei clienti

Per i dati personali che il cliente inserisce nei registri e nei documenti, il cliente normalmente determina finalità e mezzi. Vivarqo li tratta per erogare il workspace secondo istruzioni documentate. I dettagli di categorie di dati, interessati, durata, istruzioni, sicurezza e sub-responsabili devono essere indicati nel DPA e nel suo Allegato A.

## 4. Trasferimenti e fornitori

Consultare `SUBPROCESSORS.md`. Umami è self-hosted sulla stessa infrastruttura e non introduce un provider analytics SaaS separato; il trattamento resta però ospitato dal provider VPS da identificare. VPS, provider S3, repository Restic off-site e DNS/registrar non sono identificati nel repository. Il provider email effettivo dipende da `EMAIL_PROVIDER`; produzione Compose predefinisce Brevo, ma il server può essere configurato diversamente. Stripe e i browser push services devono essere analizzati per ruolo e trasferimenti per ciascuna finalità. Per Stripe distinguere abbonamenti ricorrenti, acquisti QR una tantum, ricevute, rimborsi e contestazioni. Non dichiarare localizzazione UE senza evidenza contrattuale e tecnica.

## 5. Misure di sicurezza

- Argon2id per password; token opachi e hash nel DB.
- Sessioni HttpOnly/SameSite, Secure in produzione, CSRF e revoca sessioni.
- Autorizzazione e separazione per account/workspace.
- Rate limit persistente, log minimizzati e controlli di ownership.
- Upload con verifica formato/magic bytes, limiti dimensione e chiavi casuali; download autenticato.
- Storage oggetti privato; bucket pubblico non previsto.
- Docker secrets file-backed e reti Docker isolate.
- Backup PostgreSQL locale e script Restic off-site; attivazione, cifratura a riposo del filesystem e replica storage da verificare.
- Service worker non memorizza le API private nella cache.
- Umami: tracker caricato solo dopo opt-in, route allowlist pubblica, soli eventi funnel ammessi, database dedicato e nessuna porta pubblica; telemetria e update check disattivati.
- Monitoraggio Prometheus/Alertmanager disattivato; Sentry opzionale.

Questa sezione descrive i controlli previsti nel software e nella configurazione documentata. La verifica del server reale è necessaria prima di presentare tutte le misure come operative.

## 6. Conservazione

Usare `DATA-RETENTION-AND-ERASURE.md`. Nel branch la retention Umami è configurata a 365 giorni, con pulizia quotidiana e snapshot analytics Restic latest-only separato dai backup applicativi; CI, attivazione in produzione e approvazione del titolare restano necessarie. Tombstone, richieste privacy, log server e versioni S3 richiedono decisioni ulteriori.

## 7. Revisione

Aggiornare il registro in caso di nuovi moduli, provider, finalità, trasferimenti, retention, incidenti significativi o cambiamenti al modello commerciale. Registrare data, revisore e motivazione delle modifiche.
