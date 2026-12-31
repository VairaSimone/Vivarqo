# Policy di conservazione e cancellazione — Vivarqo

**Versione:** 0.3-review · **Aggiornamento:** 31 dicembre 2026  
**Stato:** questa revisione descrive il comportamento implementato nel branch. L'effettiva entrata in esercizio richiede CI verde, migrazioni applicate, verifica del worker in produzione e approvazione del titolare/revisore privacy. Non è una determinazione fiscale o un parere legale.

## 1. Principi

Conservare ogni categoria di dati soltanto per la finalità che la giustifica, con accessi limitati, scadenze documentate e cancellazione verificabile. Le scadenze tecniche del codice non sostituiscono la definizione degli obblighi legali applicabili a contabilità, richieste privacy, log di sicurezza e backup.

I periodi seguenti distinguono:
- **Implementato nel branch:** comportamento verificabile nel codice e nelle migrazioni.
- **Da verificare in produzione:** migrazione applicata, worker attivo, log e prove di cancellazione non ancora verificati nell'ambiente live.
- **Da approvare:** periodo tecnico proposto che richiede conferma del titolare e valutazione professionale della base giuridica e dei dati effettivamente necessari.

## 2. Retention verificata nel codice

| Categoria | Comportamento implementato nel branch |
|---|---|
| Sessioni account | 30 giorni di inattività; rinnovo sotto 7 giorni residui; limite assoluto 90 giorni; worker rimuove sessioni scadute e quelle legate ad account eliminati. |
| Token verifica email | Scadenza 24 ore; token scaduti o consumati ripuliti dal worker. |
| Token reset password | Scadenza 60 minuti; token scaduti o consumati ripuliti dal worker. |
| Cookie CSRF | Durata 24 ore. |
| Export ZIP | Scadenza 24 ore; worker rimuove oggetto privato e record dopo la scadenza. |
| Import job | Ogni job ha `expiresAt`; il worker rimuove job scaduti non in elaborazione. Il periodo concreto dipende dalla logica che crea il job. |
| Tentativi Web Push | Record completati/falliti/non validi conservati per 90 giorni e poi eliminati dal worker. |
| Rate limit bucket | Record eliminati quando `resetAt` è trascorso. |
| Job di cancellazione oggetti privati completati | Conservati per 30 giorni dalla data di completamento, poi rimossi dal worker. |
| Acquisti QR, accettazioni Termini e contratti Premium collegati ad account attivi | Conservati finché l'account è attivo e per il tempo necessario alla gestione del rapporto. Il codice non applica una scadenza automatica mentre il rapporto è attivo. |
| Evidenze commerciali dopo cancellazione account | QR purchases, Terms acceptances, consumer withdrawals e subscription contracts vengono scollegati dall'account/tombstone; i riferimenti Checkout URL e return path vengono cancellati dagli acquisti QR. Il worker elimina i record scollegati alla scadenza tecnica di 10 anni. Le contestazioni QR ancora aperte non vengono eliminate. Anche le dichiarazioni di recesso in stato `received` o `processing` e i relativi contratti QR/Premium restano conservati oltre la scadenza finché la dichiarazione non passa a uno stato terminale. |
| Backup PostgreSQL locale | Default configurato a 30 giorni; può essere modificato tramite variabile ambiente. |
| Backup off-site Restic | Se configurato e attivo: 7 snapshot giornalieri, 5 settimanali e 12 mensili, con prune. L'attivazione e il repository remoto non sono dimostrati dal codice applicativo. |
| Statistiche web Umami | Il job giornaliero elimina dal database dedicato gli eventi e i dati analitici più vecchi di 365 giorni, in batch da 5.000 righe. Comprende proprietà degli eventi, dati e collegamenti di sessione, sessioni orfane, replay e dati error-monitoring. Il job è eseguito prima del dump Umami dal backup host; il periodo è configurabile ma il valore predefinito è 365 giorni. |

## 3. Evidenze commerciali e privacy dopo la cancellazione

La cancellazione self-service non mantiene i record commerciali collegati al tombstone dell'account. Prima dell'aggiornamento del record utente, il backend scollega in modo atomico:
- `qr_template_purchases`: conserva modello, importo, valuta, stato, identificativi Stripe, prova dell'eventuale consenso digitale e date necessarie alla gestione di pagamento, rimborso o contestazione; elimina `checkout_url` e `checkout_return_path`;
- `terms_acceptances`: conserva versione dei Termini, fonte e data/ora dell'accettazione;
- `consumer_withdrawals`: conserva contratto, riferimento, dichiarazione, identità indicata nella dichiarazione, email di conferma, data/ora di invio e stato;
- `subscription_contracts`: conserva identificativi del contratto Premium, periodo e stato comunicati da Stripe, data di conclusione e riferimenti necessari alla gestione dei diritti contrattuali.

Questi record vengono impostati con `user_id = NULL` e con una scadenza tecnica a dieci anni dalla cancellazione dell'account. Il worker esegue la cancellazione in batch quando la scadenza è trascorsa. Per i contratti QR in stato di contestazione aperta la cancellazione automatica è sospesa finché lo stato non diventa terminale. Se una dichiarazione di recesso collegata a un contratto QR o Premium è ancora in stato `received` o `processing`, il worker conserva sia la dichiarazione sia il relativo record contrattuale anche dopo la scadenza tecnica: la cancellazione torna eleggibile soltanto quando la dichiarazione passa a uno stato terminale. La protezione è verificata nella stessa istruzione SQL che elimina il contratto, per evitare una cancellazione tra la selezione dei candidati e il delete.

