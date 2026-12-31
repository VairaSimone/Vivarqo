# Policy di conservazione e cancellazione — Vivarqo

**Versione:** 0.2-review · **Aggiornamento:** 12 dicembre 2026  
**Stato:** il codice del branch configura una retention Umami di 365 giorni e backup analytics latest-only. CI, attivazione in produzione e approvazione del titolare/revisore privacy restano necessarie prima di dichiarare efficace la policy.

## 1. Principi

Conservare ogni categoria di dati soltanto per la finalità che la giustifica, con accessi limitati, scadenze documentate e cancellazione verificabile. Le scadenze tecniche del codice non sostituiscono la definizione dei termini legali applicabili a contabilità, richieste privacy, log di sicurezza e backup.

I periodi seguenti distinguono:
- **Implementato:** periodo o comportamento riscontrato nel codice.
- **Da definire:** nessuna retention automatica o durata unica ricavata dal repository.
- **Proposta:** obiettivo interno suggerito, che richiede approvazione e implementazione prima di essere dichiarato agli utenti.

## 2. Retention verificata nel codice

| Categoria | Comportamento verificato |
|---|---|
| Sessioni account | 30 giorni di inattività; rinnovo sotto 7 giorni residui; limite assoluto 90 giorni; worker rimuove sessioni scadute e quelle legate ad account eliminati. |
| Token verifica email | Scadenza 24 ore; token scaduti o consumati ripuliti dal worker. |
| Token reset password | Scadenza 60 minuti; token scaduti o consumati ripuliti dal worker. |
| Cookie CSRF | Durata 24 ore. |
| Export ZIP | Scadenza 24 ore; worker rimuove oggetto privato e record dopo la scadenza. |
| Import job | Ogni job ha `expiresAt`; il worker rimuove job scaduti non in elaborazione. Il periodo concreto dipende dalla logica che crea il job. |
| Tentativi Web Push | Record completati/falliti/non validi conservati per 90 giorni e poi eliminati dal worker. |
| Rate limit bucket | Record eliminati quando `resetAt` è trascorso. |
| Backup PostgreSQL locale | Default configurato a 30 giorni; può essere modificato tramite variabile ambiente. |
| Backup off-site Restic | Se configurato e attivo: 7 snapshot giornalieri, 5 settimanali e 12 mensili, con prune. L'attivazione e il repository remoto non sono ancora dimostrati dal codice. |
| Statistiche web Umami | Il job giornaliero elimina dal database dedicato gli eventi e i dati analitici più vecchi di 365 giorni, in batch da 5.000 righe. Comprende proprietà degli eventi, dati e collegamenti di sessione, sessioni orfane, replay e dati error-monitoring. Il job è eseguito prima del dump Umami dal backup host; il periodo è configurabile ma il valore predefinito è 365 giorni. |

## 3. Categorie senza retention completa verificata

| Categoria | Stato attuale / lacuna |
|---|---|
| Account eliminati (tombstone) | Il backend sostituisce l'identità con email tecnica `deleted+…@accounts-deleted.invalid` e conserva il record utente. Non è stato trovato un job di eliminazione dei tombstone. |
| Richieste privacy ed eventi | Persistono nel database; non è stata trovata una policy automatica di cancellazione. Le richieste restano disponibili nel backoffice. |
| Feedback/assistenza | I messaggi sono inoltrati via email; retention del mailbox provider e cancellazione dai sistemi mail da definire. |
| Log applicativi / reverse proxy / sistema operativo | Rotazione e retention dipendono dal server e dal provider; non ricavabili dal repository. |
| Documenti e foto degli account attivi | Conservati finché restano associati ai record. La cancellazione dell'account tenta la rimozione degli oggetti privati prima di cancellare i record principali. |
| Statistiche Umami e copie di backup | Il dump analytics è separato dai backup applicativi e Restic conserva un solo snapshot Umami, sostituito dopo la verifica del nuovo snapshot giornaliero. Se la pulizia o il backup falliscono, il precedente snapshot valido resta disponibile e può contenere dati più vecchi fino al successivo backup riuscito. | Definire un periodo di conservazione analytics, implementare cleanup di eventi/sessioni e verificare la cancellazione nei backup secondo la relativa policy. |
| Versioni oggetto S3 e replica | Dipendono dal provider e dalle policy del bucket; non si può dichiarare versioning o replica attivi. |
| Storico acquisti una tantum dei modelli QR nell'applicazione | Il modello dati conserva modello, stato, importo, valuta, riferimenti Checkout Session/PaymentIntent, scadenza e data di sblocco. Il flusso di cancellazione account pseudonimizza il record User ma non elimina le righe `qr_template_purchases`: restano quindi collegate al record pseudonimizzato. Non è presente un job o una scadenza automatica specifica per queste righe. Il periodo di conservazione e la minimizzazione dei riferimenti tecnici devono essere definiti e implementati prima delle vendite live. | 
| Dati del provider pagamenti | Stripe mantiene i dati propri secondo i contratti e gli obblighi applicabili; l'applicazione non controlla integralmente tali tempi. Distinguere tali dati dalle righe di acquisto conservate nel database Vivarqo. |

