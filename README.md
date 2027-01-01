# Vivarqo

Vivarqo è un gestionale mobile-first per piccoli e medi allevatori e custodi di animali, con strumenti specifici per rettili, pesci, uccelli e animali da compagnia. Il repository contiene un backend Node.js con PostgreSQL/Prisma e un frontend React/Vite in italiano e inglese, con layout responsive e una PWA installabile. Il client utilizza sessioni cookie, token CSRF e API same-origin.

## Stack e prerequisiti
- Node.js **24.11+** (linea LTS; vedi `.nvmrc`).
- pnpm 10, abilitato tramite Corepack.
- Docker Engine + Docker Compose per PostgreSQL 18 locale.
- PostgreSQL 18 in ogni ambiente gestito. La migrazione iniziale richiede l'estensione `citext`.

## Dev Manager (Windows) e VPS Linux

Per installare e avviare il supervisore, gestire gli avvii successivi, consultare dashboard/log, arrestare il servizio e configurare systemd su una VPS, segui la [guida operativa del Vivarqo Manager](docs/dev-manager.md). Per DNS, TLS, segreti, storage privato locale e backup cifrati di produzione consulta anche la [guida di deployment production/staging](backend/docs/production-deployment.md).

## Avvio locale manuale
Dalla root del repository:

```bash
corepack enable
cp .env.example .env
docker compose -f backend/infra/docker/compose.yaml up -d postgres
pnpm install
pnpm db:generate
pnpm db:ensure
pnpm dev:api
```

Questa modalità avvia PostgreSQL in Docker. Applica prima le migrazioni con `pnpm db:ensure`, poi avvia l'API sul computer. In un secondo terminale avvia il processo dedicato ai job con `pnpm dev:worker`; in un terzo terminale avvia il frontend con `pnpm dev:frontend` (Vite su `http://localhost:5173`, proxy `/api` verso l'API su `http://localhost:3000`). Dopo aver applicato la migrazione, in alternativa puoi eseguire anche l'API in container con:

```bash
docker compose -f backend/infra/docker/compose.yaml up -d --build api
```

La configurazione Compose dell'API legge le variabili da `.env` ma sovrascrive `DATABASE_URL` per usare il servizio `postgres` della rete Docker. Il servizio PostgreSQL crea il database `vivarqo` alla prima inizializzazione. Il servizio one-shot `migrate` applica le migrazioni e verifica lo schema prima che `api` e `worker` possano avviarsi; i processi applicativi eseguono soltanto una verifica in lettura e non applicano DDL.

Lo schema SQL consolidato di riferimento è versionato in [`backend/database/schema.sql`](backend/database/schema.sql); le migrazioni incrementali eseguibili sono raccolte in `backend/prisma/migrations/` e il modello ORM in `backend/prisma/schema.prisma`. Per ogni modifica futura aggiungere una nuova migrazione versionata: non modificare una migrazione già applicata e non usare `prisma db push` in produzione.

Il job `migrate` aspetta PostgreSQL, esegue `prisma migrate deploy` e controlla tabelle, colonne, tipi PostgreSQL, nullabilità, lunghezze/precisione, indici validi, vincoli validati, trigger attivi, funzioni ed estensione `citext`. API e worker si limitano alla verifica in lettura. Se lo schema SQL completo è già stato applicato manualmente ma manca la cronologia Prisma, l'app lo registra come baseline solo dopo la verifica integrale. Se trova uno schema parziale non tracciato o una migrazione già applicata ma con oggetti mancanti, interrompe l'avvio senza cancellare o sovrascrivere dati: in quel caso va fatto un backup e va corretta la deriva con una migrazione revisionata.

**Il database PostgreSQL indicato in `DATABASE_URL` deve già esistere** (Compose lo crea; nei servizi gestiti va creato nel provider). L'avvio automatico crea/aggiorna lo schema dentro quel database, non crea un server PostgreSQL né un database mancante sul provider. Il comando manuale `pnpm db:migrate:deploy` resta disponibile ed è idempotente.

## Processi API e worker

API HTTP e job in background sono separati. In Compose il servizio `api` gestisce esclusivamente le richieste HTTP; il servizio `worker` esegue promemoria, retention, Web Push e job asincroni di import/export. Entrambi condividono PostgreSQL e lo storage privato; il worker pubblica un heartbeat PostgreSQL a scadenza breve.

Le metriche Prometheus sono implementate nell'API ma **disattivate per impostazione predefinita**: per esporle servono sia `METRICS_ENABLED=true` sia un `METRICS_BEARER_TOKEN` casuale di almeno 32 caratteri. Il Compose di produzione forza `METRICS_ENABLED=false` e Nginx restituisce 404 su `/metrics`, senza inoltrare la richiesta all'API pubblica. Il file `backend/infra/monitoring/vivarqo-push-alerts.yml` contiene regole di riferimento, non attualmente caricate da Prometheus. Non abilitare le metriche finché non esistono scraping su rete privata e un Alertmanager collegato a un destinatario reale.

Configurare `SENTRY_DSN` solo se si intende usare Sentry: il sender invia eventi minimizzati e non include body, query string, cookie, dati account o risposte grezze dei provider. Sentry è indipendente dal monitoraggio Prometheus e non attiva le regole di alert.

## Controlli
```bash
pnpm test
pnpm typecheck
pnpm build
curl http://localhost:3000/healthz
curl http://localhost:3000/readyz
```

- `GET /healthz`: liveness, non dipende da PostgreSQL.
- `GET /readyz`: readiness, restituisce 200 solo quando PostgreSQL risponde; altrimenti 503 senza dettagli interni.
- Sono disponibili le API di account, autenticazione e i moduli di dominio descritti in questa documentazione. Il frontend è in `packages/frontend`; eseguire `pnpm typecheck`, `pnpm test` e `pnpm build` dalla root per verificare l'intero monorepo.

