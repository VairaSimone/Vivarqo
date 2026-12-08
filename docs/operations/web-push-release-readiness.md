# Web Push — stato e criteri per il rilascio

Le notifiche interne di Vivarqo restano disponibili indipendentemente da Web Push. Le notifiche Web Push possono essere inviate al browser o al dispositivo, ma la ricezione effettiva dipende dal provider, dal browser, dal sistema operativo e dalle autorizzazioni dell'utente.

## Cosa è già implementato

- La PWA richiede il permesso del browser su azione esplicita dell'utente, registra la sottoscrizione e la associa all'account.
- Le preferenze distinguono notifiche in-app e push, categorie e fasce silenziose.
- Il backend crea tentativi persistenti nell'outbox e il worker separato li elabora.
- Il mittente costruisce l'autorizzazione VAPID, cifra il payload Web Push e contatta gli endpoint dei provider supportati.
- Sono presenti retry, gestione delle sottoscrizioni scadute e diagnostica per tentativo.
- La configurazione di produzione include il servizio worker e i secret VAPID.
- I promemoria delle attività sono distinti per dominio: riproduzione/incubazione, salute, alimentazione/cura e attività generiche. Le preferenze di categoria si applicano sia al Centro notifiche sia a Web Push.
- Le metriche espongono l'età della coda Push, i fallimenti recenti, i retry recenti e gli errori provider/rete. Le regole Prometheus sono in `backend/infra/monitoring/vivarqo-push-alerts.yml`.

## Cosa non è dimostrato dal solo codice

Uno stato `sent` significa che il provider ha accettato la richiesta HTTP. Non prova che il provider abbia consegnato il messaggio al browser, né che il sistema operativo abbia mostrato la notifica all'utente. Il test in-app verifica l'accodamento; non è una prova end-to-end di ricezione.

Il repository contiene lo script `pnpm verify:web-push:live`. Lo script invia un payload cifrato a una sottoscrizione reale e controlla una risposta HTTP 2xx del provider, ma la ricezione deve essere confermata manualmente nel browser. La presenza dello script non equivale a una verifica già eseguita.

## Verifiche operative per documentare il comportamento di Web Push

1. Eseguire la prova su staging con chiavi VAPID e provider reali, usando una sottoscrizione temporanea dedicata; conservare esito, provider, browser, sistema operativo e data.
2. Verificare la ricezione effettiva con Vivarqo chiuso o non in primo piano, non soltanto la risposta HTTP del provider.
3. Eseguire la prova almeno sulle combinazioni browser/sistema operativo che si intendono supportare e documentare quelle non supportate.
4. Verificare il percorso completo API → outbox PostgreSQL → worker → provider → service worker → visualizzazione, inclusi retry, timeout, revoca del permesso e sottoscrizioni non più valide.
5. Verificare che il worker sia attivo e monitorato in produzione e che tentativi in coda, retry e fallimenti siano osservabili e producano allarmi operativi.
6. Ripetere la verifica dopo modifiche a VAPID, service worker, provider, infrastruttura o processo di deployment.

## Monitoraggio operativo

Le metriche aggiunte sono:

- `vivarqo_background_workers_live`: heartbeat dei processi worker.
- `vivarqo_push_queue_oldest_age_seconds`: età della richiesta Push più vecchia ancora da elaborare, includendo i tentativi in elaborazione rimasti bloccati.
- `vivarqo_push_failed_attempts_15m`: tentativi falliti negli ultimi 15 minuti.
- `vivarqo_push_retry_scheduled_attempts_15m`: retry programmati negli ultimi 15 minuti.
- `vivarqo_push_provider_errors_10m`: errori provider o di rete negli ultimi 10 minuti.

Il file `backend/infra/monitoring/vivarqo-push-alerts.yml` contiene le regole per worker non attivo, coda in ritardo, aumento dei fallimenti, retry ripetuti, errori del provider e metriche mancanti. Le soglie iniziali sono 2 minuti per l'heartbeat, 3 minuti per l'età della coda, 5 fallimenti/15 minuti, 10 retry/15 minuti e 3 errori provider/10 minuti.

Il file delle regole non attiva da solo un sistema di allarme: deve essere caricato da Prometheus e associato a un Alertmanager con un destinatario operativo. La scrape dell'endpoint `/metrics` deve essere attiva; in assenza di Prometheus, le metriche restano consultabili solo dall'endpoint protetto.

## Regola di prodotto fino al superamento dei criteri

- Descrivere Web Push senza promettere consegna o visualizzazione garantite.
- Consentire l'attivazione volontaria, ma esplicitare che consegna e visualizzazione non sono garantite.
- Non presentare lo stato `sent` o il test accodato come prova di ricezione.
- Non raccomandare Web Push come unico canale per avvisi importanti.
- Mantenere il Centro notifiche interno indipendente e pienamente utilizzabile.

Le prove operative servono a documentare le combinazioni effettivamente supportate e i limiti riscontrati. In ogni caso, non va promessa una garanzia assoluta di consegna: Web Push dipende dal provider, dal browser, dal sistema operativo e dalle autorizzazioni dell'utente.