## 4. Obiettivi interni proposti (non ancora implementati)

I seguenti valori sono proposte da sottoporre ad approvazione del titolare e a verifica fiscale/legale. Non descrivono lo stato tecnico corrente e non devono essere presentati come già applicati.

| Categoria | Proposta | Condizione prima dell'uso |
|---|---|---|
| Tombstone account cancellati | Riesame dopo 12 mesi; cancellazione o anonimizzazione ulteriore quando non serve più la prova anti-riattivazione/anti-abuso. | Introdurre job, definire il minimo dato necessario e validare obblighi legali e antifrode. |
| Richieste privacy | Conservazione proposta 36 mesi dalla chiusura, salvo contenzioso o obbligo diverso. | Introdurre retention job e valutare contenuto, audit trail e minimizzazione. |
| Log di sicurezza applicativi | Conservazione proposta 90 giorni per log operativi, con estensione limitata per incidenti aperti. | Configurare rotazione log, accesso ristretto e cancellazione sul VPS e nei provider. |
| Log email provider | Conservazione secondo il contratto/provider, con target interno massimo 90 giorni salvo necessità documentata. | Verificare retention nel pannello del provider e log esportati. |
| Statistiche web Umami | 365 giorni configurati nel codice del branch; attivazione in produzione e approvazione del titolare ancora necessarie. | La pulizia usa batch e un ruolo PostgreSQL dedicato con soli privilegi SELECT/DELETE sulle tabelle analytics. Il dump Umami è latest-only e separato dai backup applicativi; verificare il timer, i restore e i fallimenti del job prima della pubblicazione definitiva. |
| Backup PostgreSQL locale | 30 giorni già configurati; verificare effettivo filesystem, cifratura e cleanup. | Confermare mount dedicato e spazio/capacità. |
| Backup off-site | Snapshot 7 daily / 5 weekly / 12 monthly previsti dallo script. | Attivare Restic, repository esterno, password protetta, accessi e restore drill. |
| Versioni S3 | Periodo di recuperabilità coerente con i backup DB, obiettivo interno 400 giorni da valutare. | Provider effettivo, versioning, replica, lifecycle e restore coordinato DB/oggetti. |

## 5. Cancellazione account: flusso operativo

1. Richiedere autenticazione recente tramite password corrente e conferma esplicita.
2. Tentare la cancellazione dell'abbonamento Stripe; se il provider non conferma, interrompere la cancellazione e aprire una richiesta di assistenza. Gli acquisti QR non sono abbonamenti e non richiedono una cancellazione Stripe ricorrente; i relativi record devono seguire una policy separata di minimizzazione e conservazione.
3. Identificare tutte le chiavi degli oggetti dell'account: documenti, foto animali/uova, import/export e file temporanei.
4. Cancellare gli oggetti privati; se una cancellazione fallisce, non eliminare i riferimenti DB e rendere l'operazione ritentabile.
5. Cancellare i dati gestionali, le sessioni, i token, le notifiche, le subscription push e i riferimenti.
6. Anonimizzare il record utente come tombstone tecnica.
7. Applicare la retention alle copie di backup e ai dati mantenuti per legge.
9. Per lo storico acquisti QR, definire il periodo distinto dei dati contabili da quello dei riferimenti tecnici Stripe; implementare minimizzazione/cancellazione automatica dei campi non più necessari e una procedura che conservi soltanto i documenti obbligatori o necessari alla tutela dei diritti.
8. Registrare esito e motivazione in modo minimizzato, senza conservare contenuti non necessari.

## 6. Ripristino e cancellazioni nei backup

Il ripristino di un backup può reintrodurre record che erano stati cancellati dopo la data dello snapshot. Il processo di restore deve quindi:
- identificare lo snapshot e il punto temporale degli oggetti S3 corrispondenti;
- ripristinare in ambiente isolato;
- riapplicare le cancellazioni di account e oggetti registrate successivamente allo snapshot, prima di riaprire l'ambiente;
- verificare che gli oggetti S3 non vengano resi nuovamente accessibili;
- documentare gli scostamenti e l'esito.

La cancellazione S3 con versioning può creare un delete marker senza distruggere le versioni precedenti. Il recupero deve mantenere coerenza tra storage e riferimenti PostgreSQL.

## 7. Responsabilità e revisione

Il titolare approva i periodi, assegna il responsabile operativo, verifica il job di cleanup e conserva evidenze di backup/restore. La policy va rivista quando cambiano funzionalità, contratti, fornitori, requisiti fiscali o normativa.