## Configurazione categorie dell'account

Al primo accesso autenticato, i nuovi account completano la configurazione di Vivarqo selezionando una o più categorie: `reptiles`, `fish`, `birds`, `dogs_cats`. La scelta è associata all'account, non al singolo animale, e può essere modificata da Impostazioni → Categorie animali.

- `GET /api/v1/onboarding/configuration`: restituisce le categorie e `configuredAt`; il valore nullo indica che la configurazione iniziale non è stata completata.
- `POST /api/v1/onboarding/configuration`: salva almeno una categoria valida. Richiede sessione e protezione CSRF.
- `GET /api/v1/onboarding/tutorial`: restituisce stato, passaggio corrente, versione e timestamp del tour persistito per account.
- `POST /api/v1/onboarding/tutorial`: accetta `start`, `progress`, `interrupt`, `skip` e `complete`; il passaggio corrente viene salvato nel database e sincronizzato tra browser e dispositivi. Richiede sessione e protezione CSRF.
- `GET /api/v1/onboarding/progress`: restituisce milestone indipendenti per categoria, coerenti con la checklist frontend.
- La migrazione `20261126183000_account_animal_categories` assegna `reptiles` agli account già esistenti, preservando il comportamento precedente.
- Lo stato del tour distingue completamento, salto e interruzione. Il pulsante Tour nella barra superiore consente di riprenderlo o rivederlo; la chiusura conserva il passaggio e non viene interpretata come completamento.
- La selezione non modifica né converte gli animali o i registri esistenti. Il configuratore costituisce la base per attivare progressivamente i moduli specifici; la selezione di una categoria non implica che tutti i relativi flussi di dominio siano già implementati.

## Account e autenticazione

Le rotte implementate in questo incremento sono:

| Metodo | Endpoint | Scopo |
|---|---|---|
| GET | /api/v1/auth/csrf | Emette cookie e token CSRF firmato |
| POST | /api/v1/auth/register | Registra account e invia email di verifica |
| POST | /api/v1/auth/verify-email | Consuma il token di verifica monouso |
| POST | /api/v1/auth/resend-verification | Richiede un nuovo link di verifica |
| POST | /api/v1/auth/login | Autentica e crea una sessione server-side |
| POST | /api/v1/auth/logout | Revoca la sessione corrente |
| POST | /api/v1/auth/sessions/revoke-all | Revoca tutte le sessioni dell'account |
| POST | /api/v1/auth/forgot-password | Richiede il reset password |
| POST | /api/v1/auth/reset-password | Consuma il token e cambia password |
| GET | /api/v1/auth/me | Restituisce il profilo autenticato |
| DELETE | /api/v1/account | Avvia la cancellazione dell'account dopo verifica della password e conferma esplicita `DELETE` |
| PATCH | /api/v1/account | Modifica nome, lingua, fuso orario, email o password |

Prima di ogni richiesta mutativa, il client deve chiamare GET /api/v1/auth/csrf e mandare il valore restituito come header X-CSRF-Token, oltre al cookie inviato automaticamente. Usa credentials: include nelle fetch browser. Non salvare session token in localStorage: la sessione è un cookie HttpOnly e nel database ne è conservato solo l'hash. Il token CSRF va tenuto in memoria e rinnovato quando scade.

La password deve avere almeno 12 caratteri. Gli account possono autenticarsi solo dopo la verifica dell'email. Verifica email e reset password usano token casuali monouso con scadenza, salvati esclusivamente come hash.

Per inviare email reali configura RESEND_API_KEY e EMAIL_FROM nel file .env. Se il provider non è configurato o non è raggiungibile, l'errore viene registrato senza includere token o dettagli sensibili; la risposta pubblica resta generica per non rivelare se un indirizzo è registrato. In un ambiente senza provider, le email non saranno consegnate e va usato un sender fittizio solo nei test.

## Configurazione
Copia .env.example in .env. Le chiavi provider sono vuote o segnaposto dimostrativi: non inserire segreti reali nel repository. DATABASE_URL deve essere una URL PostgreSQL valida; APP_ORIGIN è l'origine browser ammessa da CORS e CSRF e deve corrispondere all'origine pubblica del frontend; CSRF_SECRET deve essere una stringa casuale di almeno 32 caratteri.

## Comandi pnpm
| Comando | Scopo |
|---|---|
| `pnpm dev:api` | Avvia l'API in watch mode |
| `pnpm dev:frontend` | Avvia Vite per il frontend React |
| `pnpm build` | Compila API backend e frontend React |
| `pnpm db:generate` | Genera il client Prisma |
| `pnpm db:migrate:deploy` | Applica le migrazioni versionate tramite Prisma |
| `pnpm db:ensure` | Esegue il job esplicito di migrazione e verifica dello schema |
| `pnpm db:migrate:dev` | Crea/applica una migrazione in sviluppo; solo su DB di sviluppo |
| `pnpm test` | Esegue i test API e frontend |
| `pnpm test:api` / `pnpm test:frontend` | Esegue i test del singolo pacchetto |
| `pnpm typecheck` | Type-check API e frontend |
| `pnpm typecheck:api` / `pnpm typecheck:frontend` | Type-check del singolo pacchetto |
| `pnpm build:api` | Compila solo l'API |
| `pnpm build:frontend` | Type-check e build della PWA |
| `pnpm db:backup` | Crea dump PostgreSQL custom e checksum SHA-256 |
| `pnpm db:restore` | Ripristina solo su database vuoto dopo conferma esplicita |
| `pnpm db:restore:drill` | Crea un DB temporaneo, ripristina e confronta schema/dati |
| `pnpm verify:stripe:test` | Crea una sessione Checkout usando solo Stripe Test Mode |
| `pnpm verify:web-push:live` | Invia una push a una sottoscrizione browser temporanea