**Il periodo di dieci anni è un limite tecnico prudenziale, non una conclusione secondo cui ogni campo Stripe o ogni prova digitale debba obbligatoriamente essere conservato per dieci anni.** L'art. 2220 c.c. prevede la conservazione decennale di libri e scritture contabili; occorre confermare con il consulente fiscale e il professionista privacy quali documenti commerciali o fiscali siano effettivamente soggetti a tale obbligo, quali dati tecnici debbano essere minimizzati prima e se il termine decorra dalla data della singola registrazione o da altro evento. Questa policy non giustifica la conservazione di dati ulteriori rispetto a quelli necessari.

Le righe storiche di `subscription_contracts` sono create dai webhook di Stripe e dalla correlazione Checkout; la migration iniziale può ricostruire soltanto il contratto Premium ancora presente nella tabella `subscriptions`. I contratti storici già sovrascritti prima della migration non sono ricostruibili dal database locale se i relativi identificativi non sono più disponibili.

## 4. Categorie senza retention completa verificata

| Categoria | Stato attuale / lacuna |
|---|---|
| Tombstone account cancellati | Il backend sostituisce email e nome con valori tecnici e conserva il record utente. Non è stato implementato un job di eliminazione del tombstone; il termine è da definire in base alle esigenze anti-abuso e di sicurezza. |
| Richieste privacy ed eventi | Persistono nel database; non è stata trovata una policy automatica di cancellazione per tutte le richieste e il relativo audit trail. |
| Feedback/assistenza | I messaggi sono inoltrati via email; retention del mailbox provider e cancellazione dai sistemi mail da definire. |
| Log applicativi / reverse proxy / sistema operativo | Rotazione e retention dipendono dal server e dal provider; non ricavabili dal repository. |
| Documenti e foto degli account attivi | Conservati finché restano associati ai record e secondo le operazioni richieste dall'utente. |
| Statistiche Umami e copie di backup | Il dump analytics è separato dai backup applicativi e Restic conserva un solo snapshot Umami, sostituito dopo la verifica del nuovo snapshot giornaliero. Se la pulizia o il backup falliscono, il precedente snapshot valido resta disponibile e può contenere dati più vecchi fino al successivo backup riuscito. |
| Versioni oggetto S3 e replica | Dipendono dal provider e dalle policy del bucket; non si può dichiarare versioning o replica attivi. |
| Dati del provider pagamenti | Stripe mantiene i propri dati secondo contratti, ruoli privacy e obblighi applicabili; l'applicazione non controlla integralmente tali tempi. Distinguere tali dati dalle righe e dalle evidenze conservate nel database Vivarqo. |
| Backup contenenti record cancellati | La cancellazione dal database primario non modifica immediatamente gli snapshot preesistenti. La cancellazione si riflette nei backup con la loro rotazione; una procedura di restore deve riapplicare le cancellazioni successive allo snapshot prima di riaprire l'ambiente. |

## 5. Cancellazione account: flusso operativo

1. Richiedere autenticazione recente tramite password corrente e conferma esplicita.
2. Tentare la cancellazione dell'abbonamento Stripe; se il provider non conferma, interrompere la cancellazione e chiedere assistenza.
3. Identificare tutte le chiavi degli oggetti dell'account: documenti, foto animali/uova, import/export e file temporanei.
4. Accodare la cancellazione degli oggetti privati con un outbox ritentabile; non rimuovere i riferimenti principali se la cancellazione degli oggetti non è stata gestita in modo sicuro.
5. Cancellare i dati gestionali, le sessioni, i token, le notifiche, le subscription push e i riferimenti operativi.
6. Scollegare le evidenze commerciali e legali minime descritte nella sezione 3, impostare la scadenza tecnica e cancellare URL temporanei di Checkout e percorsi di ritorno.
7. Anonimizzare il record utente come tombstone tecnica.
8. Applicare la retention alle copie di backup e ai dati mantenuti per obbligo legale; verificare il job di cleanup e l'esito delle cancellazioni.

La cancellazione di un account con un acquisto QR in corso o una sessione Checkout aperta richiede una verifica operativa separata: il flusso attuale scollega la riga d'acquisto e non documenta ancora una procedura end-to-end di scadenza di ogni sessione Checkout aperta o di rimborso automatico in caso di pagamento tardivo. Non attivare vendite live prima di aver completato e testato questo scenario.

## 6. Ripristino e cancellazioni nei backup

Il ripristino di un backup può reintrodurre record che erano stati cancellati dopo la data dello snapshot. Il processo di restore deve:
- identificare lo snapshot e il punto temporale degli oggetti S3 corrispondenti;
- ripristinare in ambiente isolato;
- riapplicare le cancellazioni di account e oggetti registrate successivamente allo snapshot, prima di riaprire l'ambiente;
- verificare che gli oggetti S3 non vengano resi nuovamente accessibili;
- documentare gli scostamenti e l'esito.

La cancellazione S3 con versioning può creare un delete marker senza distruggere le versioni precedenti. Il recupero deve mantenere coerenza tra storage e riferimenti PostgreSQL.

## 7. Responsabilità e revisione

Il titolare approva i periodi, assegna il responsabile operativo, verifica il job di cleanup e conserva evidenze di backup/restore. Prima della pubblicazione definitiva deve confermare con i professionisti competenti i dati commerciali e fiscali da conservare, le relative basi giuridiche, il termine applicabile e le misure di minimizzazione.
