# Informativa sul trattamento dei dati personali — Vivarqo

**Versione:** 1.0-review  
**Aggiornamento:** 10 dicembre 2026  
**Stato:** bozza completa per revisione; non efficace fino all'approvazione e al completamento dei dati identificativi del titolare.

> **Dati da completare prima della pubblicazione:** nome o ragione sociale del titolare, forma giuridica, indirizzo geografico completo, codice fiscale e partita IVA ove applicabile, eventuale PEC, recapito telefonico se richiesto, identificazione dei fornitori effettivi e regioni di trattamento. Tali dati non sono contenuti nel repository e non vengono inventati.

## 1. Titolare e contatti

Il titolare del trattamento è il soggetto giuridico o la persona fisica che gestisce Vivarqo. Inserire qui la denominazione o il nome completo, la forma giuridica, la sede o il domicilio professionale, il codice fiscale, la partita IVA ove applicabile e i recapiti. DPO/RPD: indicare i contatti soltanto se formalmente nominato o richiesto dalla legge.

Il recapito privacy pubblico è quello configurato tramite `PRIVACY_CONTACT_EMAIL` e mostrato nell'applicazione. Per l'assistenza generale è disponibile il modulo pubblico del Centro Assistenza. Il recapito privacy non sostituisce i dati identificativi e geografici del titolare.

## 2. Ruoli privacy

Vivarqo opera come **titolare autonomo** per i dati relativi agli account, all'autenticazione, alla sicurezza della piattaforma, all'assistenza, alla gestione del servizio e alla fatturazione, perché determina finalità e mezzi di questi trattamenti.

Quando un cliente utilizza il proprio workspace per registrare dati personali di collaboratori, clienti, fornitori o altri interessati, il cliente determina le finalità e Vivarqo tratta tali dati per fornire il servizio, secondo istruzioni documentate e un accordo sul trattamento dei dati (DPA). Il ruolo effettivo dipende dal trattamento concreto. Il cliente deve verificare di avere una base giuridica e un'informativa adeguate verso le persone i cui dati inserisce.

## 3. Categorie di dati

- **Account e autenticazione:** nome visualizzato, email, lingua, fuso orario, hash della password, stato di verifica email, versione e data di accettazione dei Termini, token di sessione memorizzati come hash e dati tecnici di sessione. Le password sono sottoposte ad hashing Argon2id e non sono conservate in chiaro.
- **Workspace:** schede di animali e altri soggetti gestiti, identificativi, specie, genealogia, cure, alimentazioni, pesi, mute, salute animale, riproduzione, incubazione, inventario, attività, note, dati economici, documenti, fotografie, registri e dati relativi ai collaboratori.
- **Documenti e media:** PDF, JPEG, PNG e WebP, metadati, nome originale, dimensione, categoria, note, scadenze e riferimenti di archiviazione. La configurazione production predefinita salva i file con chiavi casuali in uno storage privato persistente gestito dal VPS (volume Docker); il database conserva i riferimenti e i metadati. Il driver S3 è opzionale.
- **Pagamenti e assistenza:** identificativi cliente e abbonamento Stripe, piano, stato e periodo di fatturazione; nome, email e messaggi inviati attraverso i moduli di assistenza; richieste privacy e relativo storico di gestione. I dati completi della carta sono raccolti dal checkout del provider di pagamento e non sono previsti nel database applicativo.
- **Dati tecnici:** user-agent, hash HMAC dell'indirizzo IP nelle sessioni, timestamp, identificativi di richiesta, eventi di sicurezza, tentativi di notifica e dati diagnostici strettamente necessari.
- **Statistiche facoltative del sito:** se acconsenti, Umami riceve le visite alle sole pagine pubbliche, il titolo della pagina, il referrer limitato all'origine (e al percorso per link interni), i parametri UTM ammessi e gli eventi selezionati del percorso di registrazione con il solo piano scelto. Per generare un identificativo pseudonimo di sessione che ruota giornalmente, Umami elabora l'indirizzo IP insieme allo user-agent; l'IP non è memorizzato come campo della statistica. Possono essere ricavati dati approssimativi su browser, sistema operativo, dispositivo e area geografica. Non vengono inviati nome, email, ID account, dati del workspace o informazioni sugli animali.

I dati relativi alla salute degli animali non sono, di per sé, dati sanitari di una persona. Gli utenti non devono inserire dati sanitari umani, categorie particolari o dati di terzi non necessari nei campi liberi.

## 4. Finalità e basi giuridiche

