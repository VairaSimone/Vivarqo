# Checklist di manutenzione legale e privacy — Vivarqo

**Aggiornamento:** 31 dicembre 2026  
**Stato:** le pagine pubbliche legali e privacy sono documenti ufficiali, versionati e pubblicati nell'applicazione.

## 1. Identità del titolare — BLOCCANTE

- [ ] Inserire nome completo o ragione sociale reale e forma giuridica.
- [ ] Inserire sede legale/domicilio professionale completo.
- [ ] Verificare codice fiscale e partita IVA, ove applicabile.
- [ ] Verificare email privacy, email assistenza, PEC e altri recapiti effettivi.
- [ ] Valutare se DPO/RPD sia obbligatorio o formalmente nominato.
- [ ] Confermare mercati, lingue offerte ed eventuali limiti di età.
- [ ] Non utilizzare identità, indirizzi, numeri fiscali o recapiti inventati.

## 2. Documentazione pubblicata e governance

- [x] Pagina Privacy aggiornata sulla base del codice, in italiano e inglese.
- [x] Pagina Cookie aggiornata su cookie sessione/CSRF, localStorage e service worker.
- [x] Termini aggiornati con prezzi, limiti, rinnovi, disdetta e recesso, in italiano e inglese.
- [x] Dichiarazione di accessibilità versione 1.0, senza claim non dimostrati di conformità, in italiano e inglese.
- [x] Modello DPA e allegati.
- [x] Registro sub-responsabili con provider non confermati evidenziati.
- [x] Registro interno dei trattamenti.
- [x] Policy di conservazione/cancellazione con distinzione fra codice implementato e proposte.
- [x] Procedura incident response/data breach.
- [ ] Programmare revisioni periodiche dei contenuti con i referenti legali e privacy.
- [x] Dati identificativi del titolare riportati nelle pagine legali pubbliche.

## 3. Fornitori e trasferimenti — BLOCCANTE

- [ ] Identificare VPS/hosting e regioni.
- [ ] Scegliere provider S3, bucket, regione, entità contrattuale e DPA.
- [ ] Identificare repository Restic off-site e paese.
- [ ] Confermare provider email effettivo (Brevo o Resend) e contratto.
- [ ] Verificare entità Stripe, ruolo privacy, DPA/termini e località.
- [ ] Identificare DNS/registrar, CDN e servizi di supporto.
- [ ] Verificare eventuale Sentry attivo e relativa configurazione.
- [ ] Verificare accessi remoti, sub-responsabili e trasferimenti extra SEE.
- [ ] Completare registro sub-responsabili e allegati al DPA.
- [ ] Confermare cifratura at-rest, versioning/replica S3 e restore DB+oggetti: non risultano automaticamente attivi dal repository.

## 4. Cookie e tecnologie

- [x] Cookie sessione e CSRF descritti con finalità e tempi di scadenza.
- [x] Tracker Umami caricato solo dopo opt-in; route allowlist e invio manuale senza dati account/workspace.
- [x] Preferenza statistiche granulare, rifiuto e revoca disponibili; versione cookie aggiornata a 1.1.
- [x] Umami self-hosted su database separato, senza porte pubbliche, telemetria disattivata e rotazione giornaliera dell'identificativo pseudonimo.
- [x] Informativa cookie e privacy e registro fornitori aggiornati in italiano e inglese.
- [ ] Verificare il dominio DNS `stats.vivarqo.it`, TLS, tracker, eventi e revoca sulla build production realmente pubblicata.
- [x] Definire e implementare nel branch una retention Umami di 365 giorni: job giornaliero a batch e snapshot Restic analytics latest-only separato dai backup applicativi.
- [ ] Verificare CI, esecuzione quotidiana in produzione, restore e comportamento in caso di fallimento del job.
- [ ] Approvare il periodo di 365 giorni come titolare e farne verificare proporzionalità e informativa da un professionista privacy.
- [ ] Completare l'audit sulla build e sul dominio reali: cookie, storage, richieste, CDN, script, error monitoring e widget.
- [ ] Identificare provider VPS/hosting, regione, entità contrattuale, DPA e accessi amministrativi prima della pubblicazione definitiva.

## 5. Contratti e consumer law — BLOCCANTE