## Stato del repository

Il backend implementa API per account/autenticazione, animali, registri di cura, attività e calendario, riproduzioni, inventario, documenti e condivisioni pubbliche, finanze, import/export, abbonamenti Stripe e notifiche interne. Web Push dispone di un'infrastruttura tecnica dedicata ma la consegna dipende dal servizio push, dal browser e dalle impostazioni del dispositivo e non è garantita. Il frontend React/PWA è versionato in `packages/frontend` e viene verificato dalla CI con type-check, test unitari, build e test end-to-end Playwright su API, worker e PostgreSQL isolati; la suite browser verifica anche i flussi principali, i viewport responsive e l'accessibilità automatizzata con axe-core.

Le richieste di importazione ed esportazione usano job persistenti PostgreSQL: conferme e richieste rispondono `202 Accepted`, i worker recuperano job abbandonati con lease e token di proprietà e lo stato è consultabile tramite le API dedicate. Gli export generano gli archivi in streaming su file temporanei privati. I test di codice non sostituiscono le prove reali dei provider descritte nella guida operativa.

Prima del lancio restano da completare o validare: configurazione dei provider reali e dei relativi contratti/regioni; prova Stripe Test Mode e Web Push sullo staging; restore drill effettivamente eseguito sul cluster staging; mantenimento del contratto OpenAPI, la cui copertura delle route, i DTO, gli schemi JSON, gli operationId e i riferimenti interni sono già controllati automaticamente dalla CI; verifica operativa del sender Sentry custom. Il frontend è presente; prima del rilascio vanno ancora eseguiti i controlli end-to-end su staging, test cross-browser e verifica del percorso reale di installazione PWA.

La PWA include manifest, icona e service worker. Per scelta di sicurezza la cache contiene soltanto la shell HTML e gli asset statici: le API e i dati privati non vengono memorizzati offline. Non sono ancora implementate modifiche offline né sincronizzazione automatica. La checklist [sicurezza e conformità](backend/docs/security-and-compliance-readiness.md) mantiene separati i controlli di codice da quelli operativi e legali.

Il contratto API versionato e verificato dalla CI è in [docs/openapi.yaml](docs/openapi.yaml). Le decisioni tecniche sono annotate in [backend/docs/architecture-decisions.md](backend/docs/architecture-decisions.md); la specifica di riferimento è in [backend/docs/specification.md](backend/docs/specification.md).

## Moduli animali indipendenti dal piano commerciale

### Cura e salute di cani e gatti

La categoria `dogs_cats` abilita schede dedicate e il registro `companion-care`. Gli eventi supportano vaccinazioni, farmaci, visite veterinarie, prevenzione parassiti, interventi, toelettatura e altre attività, con data evento, prossima scadenza, professionista/struttura, dosaggio e note. Gli eventi sono associati all'animale e all'account, con soft-delete.


Le categorie selezionate in `account_configurations.animal_categories` determinano quali domini animali sono attivi per l'account. La disponibilità dei moduli di dominio (schede animali, cura, riproduzione/genetica, acquari e voliere) non viene dedotta dal piano commerciale. I piani continuano a governare le quote già previste, come il numero massimo di animali e i limiti documentali: non decidono quali categorie l'account può gestire.

Le API di dominio verificano la categoria abilitata sull'account e l'appartenenza dei record all'utente. La selezione di una categoria non abilita automaticamente funzionalità non ancora implementate: ogni modulo diventa visibile solo quando la relativa schermata e API sono disponibili.

## Anagrafiche animali e registri di cura

Le API di questo incremento sono private: richiedono una sessione valida e, per le richieste mutative da browser, il token CSRF ottenuto da `GET /api/v1/auth/csrf`. Tutte le query di dominio filtrano per proprietario; una risorsa di un altro account risponde come non trovata.

### Animali

| Metodo | Endpoint | Funzione |
|---|---|---|
| GET | `/api/v1/animals` | Lista paginata, ricerca per nome/codice, filtri e ordinamento |
| POST | `/api/v1/animals` | Crea un animale |
| POST | `/api/v1/animals/bulk` | Crea fino a 500 animali in un'unica transazione |
| GET | `/api/v1/animals/:id` | Dettaglio |
| PATCH | `/api/v1/animals/:id` | Modifica i campi anagrafici |
| POST | `/api/v1/animals/:id/archive` | Archivia senza cancellare lo storico |
| POST | `/api/v1/animals/:id/restore` | Ripristina un animale archiviato |
| DELETE | `/api/v1/animals/:id` | Elimina solo se non ha registri o relazioni collegate |

Parametri di lista: `page`, `pageSize` (massimo 100), `q`, `species`, `sex`, `morph`, `location`, `status` (`active`, `sold`, `transferred`, `deceased`, `archived`, `all`) e `sort` (`name`, `createdAt`, `updatedAt`). Senza `status`, la lista operativa mostra gli animali attivi. Gli identificativi devono essere univoci all'interno dell'account.

### Alimentazioni, pesi, mute e note

| Metodo | Endpoint | Funzione |
|---|---|---|
| GET / POST | `/api/v1/feeding-sessions` | Elenco paginato e creazione di alimentazioni singole o multiple |
| GET | `/api/v1/feeding-sessions/:id` | Dettaglio della sessione con voci |
| PATCH / DELETE | `/api/v1/feeding-entries/:id` | Corregge o rimuove una singola voce |
| GET / POST | `/api/v1/animals/:animalId/weights` | Cronologia e nuove pesate |
| PATCH / DELETE | `/api/v1/weights/:id` | Correzione o rimozione di una pesata |
| GET / POST | `/api/v1/animals/:animalId/sheds` | Cronologia e registrazione mute |
| PATCH / DELETE | `/api/v1/sheds/:id` | Correzione o rimozione di una muta |
| GET / POST | `/api/v1/animals/:animalId/notes` | Cronologia e creazione note |
| PATCH / DELETE | `/api/v1/animal-notes/:id` | Modifica o archivia una nota |
| GET | `/api/v1/animals/:animalId/history` | Cronologia unificata, ordinata per data |