| Finalità | Base giuridica indicativa da validare sul trattamento concreto |
|---|---|
| Registrazione, verifica email, autenticazione, workspace, documenti, import/export e funzioni richieste | Esecuzione del contratto o misure precontrattuali |
| Pagamenti, abbonamenti e gestione degli addebiti | Esecuzione del contratto |
| Obblighi amministrativi, fiscali e contabili | Obbligo legale |
| Sicurezza, prevenzione abusi, rate limiting, gestione incidenti e continuità | Legittimo interesse documentato e bilanciato |
| Notifiche push richieste dall'utente | Funzione richiesta dall'utente e preferenze espresse nel browser/app |
| Statistiche facoltative delle pagine pubbliche tramite Umami | Consenso facoltativo e revocabile, previa scelta positiva nel pannello cookie |
| Assistenza e gestione delle richieste privacy | Contratto, obbligo legale o legittimo interesse documentato, secondo il caso |

Non è configurato un sistema di newsletter, advertising o profilazione commerciale. Le statistiche Umami non sono usate per pubblicità o profilazione commerciale e restano disattivate fino al consenso facoltativo. La scelta può essere revocata in qualsiasi momento; la revoca interrompe la raccolta successiva ma non elimina i dati già raccolti. Non viene utilizzato un consenso privacy generico per trattamenti necessari all'erogazione del servizio. Le basi giuridiche devono essere confermate dal titolare per ogni flusso.

## 5. Conferimento dei dati

Email, credenziali e dati indispensabili all'account sono necessari per registrazione, verifica e accesso. I dati necessari a una funzione sono richiesti quando l'utente decide di utilizzarla. Il mancato conferimento dei dati indispensabili impedisce di fornire la funzione o concludere il contratto; i campi non obbligatori possono essere lasciati vuoti.

L'utente deve caricare soltanto dati che è autorizzato a trattare e non deve inserire dati di terzi non necessari o informazioni riservate in campi pubblici.

## 6. Destinatari e fornitori

I dati possono essere trattati da personale autorizzato e da fornitori tecnici nei limiti necessari. L'architettura prevede API, worker e PostgreSQL gestiti in container Docker, file privati persistenti sul VPS, invio email transazionale, Stripe per i pagamenti, backup Restic cifrati conservati sullo stesso VPS e servizi browser push. Le statistiche facoltative sono gestite da Umami self-hosted, che utilizza un database PostgreSQL separato sullo stesso VPS e non introduce un ulteriore fornitore SaaS di analytics. Il driver S3 è opzionale e non è attivo nella configurazione predefinita.

Il repository non identifica ancora la società che fornisce il VPS/hosting né il gestore DNS. Queste entità e i relativi paesi devono essere inseriti nel registro dei sub-responsabili prima della pubblicazione definitiva. Se in futuro viene attivato S3, anche quel provider dovrà essere identificato.

Il provider email è selezionato tramite `EMAIL_PROVIDER`: il Compose di produzione usa Brevo come valore predefinito, mentre il codice supporta anche Resend. Il provider realmente attivo dipende dalla configurazione del server. Stripe gestisce checkout e portale abbonamenti; il suo ruolo privacy e l'entità contrattuale applicabile devono essere verificati nell'account Stripe. Sentry è opzionale e non va indicato come attivo se `SENTRY_DSN` non è configurato. Prometheus e Alertmanager non sono attualmente inclusi nell'infrastruttura di produzione.

I servizi push dei browser possono ricevere endpoint e payload cifrati per consegnare le notifiche; il destinatario effettivo varia in base al browser e al dispositivo. Il payload applicativo evita nomi degli animali, titoli personalizzati e dettagli sanitari.

Umami è raggiungibile dall'applicazione tramite un percorso same-origin e dal pannello di amministrazione tramite un sottodominio dedicato. Il tracker viene caricato soltanto dopo consenso e raccoglie soltanto pagine pubbliche e gli eventi descritti nella sezione 3. L'indirizzo IP è elaborato per calcolare l'identificativo pseudonimo di sessione; può inoltre comparire nei log tecnici dell'infrastruttura. La società che fornisce il VPS/hosting e la regione fisica restano da identificare e verificare: l'assenza di un fornitore analytics esterno non significa che l'hosting sia privo di responsabilità o di trattamento dati.

## 7. Luogo del trattamento e trasferimenti

La regione effettiva del database, dei file privati e dei backup coincide con quella dell'infrastruttura VPS configurata; il fornitore, la regione fisica e gli eventuali accessi di supporto devono essere verificati nel contratto e nel pannello del provider. Email, Stripe, DNS e servizi push seguono le rispettive configurazioni e contratti. Non viene dichiarato che tutti i dati restino nello Spazio economico europeo senza verificare tutti i fornitori e i relativi sub-responsabili.

Prima dell'attivazione devono essere verificate località, entità contrattuali, sub-responsabili e trasferimenti fuori SEE. Quando necessario, i trasferimenti devono basarsi su una decisione di adeguatezza o su garanzie appropriate, come le clausole contrattuali tipo, con valutazione delle misure supplementari applicabili.

## 8. Tempi di conservazione

