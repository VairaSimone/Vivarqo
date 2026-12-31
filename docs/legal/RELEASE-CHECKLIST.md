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
- [x] Per le operazioni territorialmente rilevanti in Italia coperte dal regime forfetario dichiarato dal gestore, i Termini chiariscono che non viene esercitata la rivalsa IVA: non è un'aliquota IVA dello 0% e il checkout non aggiunge una riga IVA nazionale.
- [ ] Il checkout QR attuale NON raccoglie né verifica il Paese di fatturazione e NON blocca tecnicamente i pagamenti di consumatori esteri; non applica Stripe Tax né calcola IVA estera. Prima di accettare o promuovere vendite transfrontaliere, verificare la qualificazione del template come contenuto/servizio digitale, il luogo di imposizione, la soglia UE applicabile e l'eventuale OSS; poi implementare un controllo geografico e/o il corretto calcolo fiscale. La sola formulazione dei Termini non costituisce un blocco tecnico.
- [ ] Verificare con il consulente fiscale gli adempimenti e i documenti fiscali/commerciali per gli acquisti QR: la ricevuta Stripe di pagamento non equivale automaticamente a fattura o documento commerciale italiano.
- [x] Termini non dichiarano rinuncia automatica al recesso.
- [ ] Verificare il checkout reale, dati fiscali, IVA, fatture e soggetto che incassa.
- [ ] Valutare il D.Lgs. 206/2005, D.Lgs. 173/2021 e disciplina dei contenuti/servizi digitali per il modello B2C/B2B effettivo.
- [x] Nel checkout QR è presente un consenso separato, esplicito e facoltativo all'avvio immediato, con testo/versione/data/ora conservati; il pagamento resta possibile senza consenso e in assenza di prova non si presume la perdita del recesso.
- [ ] Ottenere una valutazione legale sull'applicabilità dell'eccezione per contenuti digitali senza supporto materiale e sull'esatta formulazione della dichiarazione; verificare che la fornitura inizi soltanto dopo la conferma del pagamento e che l'email durevole sia effettivamente consegnata.
- [ ] Verificare sul checkout reale modello, prezzo totale, obbligo di pagamento, assenza di rinnovo e informazioni precontrattuali; verificare la consegna dell'email transazionale su supporto durevole con ordine, prezzo, pagamento e, se presente, dichiarazione di consenso.
- [x] Implementare nel branch la funzione online di recesso per gli acquisti QR e i contratti Premium registrati: elenco contratti, azione «Recedere dal contratto qui», riepilogo e conferma, nome/email verificati, dichiarazione inequivocabile, timestamp server e ricevuta email su supporto durevole.
- [ ] Verificare con il legale che visibilità, durata, usabilità e contenuti soddisfino integralmente l'art. 54-bis; testare il flusso reale su desktop/mobile e verificare consegna effettiva della ricevuta. La gestione di rimborsi e cessazione del servizio dopo la dichiarazione è ancora operativa/manuale e deve avere un responsabile e una procedura.
- [ ] Verificare che il pulsante di conferma dell'ordine comunichi chiaramente l'obbligo di pagamento e che il consumatore riceva la conferma del contratto e le informazioni precontrattuali su supporto durevole.
- [ ] Prima di abilitare l'avvio Premium immediato, raccogliere una richiesta espressa separata e versionata di avvio anticipato; conservare data, ora, versione e prova. Non confonderla con una rinuncia generalizzata al recesso.
- [ ] Pubblicare prezzo totale per periodo di fatturazione comprensivo di imposte, rinnovo, durata, modalità di disdetta, caratteristiche, limiti offline, compatibilità e garanzia legale del servizio digitale.
- [x] Implementare il gate di nuova accettazione dei Termini 1.1 per gli account precedenti al 31 dicembre 2026: il backend blocca le API protette fino all'accettazione e registra versione, timestamp e fonte; il frontend mostra il flusso di lettura e conferma.
- [ ] Testare migrazioni e login di account preesistenti in staging e verificare i casi di logout, cancellazione account, export e richieste privacy durante il gate.
- [ ] Definire come comunicare modifiche ai Termini e quando richiedere nuova accettazione agli account esistenti per le future modifiche.
- [ ] Verificare periodicamente la coerenza dei Termini, delle procedure di disdetta e recesso, dei rimborsi e delle responsabilità con i flussi effettivi del servizio.

## 6. Privacy operations e sicurezza

- [x] Centro privacy e richieste autenticate con storico di stato.
- [x] Backoffice privacy allowlisted tramite PRIVACY_ADMIN_EMAILS.
- [x] Cancellazione account che tenta cancellazione Stripe e storage prima dell'anonimizzazione.
- [ ] Definire identity check e SLA operativo per le richieste degli interessati.
- [x] Implementare nel branch lo scollegamento da account/tombstone delle evidenze QR, accettazioni Termini, dichiarazioni di recesso e contratti Premium; cancellare gli URL temporanei Checkout e applicare una scadenza tecnica di dieci anni con cleanup a batch.
- [ ] Approvare con consulente fiscale e professionista privacy il termine applicabile e i singoli campi realmente necessari; non presumere che tutti i riferimenti tecnici Stripe siano documenti contabili soggetti a dieci anni.
- [ ] Verificare in staging/produzione che il worker di retention sia attivo, che le nuove migrazioni siano applicate e che i job di cleanup rimuovano solo record scollegati e scaduti, preservando pagamenti contestati e dichiarazioni in gestione.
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
- [ ] Prima di abilitare vendite live, verificare in produzione il percorso online art. 54-bis, la visibilità per tutto il periodo utile, la ricevuta email, il presidio operativo delle dichiarazioni e il trattamento dei contratti Premium storici non ricostruibili dalla migration iniziale.
- [x] Pagine legali pubbliche ufficiali pubblicate e versionate nel prodotto.
- [ ] Conservare copia versionata dei documenti approvati e le evidenze di accettazione.
- [ ] Allineare il testo italiano e inglese alla stessa versione effettivamente in vigore.