Una sessione di alimentazione contiene da 1 a 500 animali e viene salvata insieme a tutte le voci nella stessa transazione PostgreSQL. Se anche un solo animale non appartiene all'account o non è attivo, l'intera operazione viene annullata. Esiti ammessi: `ate`, `refused`, `not_offered`, `unknown`; peso positivo in grammi per le pesate.

### Importazione CSV/XLSX guidata

L'importazione CSV/XLSX segue due passaggi: caricamento e anteprima privata, poi conferma esplicita. Il report viene conservato nel database e scade dopo un'ora; il file sorgente non viene pubblicato. I file sono limitati a 25 MB e 10.000 righe. Sono supportati CSV UTF-8 e XLSX, con scelta del foglio tramite il parametro sheet. Le intestazioni riconosciute vengono mappate automaticamente; quelle sconosciute sono riportate come non mappate. Le righe non valide restano nell'anteprima con numero di riga/colonna e non vengono importate.

Gli entity supportati comprendono animals, weights, sheds, notes, feedings, finance, inventory e i registri riproduttivi generici (reproductionCycles, reproductiveEvents, clutches, eggs, incubationLogs, offspringBatches), oltre ai registri specialistici: aquariums, aquariumReadings, aquariumParameterRanges, aquariumCompatibilityRules, aquariumWaterChanges, aquariumFilterMaintenances, aquariumProductDosages, aquariumPopulations, aquariumPopulationIndividuals, aquariumPopulationMovements, aquariumQuarantines, aquariumTreatments, aquariumReproductions, aquariumFeedingRecords, aquariumFryBatches, aquariumFryObservations, aquariumFryLosses, aquariumFryIndividuals; aviaries, aviaryNotes, aviaryMaintenance, aviaryMovements, aviaryBirds, birdProfiles, birdBreedingPairs; companionCareRecords, companionCareLogs, companionPolicies, companionReproductions, companionLitters, companionLitterPuppies, companionPuppyWeights e companionPuppyEvents. L'elenco dei campi, i valori ammessi e i campi obbligatori sono disponibili nei modelli CSV scaricabili dalla procedura guidata. L'accesso a ciascun gruppo richiede che la relativa categoria animale sia abilitata nell'account. Le relazioni sono risolte solo all'interno dell'account autenticato: usa ID o identificativi univoci per collegare animali, acquari e voliere; quando manca un ID interno, le entità acquario possono essere collegate usando acquario, specie e data di schiusa. Per i movimenti delle popolazioni, importa prima le giacenze iniziali e poi i movimenti in ordine cronologico: introduzioni, rimozioni, mortalità e trasferimenti aggiornano le quantità delle vasche; i trasferimenti richiedono due acquari diversi e le rimozioni non possono superare la disponibilità. Importa prima le strutture e gli animali, poi i registri dipendenti. Per i cicli riproduttivi generici importa prima i cicli, poi eventi e covate, infine uova, registri d'incubazione e gruppi di nascita. I registri dei cuccioli richiedono che accoppiamento, cucciolata e cucciolo siano già presenti. L'importazione CSV/XLSX crea nuovi record e non aggiorna quelli esistenti; fotografie, documenti binari e migrazione completa restano disponibili tramite backup ZIP Vivarqo.

Caricare i byte del file nel body della richiesta:

```bash
curl -X POST 'http://localhost:3000/api/v1/imports?entity=animals' \
  -H 'Origin: http://localhost:5173' \
  -H 'X-CSRF-Token: <token-csrf>' \
  -H 'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' \
  --data-binary '@animali.xlsx' \
  -b cookies.txt
```

La risposta fornisce importId, righe valide, errori con riga/colonna e possibili omonimie per nome/specie. Dopo aver controllato l'anteprima, confermare:

```bash
curl -X POST 'http://localhost:3000/api/v1/imports/<importId>/confirm' \
  -H 'Origin: http://localhost:5173' \
  -H 'X-CSRF-Token: <token-csrf>' \
  -H 'Content-Type: application/json' \
  -b cookies.txt \
  -d '{}'
```

Se sono presenti possibili duplicati per nome e specie, la conferma di importazione animali richiede allowPossibleDuplicates=true. La conferma usa una transazione: le righe non valide sono escluse e riportate nel report finale. GET /api/v1/imports/:id mostra stato e report dell'importazione.

Per una migrazione completa da un altro account Vivarqo non usare l'importazione CSV/XLSX per singolo registro: crea un backup ZIP completo dalla sezione Esportazione e caricalo tramite il ripristino guidato. Il backup completo include tutti gli otto moduli, le relazioni, lo storico di inventario (fornitori, lotti e movimenti), i registri specifici di acquari e voliere, i dati clinici e riproduttivi di cani e gatti, documenti, fotografie, scadenze documentali e giorni di promemoria. Il ripristino dello stesso account esegue un merge per ID stabile: aggiorna i record corrispondenti e aggiunge quelli mancanti, senza eliminare i record creati dopo il backup che non compaiono nell'archivio. Per gli ID corrispondenti prevalgono i valori salvati nel backup. Un backup proveniente da un altro account è accettato soltanto su una destinazione vuota.


## Test d'integrazione PostgreSQL

La CI avvia PostgreSQL 18, applica la migrazione versionata e abilita `RUN_DB_INTEGRATION=true`. I test coprono CRUD, filtri/archiviazione, creazione multipla, import CSV/XLSX con conferma, alimentazione multipla atomica, registri di cura, input non validi e isolamento tra account.

## Operatività: attività, promemoria, Home «Oggi» e calendario