- [x] Prezzi e quote confrontati con frontend, env e docs/billing.
- [x] Termini e informativa descrivono i quattro modelli QR a pagamento, i prezzi una tantum, l'assenza di rinnovo e il legame dello sblocco all'account.
- [ ] Verificare sul checkout reale che ogni ordine QR mostri chiaramente modello, prezzo totale, imposte applicabili, assenza di rinnovo e obbligo di pagamento prima della conferma.
- [ ] Definire con il consulente fiscale il trattamento IVA, l'eventuale inclusione nei prezzi pubblicati, gli adempimenti e i documenti commerciali/fiscali per ogni acquisto QR; il codice attuale non configura Stripe Tax né un comportamento fiscale definitivo.
- [x] Termini chiariscono che VAT/fiscalità devono essere verificati e non inventano inclusione/esclusione IVA.
- [x] Termini non dichiarano rinuncia automatica al recesso.
- [ ] Verificare il checkout reale, dati fiscali, IVA, fatture e soggetto che incassa.
- [ ] Valutare il D.Lgs. 206/2005, D.Lgs. 173/2021 e disciplina dei contenuti/servizi digitali per il modello B2C/B2B effettivo.
- [ ] Per i modelli QR digitali, valutare con il legale se la fornitura rientri nell'eccezione per contenuti digitali senza supporto materiale; non presumere la perdita del recesso per il solo sblocco. Se l'eccezione è applicabile e si intende invocarla, introdurre prima del checkout una dichiarazione separata per il consenso espresso all'avvio durante il periodo di recesso e il riconoscimento della perdita del diritto, registrarne testo/versione/data/ora e inviare conferma su supporto durevole.
- [ ] Verificare che il checkout e l'email transazionale confermino il contratto QR su supporto durevole con le informazioni precontrattuali necessarie.
- [ ] Implementare la funzione di recesso online ex art. 54-bis Codice del consumo per tutti i contratti a distanza conclusi mediante interfaccia online, compresi gli acquisti QR una tantum: accessibile e ben visibile per tutto il periodo utile, con conferma di nome, contratto e recapito elettronico, invio e conferma della dichiarazione, ricevuta durevole contenente testo, data e ora.
- [ ] Verificare che il pulsante di conferma dell'ordine comunichi chiaramente l'obbligo di pagamento e che il consumatore riceva la conferma del contratto e le informazioni precontrattuali su supporto durevole.
- [ ] Prima di abilitare l'avvio Premium immediato, raccogliere una richiesta espressa separata e versionata di avvio anticipato; conservare data, ora, versione e prova. Non confonderla con una rinuncia generalizzata al recesso.
- [ ] Pubblicare prezzo totale per periodo di fatturazione comprensivo di imposte, rinnovo, durata, modalità di disdetta, caratteristiche, limiti offline, compatibilità e garanzia legale del servizio digitale.
- [ ] Implementare un gate di nuova accettazione dei Termini 1.1 per gli account registrati prima del 31 dicembre 2026: il checkout QR attuale richiede una sessione autenticata ma non verifica la versione dei Termini accettata. Registrare versione, timestamp e prova dell'accettazione prima di consentire l'acquisto agli account esistenti.
- [ ] Definire come comunicare modifiche ai Termini e quando richiedere nuova accettazione agli account esistenti per le future modifiche.
- [ ] Verificare periodicamente la coerenza dei Termini, delle procedure di disdetta e recesso, dei rimborsi e delle responsabilità con i flussi effettivi del servizio.

## 6. Privacy operations e sicurezza

- [x] Centro privacy e richieste autenticate con storico di stato.
- [x] Backoffice privacy allowlisted tramite PRIVACY_ADMIN_EMAILS.
- [x] Cancellazione account che tenta cancellazione Stripe e storage prima dell'anonimizzazione.
- [ ] Definire identity check e SLA operativo per le richieste degli interessati.
- [ ] Definire e approvare la retention dei record di acquisto QR nel database applicativo: oggi restano associati al record utente pseudonimizzato dopo la cancellazione dell'account e non hanno una scadenza automatica specifica. Separare documenti contabili obbligatori dai riferimenti tecnici Stripe e implementare una procedura di minimizzazione/cancellazione.
- [ ] Implementare eventuali job di retention mancanti prima di dichiarare i periodi proposti come effettivi.
- [ ] Approvare DPA, registro trattamenti e procedure per i clienti titolari.
- [ ] Nominare referenti e canali incident response; verificare il flusso breach con i fornitori.
- [ ] Verificare cancellazione e restore coordinati DB/object storage/backup.

## 7. Accessibilità

- [x] Target interno WCAG 2.2 AA dichiarato come obiettivo, non certificazione.
- [ ] Valutare formalmente applicabilità del D.Lgs. 82/2022 e dell'eventuale esenzione microimpresa.
- [ ] Completare audit manuale tastiera, screen reader, zoom, contrasto e flussi principali.
- [ ] Registrare barriere, priorità, proprietari e remediation.
- [ ] Designare un referente e un canale accessibile per segnalazioni.

## 8. Allineamento prodotto e pubblicazione

- [ ] Verificare che il recapito PRIVACY_CONTACT_EMAIL sia presidiato.
- [ ] Impostare PRIVACY_ADMIN_EMAILS soltanto con account staff reali, verificati e autorizzati.
- [ ] Verificare che il provider email e il sender domain siano reali e funzionanti.
- [ ] Aggiornare versioni e date dei Termini solo insieme al flusso di nuova accettazione.
- [ ] Verificare l'adempimento degli obblighi online di recesso dell'art. 54-bis, in vigore dal 19 giugno 2026, prima di concludere contratti a distanza con consumatori.
- [x] Pagine legali pubbliche ufficiali pubblicate e versionate nel prodotto.
- [ ] Conservare copia versionata dei documenti approvati e le evidenze di accettazione.
- [ ] Allineare il testo italiano e inglese alla stessa versione effettivamente in vigore.
