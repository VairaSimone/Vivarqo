# Procedura di risposta agli incidenti e data breach — Vivarqo

**Versione:** 0.1-review · **Aggiornamento:** 10 dicembre 2026  
**Stato:** procedura operativa proposta; il gestore deve nominare responsabili, reperibilità e canali prima del rilascio.

## 1. Scopo e principi

La procedura disciplina segnalazione, triage, contenimento, analisi, recupero e valutazione delle violazioni di dati personali e degli incidenti di sicurezza. Si applica a API, worker, database, storage privato, backup, email, pagamenti, dispositivi amministrativi e fornitori.

Un incidente tecnico non è automaticamente una violazione di dati personali. Occorre valutare se vi sia stata distruzione, perdita, modifica, divulgazione non autorizzata o accesso non autorizzato a dati personali.

## 2. Ruoli da nominare

Prima dell'attivazione il gestore deve nominare:
- Incident Lead: coordina l'incidente e decide l'escalation.
- Privacy Lead: valuta la natura dei dati, il rischio per gli interessati e gli obblighi GDPR.
- Technical Lead: contenimento, analisi, ripristino e raccolta evidenze.
- Communications Lead: comunicazioni agli interessati, clienti, fornitori e autorità.
- Sostituti e reperibilità: [nominativi, recapiti e fasce di copertura da compilare].

Il contatto privacy pubblico è `PRIVACY_CONTACT_EMAIL`; non deve essere l'unico canale interno per incidenti urgenti. Definire un canale interno sicuro e monitorato.

## 3. Attivazione e priorità

Attivare la procedura in presenza di:
- accesso anomalo a account o workspace;
- credenziali, segreti o token esposti;
- perdita, divulgazione o alterazione di documenti o fotografie;
- compromissione VPS, container, database, storage o backup;
- invio errato di email o notifiche con dati personali;
- indisponibilità o perdita di dati che possa incidere sui diritti degli interessati;
- segnalazione di un fornitore o sub-responsabile.

Classificare inizialmente l'impatto come critico, alto, medio o basso considerando riservatezza, integrità, disponibilità, quantità e natura dei dati, numero e vulnerabilità degli interessati e possibilità di abuso.

## 4. Azioni immediate

1. Aprire un record incidente con data/ora UTC, segnalante, sistemi coinvolti, descrizione iniziale e livello provvisorio.
2. Preservare log, snapshot, identificativi di richiesta, eventi di autenticazione, metadati dei backup e prove. Non copiare inutilmente contenuti personali nei ticket.
3. Limitare l'accesso compromesso: revocare sessioni e token, disabilitare account/chiavi, ruotare i segreti coinvolti, isolare container/host o bucket quando necessario.
4. Non cancellare i log o ricostruire i sistemi prima di avere preservato le evidenze necessarie.
5. Verificare se il problema è circoscritto o si è propagato ad altri account, workspace, storage, backup o fornitori.
6. Registrare ogni decisione, intervento, responsabile e timestamp.

## 5. Valutazione GDPR

Il Privacy Lead documenta:
- natura della violazione e data in cui il titolare ne è venuto a conoscenza;
- categorie e volume approssimativo dei dati e degli interessati;
- conseguenze probabili e scenari di abuso;
- misure già adottate e ulteriori misure di mitigazione;
- valutazione del rischio per diritti e libertà delle persone;
- decisione motivata su notifica all'autorità e comunicazione agli interessati.

Quando una violazione presenta un rischio per i diritti e le libertà delle persone, il titolare notifica al Garante senza ingiustificato ritardo e, ove possibile, entro 72 ore da quando ne è venuto a conoscenza. Se la notifica è tardiva, ne indica i motivi. Quando la violazione presenta un rischio elevato, valuta la comunicazione senza ingiustificato ritardo agli interessati, salvo le eccezioni previste dal GDPR.

Ogni violazione di dati personali deve essere documentata, anche quando si decide motivatamente di non notificare.

## 6. Rapporti con clienti e responsabili

Quando Vivarqo agisce come responsabile per conto di un cliente, il gestore informa il cliente senza ingiustificato ritardo dopo aver avuto conoscenza di una violazione che riguarda i suoi dati. Il DPA deve definire canale, referenti e termine operativo massimo. Proposta da valutare e contrattualizzare: prima segnalazione entro 24 ore dalla conferma ragionevole dell'incidente, senza attendere la conclusione dell'indagine.

Se l'incidente coinvolge un sub-responsabile, richiedere immediatamente preservazione evidenze, perimetro, timeline, sistemi, dati coinvolti, misure e aggiornamenti.

## 7. Ripristino

Il Technical Lead:
- chiude la causa tecnica prima di riaprire l'accesso;
- verifica integrità del database e degli oggetti;
- ripristina da backup secondo la procedura documentata;
- riapplica cancellazioni e revoche successive allo snapshot;
- ruota segreti e credenziali esposti;
- rafforza monitoraggio e controlli;
- documenta RPO, RTO effettivi e perdita residua.

Non dichiarare un backup utilizzabile finché non è stata verificata la coerenza tra database e file oggetto.

## 8. Comunicazioni

Le comunicazioni devono essere accurate, tempestive, comprensibili e limitate alle informazioni necessarie. Non includere dettagli tecnici che facilitino un attacco in corso. Le comunicazioni agli interessati devono indicare almeno la natura della violazione, le conseguenze probabili, le misure adottate e un punto di contatto, nei limiti richiesti dal GDPR.

## 9. Chiusura e miglioramento

Entro la chiusura:
- completare timeline e registro della violazione;
- documentare la valutazione del rischio e le decisioni;
- identificare la causa radice;
- assegnare azioni correttive, proprietari e scadenze;
- aggiornare registro trattamenti, DPA, sub-responsabili e informative se necessario;
- svolgere una revisione post-incidente e conservare evidenze con accesso ristretto.

## 10. Contatti da compilare prima del rilascio

| Ruolo | Nome | Canale sicuro / telefono | Sostituto |
|---|---|---|---|
| Incident Lead | [DA COMPILARE] | [DA COMPILARE] | [DA COMPILARE] |
| Privacy Lead | [DA COMPILARE] | [DA COMPILARE] | [DA COMPILARE] |
| Technical Lead | [DA COMPILARE] | [DA COMPILARE] | [DA COMPILARE] |
| Communications Lead | [DA COMPILARE] | [DA COMPILARE] | [DA COMPILARE] |