Queste API leggono e scrivono dati reali PostgreSQL e sono private per account. Le richieste mutative richiedono la protezione CSRF descritta nella sezione di autenticazione.

### Attività

| Metodo | Endpoint | Scopo |
|---|---|---|
| GET / POST | `/api/v1/tasks` | Lista paginata/filtrata e creazione di attività |
| GET | `/api/v1/tasks/:id` | Dettaglio dell’attività |
| PATCH | `/api/v1/tasks/:id` | Modifica titolo, descrizione, categoria, scadenza, animale o stato aperto/ignorato |
| POST | `/api/v1/tasks/:id/complete` | Completa un’attività senza cancellare lo storico |

Categorie ammesse: `feeding`, `weighing`, `shed_check`, `cleaning`, `reproduction`, `document`, `inventory`, `custom`. Gli stati sono `open`, `completed`, `dismissed`. Il completamento passa da una rotta dedicata per gestire correttamente le ricorrenze. I filtri lista includono `page`, `pageSize` (max 100), `status`, `category`, `animalId`, `from`, `to`. I filtri data accettano date locali `YYYY-MM-DD` o date/ore con offset.

### Promemoria ricorrenti

| Metodo | Endpoint | Scopo |
|---|---|---|
| GET / POST | `/api/v1/tasks/reminder-rules` | Lista e crea regole ricorrenti |
| PATCH | `/api/v1/tasks/reminder-rules/:id` | Aggiorna pianificazione, intervallo e attivazione |
| DELETE | `/api/v1/tasks/reminder-rules/:id` | Disattiva e scollega la regola dall'animale; ignora le occorrenze aperte e conserva lo storico delle attività |

Creare una regola attiva genera la sua prima attività. Quando questa viene completata, la transazione conserva la vecchia attività completata, aggiorna la regola e crea la successiva occorrenza; le scadenze ricorrenti mantengono l’ora locale dell’account anche attraverso i cambi di ora legale. L’intervallo ammesso è da 1 a 3.650 giorni.

### Home «Oggi» e calendario

- `GET /api/v1/home/today`: attività in scadenza oggi, scadute ancora aperte, completate oggi, promemoria imminenti, eventi recenti e collegamento rapido alla registrazione multipla delle alimentazioni. Il giorno è calcolato nel fuso orario dell’account.
- `GET /api/v1/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD&view=month|week|list`: attività e record riproduttivi reali nel periodo selezionato, con date e fuso orario espliciti. Gli eventi di deposizione sono derivati anche dai record delle covate e vengono deduplicati quando esiste già un evento riproduttivo di deposizione nella stessa data/ciclo. Il calendario esclude per default le attività ignorate; `includeDismissed=true` permette di includerle.

La Home e il calendario sono collegati alle API. Il worker controlla le attività aperte scadute, crea notifiche deduplicate e tenta l'invio push rispettando preferenze e fasce di quiet hours; la consegna e i retry persistenti richiedono ancora ulteriori verifiche.

## Moduli di dominio: riproduzioni, inventario, documenti, finanze e notifiche

Le rotte private richiedono una sessione valida e il token CSRF per le richieste mutative.

### Gestione acquari, alimentazione e avannotti

La categoria `fish` dispone di schede acquario, popolazioni aggregate, registri dei parametri dell'acqua, cambi, manutenzione, quarantene, trattamenti e riproduzioni.

- `GET/POST /api/v1/aquariums/:id/feeding-records`: registra un pasto riferito all'intero acquario oppure a una popolazione specifica, con data, alimento, quantità, unità e note.
- `PATCH/DELETE /api/v1/aquariums/:id/feeding-records/:recordId`: modifica o elimina il registro.
- `GET /api/v1/aquariums/:id/fry-batches`: elenca i lotti collegati alle riproduzioni, con storico di crescita, perdite e pesci individualizzati.
- `POST /api/v1/aquariums/:id/fry-batches`: crea un lotto da una riproduzione già registrata. Quando una nuova riproduzione include data di schiusa e un conteggio positivo di avannotti/sopravvissuti, il lotto viene creato automaticamente nella stessa transazione.
- `PATCH /api/v1/aquariums/:id/fry-batches/:batchId`: aggiorna la fase (`larvae`, `free_swimming`, `juvenile`, `grow_out`, `completed`), il nome e le note.
- `POST /api/v1/aquariums/:id/fry-batches/:batchId/observations`: registra lunghezza e/o peso medi, con data e note.
- `POST /api/v1/aquariums/:id/fry-batches/:batchId/losses`: registra una perdita; la quantità residua e il totale delle perdite vengono aggiornati atomicamente.
- `POST /api/v1/aquariums/:id/fry-batches/:batchId/convert`: trasforma una quantità scelta di avannotti in schede individuali di categoria `fish`, rispettando il limite animali del piano e conservando il collegamento al lotto di origine.

La consistenza dei conteggi è verificata dal database: `initialCount = currentCount + lostCount + convertedCount`. I record sono privati, filtrati per account e disponibili solo quando la categoria pesci è abilitata. L'alimentazione aggregata non richiede la creazione preventiva di una scheda per ogni pesce.

### Cucciolate di cani e gatti

La categoria `dogs_cats` gestisce cucciolate collegate ai registri di accoppiamento, gravidanza e parto. Quando una riproduzione viene salvata come parto completato con data, totale nati e conteggio dei nati vivi, il sistema crea la cucciolata e una scheda iniziale per ogni piccolo vivo. Le schede possono essere completate e seguite prima di occupare uno slot del piano animali.