- Sessioni applicative: 30 giorni di inattività, con limite assoluto di 90 giorni; le sessioni scadute vengono rimosse dal worker.
- Token di verifica email: 24 ore; token di reset password: 60 minuti. Token scaduti o consumati vengono rimossi dal worker.
- Cookie CSRF: 24 ore.
- Esportazioni ZIP: scadenza di 24 ore; il worker rimuove l'oggetto privato e il relativo record dopo la scadenza.
- Importazioni e relative anteprime/report: la data di scadenza è registrata nel job e il worker elimina i job scaduti; il periodo specifico è impostato alla creazione del job.
- Tentativi di consegna Web Push completati, falliti o non più validi: 90 giorni.
- Statistiche Umami: il database viene ripulito quotidianamente mantenendo gli ultimi 365 giorni di eventi e dati analitici. Il dump analytics è separato dai backup applicativi e viene mantenuto in un solo snapshot Restic, sostituito dopo la verifica del nuovo backup. Se la pulizia o il backup non riescono, l'ultimo snapshot valido può temporaneamente contenere dati più vecchi di 365 giorni. La configurazione è subordinata all'attivazione in produzione e all'approvazione del titolare.
- Backup production: snapshot Restic cifrati con retention di 7 giornalieri, 5 settimanali e 12 mensili, quando il timer systemd è attivo. Ogni snapshot include i dump PostgreSQL di Vivarqo e Umami e i file privati. I dati analitici cancellati dal database primario possono restare nelle copie di backup fino alla scadenza dello snapshot.
- Richieste privacy, log del server, record contabili del provider di pagamento e tombstone tecnico creato alla cancellazione dell'account: criteri distinti che il titolare deve approvare e configurare prima di dichiarare la cancellazione completa da tutti i sistemi.

Il repository Restic è conservato sullo stesso filesystem della VPS: non è una copia off-site e non protegge dalla perdita del disco o dell'host. I backup possono contenere dati già cancellati dai sistemi primari fino alla scadenza delle copie. Se viene attivato il driver S3, la protezione degli oggetti richiede una procedura separata.

## 9. Diritti degli interessati

Nei limiti previsti dal GDPR puoi chiedere accesso, rettifica, cancellazione, limitazione, portabilità e opposizione; puoi inoltre revocare il consenso quando il trattamento si basa sul consenso, senza pregiudicare la liceità del trattamento precedente. Puoi presentare reclamo al Garante per la protezione dei dati personali o all'autorità di controllo competente.

Le richieste possono essere inviate al recapito privacy oppure attraverso il Centro privacy autenticato dell'applicazione. Le richieste sono tracciate per stato e cronologia. Il titolare risponde, di regola, entro un mese; in casi complessi il termine può essere esteso di ulteriori due mesi, informando l'interessato entro il primo mese. Può essere richiesta un'informazione aggiuntiva proporzionata per verificare l'identità.

## 10. Cancellazione dell'account

La cancellazione dell'account richiede la password corrente e una conferma esplicita. Il backend tenta prima di annullare l'abbonamento Stripe, rimuove i file privati e cancella i principali record gestionali, le sessioni, le notifiche e i riferimenti ai documenti; infine sostituisce l'identità dell'account con un record tecnico pseudonimizzato. Se la cancellazione dei file o l'annullamento dell'abbonamento non riescono, l'operazione non viene completata.

Le copie di backup e gli archivi di terzi non vengono riscritti istantaneamente dalla cancellazione operativa: seguono le rispettive finestre di retention e le regole del fornitore. I documenti soggetti a obbligo legale di conservazione possono essere mantenuti nella misura strettamente necessaria.

## 11. Sicurezza e decisioni automatizzate

Il codice include hash Argon2id delle password, token casuali memorizzati come hash, cookie HttpOnly/SameSite e Secure in produzione, protezione CSRF, controlli di autorizzazione, rate limiting, upload limitati per formato e dimensione e accesso autenticato ai file privati. Il service worker memorizza la shell e gli asset statici e non intercetta le API né la rotta delle metriche.

Non si dichiarano come già attive cifratura del disco, replica S3, monitoraggio Prometheus/Alertmanager o un particolare provider VPS: tali controlli dipendono dalla configurazione infrastrutturale e devono essere verificati sul server reale. Il servizio non adotta decisioni automatizzate o profilazione che producano effetti giuridici o analogamente significativi sull'utente.

## 12. Minori e aggiornamenti

Vivarqo è un gestionale destinato a persone in grado di assumere obblighi contrattuali e non è progettato per essere rivolto ai minori. Le condizioni di accesso per eventuali utenti minorenni devono essere definite dal gestore prima del lancio.

La versione e la data di aggiornamento dell'informativa sono riportate nell'intestazione. Modifiche sostanziali saranno comunicate con modalità adeguate.

## 13. Riferimenti

Regolamento (UE) 2016/679 (GDPR), Codice in materia di protezione dei dati personali e normativa applicabile in materia di comunicazioni elettroniche. Il testo deve essere verificato rispetto ai trattamenti effettivi e ai contratti con i fornitori.
