# Registro fornitori e sub-responsabili — Vivarqo

**Versione:** 0.1-review · **Aggiornamento:** 10 dicembre 2026  
**Stato:** inventario ricavato dal repository; non è un elenco contrattuale approvato. Compilare ragione sociale, paese, DPA, sub-responsabili e regioni prima di pubblicare l'informativa o sottoscrivere DPA.

| Servizio / categoria | Evidenza nel codice e ruolo previsto | Stato / dati da verificare |
|---|---|---|
| VPS / hosting / container runtime | IONOS SE fornisce l'infrastruttura VPS sulla quale sono eseguiti API, worker, PostgreSQL, Nginx, Caddy, storage privato, Umami e backup locali. | Fornitore identificato: IONOS SE. Mantenere allineate regione/datacenter, prodotto, DPA e condizioni contrattuali con il server effettivamente acquistato. |
| Database PostgreSQL | Archivia account, workspace, metadati dei file, sessioni e richieste privacy. Infrastruttura prevista sul VPS. | Servizio autogestito dal titolare su infrastruttura IONOS SE; la regione fisica dipende dal datacenter del VPS acquistato. |
| Storage file privato | Con `PRIVATE_STORAGE_DRIVER=local`, documenti, fotografie animali/uova ed export risiedono nel volume Docker `private-data` sul VPS; non viene chiamato un provider object-storage esterno. Il codice mantiene un driver S3 opzionale. | Modalità locale predefinita su IONOS. Se si attiva S3, aggiungere il provider, paese/regione, DPA, versioning, replica e accessi prima di aggiornare l'informativa. |
| Email transazionali | Provider selezionato da `EMAIL_PROVIDER`; production Compose ha default `brevo`, codice supporta anche `resend`. Invia email di verifica/reset e comunicazioni di sicurezza, conferme di acquisto QR su supporto durevole, ricevute delle dichiarazioni di recesso e notifiche operative al gestore. | **Provider effettivo da verificare sul server.** Verificare account, entità contrattuale, regioni, DPA, sub-responsabili, log di consegna e capacità di dimostrare l'accettazione/invio delle comunicazioni contrattuali. |
| Pagamenti | Stripe Checkout e Billing Portal per gli abbonamenti; Checkout una tantum per i modelli QR; webhook per conferme, scadenze, pagamenti non riusciti, rimborsi e contestazioni; ricevute di pagamento Stripe se abilitate. I dati completi della carta sono gestiti dal checkout provider. | Verificare entità Stripe contrattuale, ruoli privacy per ciascun flusso, paese, DPA/termini, regioni, sub-responsabili e impostazioni delle ricevute. Non qualificare automaticamente Stripe come sub-responsabile per tutti i trattamenti: il ruolo va valutato per finalità e operazione. La configurazione IVA/fiscale e il soggetto che emette eventuali documenti fiscali devono essere confermati separatamente. |
| Push notification | Web Push invia notifiche ai browser tramite endpoint scelti dal browser/dispositivo; il servizio worker gestisce i tentativi. | Identità dei servizi push dipende dai browser e dispositivi degli utenti (ad es. ecosistemi browser/OS). Elencare e descrivere correttamente i fornitori applicabili dopo audit. |
| Backup Restic locale | Il job host archivia dump PostgreSQL e il volume `private-data` in un repository Restic cifrato sullo stesso filesystem VPS. | Repository locale su VPS IONOS, non off-site; verificare accessi root, password offline, cifratura, retention e restore drill. |
| Backup temporaneo PostgreSQL + file | Dump custom e archivio del volume privato sono creati temporaneamente in `/var/backups/vivarqo`, poi cifrati nel repository Restic locale e rimossi dopo verifica. | Stesso filesystem della VPS IONOS, non un disco separato. Verificare spazio libero, permessi root-only, retention e cifratura del repository. |
| Error monitoring Sentry | `SENTRY_DSN` opzionale; invio eventi minimizzati dal backend se configurato. | **Non dichiarare attivo** senza DSN e account effettivi. Verificare piano, regione, entità contrattuale, DPA e retention. |
| Analytics / statistiche web | Umami self-hosted, immagine `ghcr.io/umami-software/umami:3.5.1`, su container dedicato e database PostgreSQL separato (`vivarqo_umami`) nello stesso VPS. Il tracker viene caricato solo dopo opt-in e raccoglie pagine pubbliche/eventi selezionati. | Nessun provider analytics SaaS separato. Retention configurata a 365 giorni e snapshot Restic analytics latest-only. Mantenere aggiornata la regione del VPS IONOS, gli accessi amministrativi e i controlli operativi. Nessun pixel pubblicitario o tracciamento cross-site previsto. |
| Prometheus / Alertmanager | Non inclusi nel Compose production; metriche disabilitate e Nginx restituisce 404 su `/metrics`. | Non attivi. Non aggiungerli al registro come fornitori correnti. |
| DNS / registrar | Dominio e Caddy sono previsti dalla configurazione, ma il registrar/DNS provider non è identificato. | Verificare provider, paese, log e accessi amministrativi. |

## Regole di gestione del registro

1. Prima di attivare un fornitore, raccogliere ragione sociale completa, paese, servizio, categorie di dati, regioni, sub-responsabili, DPA e meccanismi di trasferimento.
2. Determinare se il fornitore è responsabile, titolare autonomo o svolge ruoli diversi per attività diverse. Non classificare Stripe o un browser push provider automaticamente senza analisi.
3. Per i trattamenti in cui Vivarqo è responsabile, aggiornare DPA e allegato sub-responsabili, informare il cliente dei cambiamenti e gestire eventuali obiezioni.
4. Aggiornare informativa privacy, cookie notice e questo registro prima o contestualmente all'attivazione del nuovo servizio.
5. Conservare versione, data di approvazione, contratto/DPA, regione e responsabile interno della decisione.

## Dati ancora necessari per la pubblicazione

- Regione fisica del datacenter IONOS effettivamente selezionato nel contratto/pannello del VPS.
- Eventuale provider S3, bucket, regione e piano di versioning/replica, soltanto se si cambia il driver da local a S3.
- Eventuale destinazione off-site del repository Restic: non è attiva nella configurazione locale gratuita.
- Provider email realmente selezionato.
- Entità Stripe contrattuale e ruolo per ogni flusso, inclusi abbonamenti, acquisti QR una tantum, ricevute, rimborsi e contestazioni.
- Provider DNS/registrar e servizi CDN eventualmente attivi.
- Eventuale account Sentry e configurazione effettiva.