- `GET /api/v1/companion-litters` e `GET /api/v1/companion-litters/:id`: elencano le cucciolate e recuperano i singoli piccoli con storico di peso ed eventi.
- `PATCH /api/v1/companion-litter-puppies/:id`: aggiorna nome, sesso, mantello, peso alla nascita, fase di sviluppo, stato e note.
- `POST /api/v1/companion-litter-puppies/:id/weights`: registra le pesate individuali in grammi.
- `POST /api/v1/companion-litter-puppies/:id/events`: registra alimentazione, svezzamento, visite veterinarie, vaccinazioni, sverminazioni, socializzazione e altre tappe.
- `POST /api/v1/companion-litter-puppies/:id/convert`: crea la scheda animale standard con specie, sesso, data di nascita e genitori; trasferisce pesate ed eventi nello storico standard e rispetta la quota animali del piano.

La sincronizzazione del parto non elimina le schede o lo storico già creati: il numero dei nati vivi non può essere ridotto sotto il numero dei piccoli già tracciati. I record restano privati per account e disponibili solo quando la categoria cani e gatti è abilitata.

### Riproduzioni

| Metodo | Endpoint | Funzione |
|---|---|---|
| GET / POST | `/api/v1/reproduction-cycles` | Lista paginata e creazione cicli |
| GET / PATCH / DELETE | `/api/v1/reproduction-cycles/:id` | Scheda, modifica ed eliminazione ciclo |
| GET / POST | `/api/v1/reproduction-cycles/:id/events` | Cronologia e inserimento eventi |
| PATCH / DELETE | `/api/v1/reproductive-events/:id` | Modifica o elimina un evento |
| POST | `/api/v1/clutches` | Registra una covata |
| GET / PATCH / DELETE | `/api/v1/clutches/:id` | Scheda, modifica ed eliminazione covata |
| GET / POST | `/api/v1/clutches/:id/eggs` | Consulta e inserisce uova |
| PATCH / DELETE | `/api/v1/eggs/:id` | Modifica o elimina un uovo |
| GET / POST | `/api/v1/clutches/:id/incubation-logs` | Storico delle misurazioni d’incubazione |
| PATCH / DELETE | `/api/v1/incubation-logs/:id` | Modifica o elimina una misurazione |
| GET / POST | `/api/v1/offspring-batches` | Lista e creazione gruppi di nascita |
| PATCH / DELETE | `/api/v1/offspring-batches/:id` | Modifica o elimina un gruppo di nascita |
| POST | `/api/v1/offspring-batches/:id/animals` | Crea schede individuali collegate al gruppo |

I genitori devono appartenere all’account. Anche ciclo, covata, uova, incubazione e gruppi di nascita sono letti e modificati controllando la proprietà tramite le relazioni.

### Inventario

| Metodo | Endpoint | Funzione |
|---|---|---|
| GET / POST | `/api/v1/inventory/items` | Lista filtrata e creazione articoli |
| GET / PATCH | `/api/v1/inventory/items/:id` | Scheda e modifica articolo |
| POST | `/api/v1/inventory/items/:id/movements` | Registra entrata, uscita o rettifica |
| GET | `/api/v1/inventory/items/:id/movements` | Storico dei movimenti |
| POST | `/api/v1/inventory/items/:id/archive` | Archivia articolo |

Le quantità supportano tre decimali. Entrate e uscite sono variazioni positive; **per una rettifica, `quantity` è il nuovo saldo fisico contato**, non una variazione. Il movimento e il saldo sono salvati nella stessa transazione con lock della riga; non è possibile portare il saldo sotto zero. Gli articoli con saldo pari o inferiore alla soglia minima sono segnalati come scorta bassa.

### Documenti privati e condivisioni pubbliche

`POST /api/v1/documents` riceve i byte del file nel body e i metadati negli header `X-Document-Name`, `X-Document-Category` e almeno uno tra `X-Animal-Id` e `X-Cycle-Id`. Sono accettati PDF/JPEG/PNG/WebP reali fino a 10 MB; l’API confronta il MIME dichiarato con la firma del contenuto. I documenti si scaricano soltanto tramite `GET /api/v1/documents/:id/download` con autenticazione. Le cancellazioni sono soft-delete nel database e rimozione dell’oggetto privato.

In sviluppo, test e produzione i file possono essere salvati in `PRIVATE_STORAGE_PATH`. La configurazione production/staging usa `PRIVATE_STORAGE_DRIVER=local`: documenti, fotografie ed export risiedono nel volume Docker persistente `private-data`, incluso nel backup cifrato locale. Il driver S3 resta opzionale e richiede credenziali e una strategia di backup degli oggetti separata.

Per condividere una scheda: `POST /api/v1/animals/:id/public-share`, quindi modificare o revocare con `PATCH /api/v1/public-shares/:id`. La pagina pubblica è `GET /api/v1/public/animals/:slug`. Lo slug è casuale e non prevedibile; la pagina è disattivata di default e restituisce esclusivamente i campi presenti nella allowlist `name`, `species`, `morph`, `sex`, `birthDate`. Note, posizione, peso, alimentazioni, documenti e dati dell’account non sono pubblicati. L’interfaccia permette di selezionare i campi pubblici, attivare o revocare la condivisione, copiare il link e generare localmente un QR SVG scaricabile. Il QR non viene affidato a un servizio esterno.

### Registro economico

| Metodo | Endpoint | Funzione |
|---|---|---|
| GET / POST | `/api/v1/finance/entries` | Lista filtrata e creazione di entrate/uscite |
| PATCH / DELETE | `/api/v1/finance/entries/:id` | Modifica o eliminazione voce |
| GET | `/api/v1/finance/summary` | Totali per tipo, categoria e saldo |

Gli importi sono espressi in centesimi interi, restituiti come stringhe per evitare perdita di precisione JSON. Il registro è gestionale, non un sistema fiscale o di fatturazione.

### Centro notifiche e preferenze

