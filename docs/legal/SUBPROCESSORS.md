# Registro fornitori e sub-responsabili — Vivarqo

**Versione:** 0.1-review · **Aggiornamento:** 10 dicembre 2026  
**Stato:** inventario ricavato dal repository; non è un elenco contrattuale approvato. Compilare ragione sociale, paese, DPA, sub-responsabili e regioni prima di pubblicare l'informativa o sottoscrivere DPA.

| Servizio / categoria | Evidenza nel codice e ruolo previsto | Stato / dati da verificare |
|---|---|---|
| VPS / hosting / container runtime | API, worker, PostgreSQL, Nginx e Caddy sono previsti in Docker Compose. Il provider infrastrutturale è un soggetto distinto dal titolare Vivarqo. | **Non identificato.** Inserire ragione sociale, paese del server, regioni, support access, DPA e retention log. |
| Database PostgreSQL | Archivia account, workspace, metadati dei file, sessioni e richieste privacy. Infrastruttura prevista sul VPS. | Il software DB è identificato; il provider e la regione fisica dipendono dal VPS non ancora identificato. |
| Object storage S3-compatible | Documenti, fotografie animali/uova ed export sono archiviati come oggetti privati. Il codice supporta AWS S3 o endpoint compatibili. | **Provider non selezionato/confermato.** Cloudflare R2 è stato valutato in conversazione ma non va indicato come attivo. Scegliere provider, paese/regione, DPA, versioning, replica e accessi. |
| Email transazionali | Provider selezionato da `EMAIL_PROVIDER`; production Compose ha default `brevo`, codice supporta anche `resend`. | **Provider effettivo da verificare sul server.** Verificare account, entità contrattuale, regioni, DPA, sub-responsabili e log di consegna. |
| Pagamenti | Stripe Checkout, Billing Portal e webhook per gli abbonamenti. I dati di carta sono gestiti dal checkout provider. | Verificare entità Stripe contrattuale, ruoli privacy, paese, DPA/termini, regioni e informazioni fiscali. Non qualificare automaticamente Stripe come sub-responsabile per tutti i trattamenti: ruolo da valutare per finalità. |
| Push notification | Web Push invia notifiche ai browser tramite endpoint scelti dal browser/dispositivo; il servizio worker gestisce i tentativi. | Identità dei servizi push dipende dai browser e dispositivi degli utenti (ad es. ecosistemi browser/OS). Elencare e descrivere correttamente i fornitori applicabili dopo audit. |
| Backup Restic off-site | Script Restic cifra client-side e invia dump PostgreSQL a un repository remoto. | **Destinazione non identificata** nel repository. Verificare storage provider, paese, account, cifratura, DPA, accessi e retention. La presenza dello script non dimostra l'attivazione del servizio. |
| Backup PostgreSQL locale | Dump custom in storage dedicato montato sul server, retention predefinita 30 giorni. | Non è un provider distinto; verificare disco, cifratura at-rest, accessi, località e controllo del mountpoint. |
| Error monitoring Sentry | `SENTRY_DSN` opzionale; invio eventi minimizzati dal backend se configurato. | **Non dichiarare attivo** senza DSN e account effettivi. Verificare piano, regione, entità contrattuale, DPA e retention. |
| Analytics / marketing | Il registro `OPTIONAL_COOKIE_SERVICES` è vuoto; nel frontend esaminato non risultano analytics/advertising SDK espliciti. | Nessun servizio facoltativo configurato nel codice esaminato. Verificare build reale, CDN, DNS e script esterni. |
| Prometheus / Alertmanager | Non inclusi nel Compose production; metriche disabilitate e Nginx restituisce 404 su `/metrics`. | Non attivi. Non aggiungerli al registro come fornitori correnti. |
| DNS / registrar | Dominio e Caddy sono previsti dalla configurazione, ma il registrar/DNS provider non è identificato. | Verificare provider, paese, log e accessi amministrativi. |

## Regole di gestione del registro

1. Prima di attivare un fornitore, raccogliere ragione sociale completa, paese, servizio, categorie di dati, regioni, sub-responsabili, DPA e meccanismi di trasferimento.
2. Determinare se il fornitore è responsabile, titolare autonomo o svolge ruoli diversi per attività diverse. Non classificare Stripe o un browser push provider automaticamente senza analisi.
3. Per i trattamenti in cui Vivarqo è responsabile, aggiornare DPA e allegato sub-responsabili, informare il cliente dei cambiamenti e gestire eventuali obiezioni.
4. Aggiornare informativa privacy, cookie notice e questo registro prima o contestualmente all'attivazione del nuovo servizio.
5. Conservare versione, data di approvazione, contratto/DPA, regione e responsabile interno della decisione.

## Dati ancora necessari per la pubblicazione

- Fornitore VPS/hosting e regione fisica effettiva.
- Provider S3 scelto, bucket, regione e piano di versioning/replica.
- Destinazione del repository Restic off-site.
- Provider email realmente selezionato.
- Entità Stripe contrattuale e ruolo per ogni flusso.
- Provider DNS/registrar e servizi CDN eventualmente attivi.
- Eventuale account Sentry e configurazione effettiva.