- `GET /api/v1/notifications`: lista paginata e conteggio non lette.
- `PATCH /api/v1/notifications/:id/read` e `POST /api/v1/notifications/read-all`: lettura singola o collettiva.
- `GET/PATCH /api/v1/notification-preferences`: canali, categorie e fascia di quiet hours.
- `POST /api/v1/push-subscriptions` e `DELETE /api/v1/push-subscriptions/:id`: registra o rimuove una sottoscrizione del browser.

Il Centro notifiche interno è il canale disponibile nell'app: espone una lista paginata, il conteggio delle notifiche non lette e le operazioni per segnare una notifica o tutte le notifiche come lette. È indipendente da Web Push.

Web Push non deve essere considerato un canale di consegna garantito né l'unico mezzo per avvisi importanti. Il mittente usa VAPID ES256 e cifratura RFC 8291 (ECDH P-256, HKDF-SHA256, AES-128-GCM); il worker accoda i tentativi, applica retry per errori temporanei e rimuove le sottoscrizioni scadute. GET /api/v1/push/public-key espone la chiave pubblica; POST /api/v1/notifications/test-push accoda una notifica di prova. Una risposta HTTP 2xx del provider significa soltanto che il servizio push ha accettato la richiesta: non prova che il browser o il dispositivo abbia ricevuto o mostrato la notifica. Configurare VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT prima di attivare push. Per una verifica operativa usa `pnpm verify:web-push:live` in staging con una sottoscrizione browser temporanea e conferma manualmente la ricezione sul browser.

### Importazione ed esportazione

L'upload CSV/XLSX produce un'anteprima privata e richiede conferma esplicita. Sono supportati animali, pesi, mute, note, alimentazioni, finanze, inventario e moduli riproduttivi (cicli, eventi, covate, uova, controlli di incubazione e piccoli). La conferma non esegue più le scritture nella richiesta HTTP: risponde `202 Accepted` e il worker PostgreSQL elabora il job. Per verificare lo stato usa `GET /api/v1/imports/:id`; `?statusOnly=true` restituisce i contatori senza caricare il report completo.

`POST /api/v1/exports` crea un job persistente e risponde `202`. `GET /api/v1/exports/:id` restituisce lo stato; il download autenticato è disponibile solo quando è `completed`. L'archivio contiene CSV con identificativi stabili e relazioni; `documents.csv` indicizza gli allegati e `includeDocuments: true` aggiunge i file privati. Password hash e token di autenticazione non vengono esportati.

La coda usa le tabelle PostgreSQL esistenti, claim atomico `FOR UPDATE SKIP LOCKED`, lease con heartbeat, token UUID di proprietà, recupero dopo crash e massimo tre tentativi. Non è richiesto un broker esterno. Ogni replica API può eseguire un worker, coordinato dal database. Gli export leggono i record in pagine e generano ZIP/CSV in streaming su file temporaneo; sono consentiti al massimo due export in coda o attivi per account e scadono dopo 24 ore.

### Abbonamenti e Stripe

- `POST /api/v1/billing/checkout`: crea una sessione Stripe Checkout.
- `POST /api/v1/billing/portal`: crea una sessione Stripe Customer Portal.
- `GET /api/v1/billing/subscription`: restituisce stato locale e autorizzazione per la sottoscrizione.
- `POST /api/v1/webhooks/stripe`: verifica la firma sul body raw e deduplica l’ID evento.

Prima di attivare gli acquisti, configura `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` e `STRIPE_WEBHOOK_SECRET`, quindi registra l’URL webhook nella dashboard Stripe. I test automatizzati usano un trasporto Stripe simulato e non provano l'account del gestore. Per generare una sessione Checkout reale in Test Mode usa `pnpm verify:stripe:test` con una chiave `sk_test_`, un Price ricorrente attivo e un utente di test; il completamento Checkout, il Customer Portal e i webhook firmati vanno verificati in staging con Stripe CLI e un secret `whsec_` di test. Gli stati locali sono aggiornati da eventi firmati, non dal redirect del browser.


Esempio di importazione dei pesi:

```bash
curl -X POST 'http://localhost:3000/api/v1/imports?entity=weights' \
  -H 'Origin: http://localhost:5173' \
  -H 'X-CSRF-Token: <token-csrf>' \
  -H 'Content-Type: text/csv' \
  --data-binary '@pesi.csv' \
  -b cookies.txt
```

Il file può usare le colonne `animalIdentifier,measuredAt,weightG,notes`; il sistema risolve l’identificativo all’interno del solo account autenticato. Confermare con `POST /api/v1/imports/:importId/confirm`, dopo aver controllato l’anteprima e gli eventuali errori.


## Sicurezza e privacy: configurazione di produzione

- I limiti di registrazione/login/reset/verifica restano dedicati agli endpoint sensibili. Il limite globale API è di `3.000 richieste/15 minuti` per account autenticato e `300/15 minuti` per IP anonimo: i contatori sono persistenti su PostgreSQL, condivisi tra repliche e le chiavi (account/IP) sono HMACate. `persistent-rate-limit.test.ts` verifica la separazione degli account; `rate-limit.integration.test.ts` verifica lo store condiviso.
- `TRUST_PROXY_HOPS=0` è il default sicuro. Impostarlo a un valore superiore solo se l'API è raggiungibile esclusivamente attraverso una catena nota di proxy fidati; non esporre direttamente l'API mantenendo una fiducia indiscriminata negli header forwarded.
- Le risposte API e le schede pubbliche non sono memorizzate nelle cache HTTP (`Cache-Control: no-store`). Gli access log registrano il template della rotta e non il percorso grezzo, per evitare di registrare slug di condivisione e identificativi presenti nella URL.
- Il worker di retention cancella token scaduti/consumati, sessioni scadute, anteprime di import scadute, contatori di rate limit scaduti ed export scaduti. Questo non sostituisce una policy documentata per log, backup, documenti cancellati e dati amministrativi.
- Prima del lancio pubblico, consultare [la checklist sicurezza e conformità](backend/docs/security-and-compliance-readiness.md). Non dichiarare conformità legale sulla sola base dei controlli tecnici.

## Lingua del backend

Le risposte API e le email transazionali supportano italiano e inglese. La lingua salvata nelle impostazioni dell'account prevale sulla lingua del browser; per le richieste non autenticate viene usato `Accept-Language`, con italiano come fallback. Per il comportamento completo e il contratto dei messaggi, vedere [la documentazione di localizzazione](backend/docs/backend-localization.md).

## Preparazione alla produzione, backup e ripristino

Con NODE_ENV=production o staging l'applicazione rifiuta di avviarsi se mancano origini HTTPS, un CSRF_SECRET casuale, credenziali email, configurazione Stripe o chiavi VAPID. Lo storage predefinito è `PRIVATE_STORAGE_DRIVER=local` e usa il volume persistente `private-data`; solo il driver S3 esplicitamente selezionato richiede le relative credenziali. Staging richiede Stripe Test Mode; produzione richiede Stripe Live. Le credenziali devono essere fornite tramite secret manager o file-backed secrets e non devono essere inserite nel repository. Verificare `/healthz` per liveness e `/readyz` per la connessione PostgreSQL.

- pnpm vapid:generate genera una coppia VAPID per sviluppo/staging. In produzione usare un secret manager e non rigenerare la coppia a ogni deploy.
- `DATABASE_URL=... pnpm db:backup` crea un dump PostgreSQL custom e il checksum SHA-256 per operazioni manuali; non include i file privati. Il backup production completo è invece gestito da `vivarqo-local-backup.service` e comprende dump DB + volume `private-data`, cifrati con Restic locale.
- `CONFIRM_RESTORE=YES DATABASE_URL=... pnpm db:restore ./backups/vivarqo-<timestamp>.dump` richiede un checksum valido e rifiuta qualunque target che contenga già oggetti nello schema `public`; non usa `pg_restore --clean`.
- `pnpm db:restore:drill` esegue dump e restore in un database temporaneo dello stesso cluster, confronta tabelle, migrazioni e conteggi delle tabelle chiave, quindi elimina il database temporaneo.
- Il workflow manuale [Staging backup and restore drill](.github/workflows/staging-backup-restore.yml) esegue lo stesso controllo sul cluster staging senza sovrascrivere il DB sorgente. Richiede il secret `STAGING_DATABASE_URL` e un ruolo autorizzato a creare/eliminare il database temporaneo.
- Il backup production locale usa un repository Restic cifrato sullo stesso disco della VPS, con retention 7 giornalieri, 5 settimanali e 12 mensili. Non è off-site e non protegge dalla perdita della VPS/disco: per un disaster recovery reale servirà una seconda copia indipendente. Eseguire restore drill periodici DB + file. Le API backend e il frontend React/PWA sono presenti in `main`; i requisiti di rilascio e le verifiche operative ancora necessarie sono descritti in questa sezione e in `backend/docs/security-and-compliance-readiness.md`.


## Preferenze e privacy account

Le preferenze di unità e visualizzazione sono memorizzate lato server. Dalle impostazioni è possibile richiedere la cancellazione dell'account con password e conferma esplicita; in presenza di un abbonamento attivo il backend ne richiede prima la cancellazione a Stripe. Le consegne push sono accodate in PostgreSQL e hanno storico persistente con retry; lo storico viene conservato per 90 giorni.

Nota tecnica: le notifiche push e i job di importazione/esportazione usano worker PostgreSQL nativi con claim atomico, lease e retry. `pg-boss` non è attualmente una dipendenza richiesta dall'architettura.


## Documentazione legale e privacy

Le pagine ufficiali in italiano e inglese di informativa privacy, Termini e condizioni e cookie/tracking notice sono raccolte in [docs/legal](docs/legal/), insieme ai documenti interni di governance e alle copie documentali versionate.


## Frontend React e PWA

Il frontend vive in `packages/frontend` e usa React 19, TypeScript e Vite. Le schermate sono organizzate per dominio (`features/`), i componenti condivisi sono in `components/ui.tsx` e le chiamate HTTP passano da `lib/api.ts`, che gestisce cookie, CSRF e `Accept-Language`. Le traduzioni sono in `lib/i18n.ts`.

Per lo sviluppo locale avviare `pnpm dev:api` e `pnpm dev:frontend`. Vite espone `http://localhost:5173` e inoltra `/api` a `http://localhost:3000`. La build statica viene generata in `packages/frontend/dist`; il web server di produzione deve servire gli asset e applicare il fallback SPA a `index.html` per le route client-side.

Il manifest e il service worker rendono la shell installabile e conservano nella cache gli asset statici già caricati. Le richieste `/api/*` non vengono cache-ate: l'app non promette modifiche offline o sync differita. Web Push continua a usare la registrazione e l'invio server-side documentati nella sezione notifiche.


## Deployment production e staging

La configurazione pubblica è separata dal Compose locale: usare `backend/infra/docker/compose.production.yaml` con `.env.production` oppure `.env.staging`. Caddy è l'unico servizio che pubblica 80/443 e gestisce HTTPS; PostgreSQL, API e web restano su reti private. API e worker usano un ruolo PostgreSQL senza privilegi amministrativi; le migrazioni usano il ruolo admin e il backup un account distinto in sola lettura. I segreti sono file-backed e separati per ambiente.

La guida completa, inclusi provisioning dei segreti, TLS, storage locale persistente, backup DB + file cifrato con Restic e restore, è in [`backend/docs/production-deployment.md`](backend/docs/production-deployment.md). Il repository Restic viene conservato sullo stesso filesystem della VPS: protegge da alcuni errori logici, ma non dalla perdita del disco o dell'host. La copia off-site resta una misura futura da attivare se serve disaster recovery.
