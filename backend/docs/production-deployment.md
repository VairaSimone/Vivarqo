# Deployment production/staging — Vivarqo

Questa configurazione separa sviluppo locale, staging e produzione. È una configurazione di deployment da applicare su un host reale; il suo inserimento in Git non significa che il servizio sia già stato distribuito.

## Architettura e superficie esposta

Usare `backend/infra/docker/compose.production.yaml` sia per staging sia per produzione, con file environment, progetto Docker, database, segreti e backup distinti. Per impostazione predefinita eseguire staging e produzione su host distinti: entrambe le istanze pubblicano 80/443 tramite Caddy. Per co-localizzarle serve un unico ingress/proxy edge condiviso e una configurazione Caddy centralizzata, non due stack che tentano di occupare le stesse porte.

- Solo Caddy pubblica le porte TCP 80/443 (UDP 443 è opzionale per HTTP/3). Caddy gestisce TLS/ACME e inoltra a Nginx.
- Nginx serve la PWA, inoltra `/api` al backend sulla rete interna `backend` e inoltra il prefisso same-origin `/umami/` al servizio Umami sulla rete `frontend`. Solo API e worker sono collegati anche alla rete `egress` per contattare email, Stripe e S3; Nginx, PostgreSQL, Umami e il servizio backup non hanno accesso diretto alla rete esterna. L'header `X-Forwarded-Proto` originale viene conservato fino ai servizi dietro proxy.
- PostgreSQL è solo sulla rete Docker `database`, dichiarata `internal`; non ha porte pubblicate. Umami usa un database e un ruolo separati (`vivarqo_umami`) sullo stesso server PostgreSQL: non condivide lo schema applicativo Vivarqo.
- Caddy pubblica anche il sottodominio analytics `stats.vivarqo.it` con TLS e reverse proxy verso Umami. Il tracker del sito usa invece il percorso same-origin `https://vivarqo.it/umami/`, senza connessioni browser a domini terzi.
- API e worker non pubblicano porte host. Nginx, API e worker comunicano su reti Docker private; API e worker hanno connettività in uscita per email, Stripe e S3.
- Le API e i worker usano il ruolo PostgreSQL applicativo (`vivarqo_app` o l'equivalente staging), senza privilegi amministrativi. Le migrazioni usano il ruolo admin. Il backup usa un terzo account dedicato, membro soltanto del ruolo predefinito `pg_read_all_data` e con attributo `BYPASSRLS`: resta non-superuser e senza privilegi di scrittura, ma può leggere tutte le righe anche quando saranno introdotte policy Row-Level Security. Il ruolo applicativo rimane `NOBYPASSRLS`.
- Documenti, fotografie, allegati ed export sono salvati per impostazione predefinita nel volume Docker privato `private-data`, tramite `PRIVATE_STORAGE_DRIVER=local`. Il backup locale cifrato include i database PostgreSQL di Vivarqo e Umami e questo volume; S3 è una modalità opzionale e non viene usata dalla configurazione predefinita.

## Backup off-site indipendente

Il servizio locale usa Restic cifrato, ma un repository sullo stesso host o filesystem non protegge dalla perdita della VPS. Per la produzione configura nel file root-only `/etc/vivarqo/local-backup.env` una seconda destinazione Restic remota e rendila obbligatoria per i deploy:

```ini
RESTIC_OFFSITE_REPOSITORY=s3:s3.eu-central-1.amazonaws.com/<bucket>/<repository>
RESTIC_OFFSITE_PASSWORD_FILE=/etc/vivarqo/restic/offsite-password
REQUIRE_OFFSITE_BACKUP=true
AWS_ACCESS_KEY_ID=<access-key>
AWS_SECRET_ACCESS_KEY=<secret-key>
AWS_DEFAULT_REGION=eu-central-1
```

Usa un bucket privato, un account/provider separato dalla VPS e credenziali con permessi limitati al solo repository. La password del repository remoto deve essere conservata root-only (mode `0600`) e il repository va inizializzato una sola volta con `restic init` usando gli stessi valori `RESTIC_OFFSITE_REPOSITORY` e `RESTIC_OFFSITE_PASSWORD_FILE`. Non inserire password, access key o URL con credenziali nel repository Git.

Lo script `backend/scripts/backup-local-restic.sh` verifica il repository locale e quello remoto, invia entrambi gli snapshot applicativi e analytics, applica le retention e lancia `restic check` su entrambi. Con `REQUIRE_OFFSITE_BACKUP=true`, repository remoto non configurato, non raggiungibile o non inizializzato blocca il job e quindi il deploy prima delle migrazioni. La configurazione versionata non prova che il repository remoto esista o sia già attivo: serve una verifica del server e un restore drill da host indipendente.

Con Caddy → Nginx → Express impostare `TRUST_PROXY_HOPS=2`. Se cambia la catena proxy, ricalcolare il numero; non usare `true` o fiducia indiscriminata negli header forwarded.

## File di configurazione e segreti

L’invio email transazionali usa un solo provider alla volta, selezionato con `EMAIL_PROVIDER=brevo` oppure `EMAIL_PROVIDER=resend` (Brevo è il predefinito del Compose production). Creare la API key del provider scelto e salvarla nella directory segreti con il nome corrispondente: `brevo_api_key` per Brevo oppure `resend_api_key` per Resend. Compose monta esclusivamente quel file come `/run/secrets/email_provider_api_key`; non è necessario creare o montare la chiave dell'altro provider. Per Brevo, il mittente `EMAIL_FROM` deve essere verificato e il dominio deve avere SPF/DKIM configurati. Non usare la password SMTP al posto della API key.

`.env.production.example` e `.env.staging.example` contengono soltanto configurazione non segreta. Copiare il file giusto nel root del repository con nome `.env.production` oppure `.env.staging`, proteggerlo con `chmod 600` e non committarlo.

Il backoffice delle richieste privacy è riservato agli account elencati in `PRIVACY_ADMIN_EMAILS`, una lista separata da virgole di email di accesso verificate. Inserire solo account reali del personale autorizzato nel rispettivo `.env.production` o `.env.staging`; non usare il ruolo `admin` di un workspace, che riguarda esclusivamente i dati di quell'allevatore. Se la variabile resta vuota, gli endpoint interni rimangono disabilitati e nessun utente può gestire le pratiche. Gli account elencati devono essere registrati e aver verificato la propria email prima di accedere alla coda.

Il recapito pubblico per richieste relative ai dati personali è `PRIVACY_CONTACT_EMAIL`. È distinto sia dall'inbox di assistenza (`SUPPORT_INBOX_EMAIL`) sia dagli account staff autorizzati (`PRIVACY_ADMIN_EMAILS`), viene restituito da un endpoint pubblico e compare nell'informativa e nel Centro privacy. Il valore previsto per Vivarqo è `simonevairavs@gmail.com`; mantenerlo aggiornato nel file `.env.production` reale del server, oltre che nei template del repository, se il contatto cambia. In staging può essere lo stesso recapito o un contatto di test controllato.

Generare i segreti iniziali:

```bash
sudo bash backend/scripts/init-production-secrets.sh /etc/vivarqo/prod/secrets
sudo bash backend/scripts/init-production-secrets.sh /etc/vivarqo/staging/secrets
```

La directory dei segreti applicativi deve essere `root:docker` con mode `0710`: Docker Compose legge i file-backed secrets come l'utente host che esegue il comando, quindi il deploy user nel gruppo `docker` deve poter attraversare la directory. I file applicativi sono `root:root` mode `0444`, necessari perché i bind mount di Compose non rimappano uid/gid e i processi Node/PostgreSQL nei container possano leggerli. La password `restic_repository_password` è esclusa da questa regola e resta `root:root` mode `0600`; solo il servizio systemd root la legge. Gli account nel gruppo `docker` sono di fatto root-equivalent: limitarne rigorosamente l'appartenenza. Non mettere questi file in backup non cifrati o nel repository.

Lo script genera anche `umami_db_password` e `umami_app_secret` se non esistono. Questi segreti sono dedicati a Umami; non riutilizzare le password del database applicativo né chiavi di sessione Vivarqo. Il bootstrap crea in modo idempotente il ruolo e il database Umami prima del primo backup/deploy.

Oltre ai file generati, provisionare tramite secret manager:
- `brevo_api_key` se `EMAIL_PROVIDER=brevo` (API key Brevo, non la SMTP key)
- `resend_api_key` se `EMAIL_PROVIDER=resend`
- `stripe_secret_key` (`sk_live_...` in produzione, `sk_test_...` in staging)
- `stripe_webhook_secret`
- `vapid_private_key`
- `s3_access_key_id` e `s3_secret_access_key` vengono creati come valori casuali segnaposto per mantenere compatibile il Compose; con `PRIVATE_STORAGE_DRIVER=local` non vengono usati. Non sono credenziali S3 valide.

Per Umami configurare in `.env.production`:
- `UMAMI_DOMAIN=stats.vivarqo.it`: sottodominio del pannello di amministrazione, con record DNS A (e AAAA solo se IPv6 è configurato correttamente) verso lo stesso VPS.
- `UMAMI_DATABASE_NAME=vivarqo_umami` e `UMAMI_DATABASE_USER=vivarqo_umami`: database e ruolo isolati sul PostgreSQL esistente.
- `UMAMI_WEBSITE_ID=`: lasciarlo vuoto al primo deploy; verrà valorizzato dopo la creazione del sito nella dashboard Umami. Il valore viene passato come build argument Vite e richiede un nuovo build/deploy frontend.

La chiave VAPID pubblica, i Price ID Stripe mensile e annuale (`STRIPE_PRICE_MONTHLY_ID` e `STRIPE_PRICE_ANNUAL_ID`), `EMAIL_PROVIDER` (esattamente `brevo` oppure `resend`) e le configurazioni dei provider non segrete restano nei rispettivi file environment. Le chiavi, i bucket, gli account Stripe e le directory secret di staging e produzione devono essere distinti.

Il loader applicativo supporta `VARIABLE_FILE`; legge i file a runtime e non inserisce i percorsi *_FILE o i valori dei segreti nell'ambiente del processo. Staging e produzione richiedono HTTPS, email, Stripe e VAPID reali. Lo storage predefinito è `PRIVATE_STORAGE_DRIVER=local` e non richiede un account S3; se si imposta esplicitamente `PRIVATE_STORAGE_DRIVER=s3`, diventano obbligatorie le credenziali S3 complete. Staging rifiuta chiavi Stripe Live e richiede Test Mode, mentre produzione richiede Live Mode. Il container Caddy riceve soltanto dominio pubblico ed email ACME, non l'intera configurazione applicativa. La password DB viene usata per costruire la URL PostgreSQL in memoria. Le chiavi Stripe Test Mode sono rifiutate quando `VIVARQO_NODE_ENV=production`.



## Umami Analytics self-hosted

Umami è fissato a `ghcr.io/umami-software/umami:3.5.1`; il progetto non usa il tag mobile `latest`. Il container non pubblica porte host e non ha accesso egress. Il dashboard è disponibile su `https://stats.vivarqo.it`; il tracker del sito è servito first-party da `/umami/script.js` e invia gli eventi a `/umami/api/send`.

Prima del primo deploy:
1. Verificare che il record DNS `stats.vivarqo.it` punti all'IPv4 del VPS (e all'IPv6 soltanto se il VPS è raggiungibile anche via IPv6).
2. Eseguire una volta sul VPS `sudo bash backend/scripts/init-umami-secrets.sh /etc/vivarqo/prod/secrets`. Lo script crea soltanto `umami_db_password` e `umami_app_secret` se mancanti e non modifica permessi o ACL dei segreti esistenti.
3. Verificare in `.env.production` `UMAMI_DOMAIN`, `UMAMI_DATABASE_NAME`, `UMAMI_DATABASE_USER` e lasciare inizialmente vuoto `UMAMI_WEBSITE_ID`.
4. Dopo il merge della modifica su `main`, lanciare il workflow manuale di production. Il deploy avvia PostgreSQL, esegue il profilo `manual-umami-init` (creazione isolata DB/ruolo), include il nuovo database nel backup Restic, quindi avvia Umami e Caddy.
5. Accedere a `https://stats.vivarqo.it`. Per l'installazione iniziale Umami usa l'account `admin` con password temporanea `umami`: cambiarla immediatamente con una password robusta e conservarla in un password manager.
6. In Umami creare il website per `vivarqo.it` e copiare il relativo Website ID. Inserire `UMAMI_WEBSITE_ID=<id>` in `.env.production` sul VPS e lanciare un secondo deploy per ricostruire il frontend. Finché l'ID resta vuoto, Vivarqo non carica lo script tracker.
7. Accettare le statistiche nel banner/preferenze cookie per verificare l'invio; poi revocare la scelta e verificare dal Network del browser che non partano più richieste `/umami/`.

Il deploy non modifica i record DNS e non può generare il Website ID al posto dell'operatore: questi due passaggi richiedono accesso rispettivamente al provider DNS e alla dashboard Umami. Non aprire porte 3000/5432 sul firewall. Non modificare la password di Umami cambiando `APP_SECRET`: quest'ultimo è un segreto applicativo stabile e la sua rotazione invalida le sessioni.

Il tracker è opt-in e limitato alle pagine pubbliche autorizzate nel frontend. Non invia email, nome, ID account, record workspace o dati animali. La telemetria di Umami e il controllo aggiornamenti sono disattivati; l'identificativo pseudonimo ruota giornalmente. L'installazione self-hosted non applica una retention automatica ai dati analytics: occorre approvare un periodo e implementare una cancellazione pianificata prima di dichiarare la retention definita. Il backup Restic locale include anche il DB Umami, quindi gli eventi cancellati dal database primario possono rimanere nei backup fino alla rispettiva scadenza.

## Verifica della directory di backup locale

La configurazione predefinita usa una directory sul filesystem locale della VPS: non serve un secondo disco né un mountpoint. Il percorso deve però esistere, essere posseduto da root con permessi `0700` e rimanere fuori da `DockerRootDir`. La verifica consente che il backup condivida lo stesso filesystem del Docker data root e stampa un avviso esplicito: è una copia locale, non un disaster recovery.

Creare le directory con `sudo install -d -o root -g root -m 0700 /var/backups/vivarqo /var/backups/vivarqo-restic /var/cache/vivarqo-restic`, quindi verificare con `sudo bash backend/scripts/verify-production-backup-dir.sh /var/backups/vivarqo`.

Per staging usare una directory distinta, ad esempio `/var/backups/vivarqo-staging`, e un repository Restic separato. Non riutilizzare il repository o le directory di produzione.

## Avvio staging

```bash
cp .env.staging.example .env.staging
chmod 600 .env.staging
# Modificare dominio, email e Price ID; provisionare i segreti staging.
docker compose --env-file .env.staging -f backend/infra/docker/compose.production.yaml config --quiet
docker compose --env-file .env.staging -f backend/infra/docker/compose.production.yaml up -d --build
docker compose --env-file .env.staging -f backend/infra/docker/compose.production.yaml ps
```

Usare un dominio staging con DNS verso l'host e porte 80/443 raggiungibili. Eseguire su staging i test email, Stripe Test Mode/webhook, Web Push reale, upload/download di documenti e immagini tramite storage privato locale, cancellazione account e backup/restore.

## Avvio produzione

```bash
cp .env.production.example .env.production
chmod 600 .env.production
# Modificare dominio, email e Price ID; provisionare i segreti live.
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml config --quiet
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml up -d --build
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml ps
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml logs -f caddy api worker backup
```

Il firewall del provider e dell'host deve consentire pubblicamente solo 80/443 e l'accesso SSH amministrativo limitato. Non aprire 5432, 3000 o 8080. Caddy ottiene e rinnova i certificati automaticamente quando DNS e porte sono corretti.

## Storage privato locale

Con `PRIVATE_STORAGE_DRIVER=local`, documenti, fotografie degli animali, fotografie delle uova ed export vengono salvati sotto `PRIVATE_STORAGE_PATH=/app/var/private`, che in Compose è il volume persistente `private-data`. API e worker possono scriverci; il container `backup` monta lo stesso volume in sola lettura.

Il job crea due archivi abbinati con lo stesso identificativo temporale: un dump PostgreSQL in formato custom, verificato con `pg_restore --list`, e un archivio `.files.tar` dell'intero volume `private-data`, verificato con `tar -tf`. Entrambi hanno checksum SHA-256.

La pipeline locale si rifiuta di partire se il driver non è `local`: non deve mai dichiarare un backup completo mentre i file sono altrove su S3. Non cancellare o ricreare il volume `private-data` durante un deploy o una manutenzione ordinaria.

Se in futuro si sceglie S3, bisognerà predisporre un backup/versioning/replica separato per gli oggetti e una procedura di restore coerente con il database. Il backup locale descritto qui non copre il bucket S3.

## Monitoraggio Prometheus (disattivato)

Il monitoraggio applicativo è implementato nel backend, ma non è ancora collegato a un'infrastruttura operativa. Il Compose di produzione non include Prometheus né Alertmanager; il file `backend/infra/monitoring/vivarqo-push-alerts.yml` contiene soltanto regole di riferimento e non genera notifiche. Non è stato configurato un destinatario reale per gli alert.

Fino a quando non saranno disponibili raccolta privata e notifiche verificate, il monitoraggio resta esplicitamente disattivato:

- `METRICS_ENABLED` ha default `false`; l'API risponde 404 su `/metrics` se il flag è disattivato oppure se manca il Bearer token.
- Il Compose di produzione e staging imposta `METRICS_ENABLED=false` nel servizio API. Il valore prevale su quello dell'env file: aggiungere un token a `.env.production` non abilita lo scraping.
- Nginx ha una location esatta per `/metrics` che restituisce 404 e non inoltra la richiesta all'API pubblica.
- Le regole Prometheus sono archiviate, ma non vengono caricate da alcun servizio attivo.

**Non impostare `METRICS_ENABLED=true` e non pubblicare `/metrics` su Internet** per aggirare questa disattivazione. Quando l'infrastruttura sarà pronta, riattivare il monitoraggio con una modifica deliberata al Compose e al relativo controllo CI. L'assetto previsto è:

1. Eseguire Prometheus e Alertmanager su una rete Docker dedicata con `internal: true`. Collegare il servizio API anche a questa rete; non pubblicare porte host e non usare il proxy HTTPS pubblico per lo scraping.
2. Creare un Bearer token casuale di almeno 32 caratteri, salvarlo come Docker secret e montarlo soltanto nel servizio API tramite `METRICS_BEARER_TOKEN_FILE`. Configurare il target Prometheus `http://api:3000/metrics` sulla rete privata e leggere lo stesso token da un file protetto tramite `bearer_token_file`; non inserirlo nel repository, nei log o in chiaro nella configurazione.
3. Caricare le regole da `vivarqo-push-alerts.yml` e verificare che Prometheus acquisisca le metriche attese e valuti correttamente gli alert.
4. Configurare in Alertmanager una route e un receiver con un indirizzo email o webhook effettivamente presidiato. Conservare password/API token in secret separati, non usare destinatari di esempio e verificare la consegna di un alert controllato.
5. Solo dopo aver verificato scraping, autenticazione, rete e consegna end-to-end, impostare `METRICS_ENABLED=true` nel servizio API e aggiornare consapevolmente il controllo `check-production-compose.sh`. La regola Nginx che blocca l'accesso pubblico a `/metrics` deve rimanere.

Senza un destinatario reale e un alert consegnato, il monitoraggio non può essere considerato operativo. L'eventuale configurazione Sentry è separata e non sostituisce Prometheus/Alertmanager.

## Deploy manuale tramite GitHub Actions

Il workflow `.github/workflows/deploy-production.yml` è intenzionalmente solo `workflow_dispatch`: un push su `main` non distribuisce automaticamente. Il job usa l'environment GitHub `production`; configura eventuali required reviewers nelle impostazioni del repository prima di abilitarlo.

Provisionare sul server un checkout Git in `/opt/vivarqo/app`, con remote `origin` puntato al repository. L'utente SSH di deploy deve poter leggere il repository Git (chiave deploy read-only o credenziale equivalente), aggiornare il checkout e usare Docker Compose. L'utente deve avere accesso ai file `.env.production` e alle directory configurate, ma non deve poter modificare segreti condivisi da altri servizi. Deve inoltre poter avviare esclusivamente il backup locale cifrato tramite sudo non interattivo: aggiungere in `/etc/sudoers.d/vivarqo-deploy` una regola `vivarqo ALL=(root) NOPASSWD: /usr/bin/systemctl start vivarqo-local-backup.service` (sostituire `vivarqo` se il nome dell'utente deploy è diverso) e verificarla con `visudo -cf /etc/sudoers.d/vivarqo-deploy`. L'accesso al gruppo Docker equivale di fatto a privilegi root: non esporre il socket Docker a utenti non fidati. Configurare questi GitHub Actions secrets:

- `VIVARQO_DEPLOY_HOST`: hostname/IP del VPS.
- `VIVARQO_DEPLOY_USER`: utente SSH di deploy.
- `VIVARQO_DEPLOY_SSH_KEY`: chiave privata dedicata, senza passphrase oppure gestita da un agente compatibile.
- `VIVARQO_DEPLOY_KNOWN_HOSTS`: riga host key verificata fuori banda (non usare `ssh-keyscan` durante il deploy).
- `VIVARQO_PUBLIC_DOMAIN`: dominio TLS configurato in `.env.production`.

Avviare da Actions → Vivarqo production deployment → Run workflow e incollare lo SHA completo di un commit già raggiungibile da `origin/main`. Il workflow rifiuta SHA non validi o non appartenenti alla storia di `main`.

Il deploy:
1. aggiorna il checkout al commit selezionato e valida la configurazione Compose;
2. verifica che la directory backup esista, sia root-owned con permessi `0700` e sia esterna al Docker data root;
3. avvia `vivarqo-local-backup.service`: il servizio porta PostgreSQL in stato healthy, crea dump DB + archivio del volume `private-data`, verifica checksum e archivi e registra uno snapshot Restic cifrato. Un errore blocca il deploy prima delle migrazioni;
4. costruisce le immagini applicative;
5. esegue `migrate` in foreground senza dipendenze Compose aggiuntive: un exit code non zero interrompe il deploy prima dell'aggiornamento di API/web/worker;
6. aggiorna i servizi e attende `/readyz` tramite HTTPS.

**Le migrazioni Prisma non vengono annullate automaticamente.** Prima di ogni rilascio, revisionare il SQL delle nuove migration e applicare la strategia expand/contract: aggiungere prima strutture compatibili, distribuire codice che supporti vecchio e nuovo schema, migrare i dati, rimuovere colonne/indici solo in un rilascio successivo. Evitare rename/drop o cambi di tipo incompatibili nello stesso deploy. Il dump pre-deploy è una rete di sicurezza, non un rollback automatico né garanzia di compatibilità. Se readiness fallisce dopo una migration, il workflow mostra log e stato ma non tenta un ripristino distruttivo del database.

## Backup locale cifrato con Restic

La VPS può conservare le copie sul proprio disco senza un servizio cloud a pagamento. La soluzione usa due directory sullo stesso filesystem: `VIVARQO_BACKUP_DIR=/var/backups/vivarqo` per lo staging temporaneo di dump e archivio file, e `RESTIC_REPOSITORY=/var/backups/vivarqo-restic` per il repository Restic locale, cifrato e deduplicato.

Il job rimuove gli archivi temporanei in chiaro soltanto dopo il completamento di `restic backup`, della retention e di `restic check`. Il repository mantiene 7 snapshot giornalieri, 5 settimanali e 12 mensili. Viene mantenuto almeno 1 GiB di spazio libero, oltre a una stima prudenziale dello spazio necessario per archiviare DB e file. Il timer esegue il job ogni giorno alle 03:15 con un ritardo casuale fino a 30 minuti.

### Configurazione host

1. Crea le directory root-only con `sudo install -d -o root -g root -m 0700 /var/backups/vivarqo /var/backups/vivarqo-restic /var/cache/vivarqo-restic` e verifica il percorso con `sudo bash backend/scripts/verify-production-backup-dir.sh /var/backups/vivarqo`.

2. Genera i segreti con `sudo backend/scripts/init-production-secrets.sh /etc/vivarqo/prod/secrets`. Il comando crea `restic_repository_password` con permessi `0600`. **Conservane una copia offline sicura**: senza la password il repository cifrato non è recuperabile. Il file non viene montato nei container applicativi.

3. Crea `/etc/vivarqo/local-backup.env`, posseduto da root e con modalità `0600`, con questi valori:

    COMPOSE_ENV_FILE=/opt/vivarqo/app/.env.production
    COMPOSE_FILE=/opt/vivarqo/app/backend/infra/docker/compose.production.yaml
    VIVARQO_BACKUP_DIR=/var/backups/vivarqo
    RESTIC_REPOSITORY=/var/backups/vivarqo-restic
    RESTIC_PASSWORD_FILE=/etc/vivarqo/prod/secrets/restic_repository_password
    RESTIC_HOSTNAME=vivarqo-prod
    BACKUP_MIN_FREE_KIB=1048576

   Il valore di `VIVARQO_BACKUP_DIR` deve coincidere con quello in `.env.production`. Proteggi il file con `sudo chown root:root /etc/vivarqo/local-backup.env` e `sudo chmod 0600 /etc/vivarqo/local-backup.env`.

4. Inizializza il repository una sola volta: `sudo bash -c 'set -a; . /etc/vivarqo/local-backup.env; set +a; restic init'`. Il job non lo inizializza automaticamente: se il percorso o la password sono sbagliati, deve fallire invece di creare un repository vuoto al posto di uno esistente.

5. Installa e abilita service e timer: `sudo install -m 0644 backend/systemd/vivarqo-local-backup.service /etc/systemd/system/` e `sudo install -m 0644 backend/systemd/vivarqo-local-backup.timer /etc/systemd/system/`; poi esegui `sudo systemctl daemon-reload`, `sudo systemctl enable --now vivarqo-local-backup.timer` e `sudo systemctl start vivarqo-local-backup.service`. Controlla con `sudo systemctl status vivarqo-local-backup.service` e `sudo journalctl -u vivarqo-local-backup.service --no-pager -n 100`.

Il service avvia PostgreSQL senza ricrearlo, attende `pg_isready`, esegue il container one-shot `backup`, verifica entrambe le coppie archivio/checksum e invia la directory temporanea a Restic. Usa un lock per impedire due backup simultanei. Se una fase fallisce, non cancella le copie temporanee; un'esecuzione successiva può riprovare.

### Deploy e backup prima delle migrazioni

Il workflow GitHub Actions richiede che service e repository locale siano già configurati. Prima di abilitare i deploy, verifica che l'utente SSH di deploy possa eseguire soltanto `sudo -n /usr/bin/systemctl start vivarqo-local-backup.service`. Il workflow esegue il backup completo prima delle migrazioni e blocca il deploy in caso di errore. Un push su `main` non avvia automaticamente la distribuzione: il workflow rimane manuale.

## Database e privilegi

La password admin, quella del ruolo applicativo e quella del ruolo backup sono generate separatamente. All'inizializzazione del volume PostgreSQL, `init-app-role.sh` crea il ruolo app senza privilegi SUPERUSER/CREATEDB/CREATEROLE e gli assegna DML sulle tabelle e uso delle sequenze. Crea anche il ruolo backup, senza privilegi di scrittura o amministrativi, con accesso predefinito `pg_read_all_data`. Le migrazioni usano il ruolo admin perché possono creare tabelle, indici ed estensioni. API e worker usano esclusivamente il ruolo app; il container backup usa esclusivamente il ruolo read-only.

Gli script init PostgreSQL vengono eseguiti soltanto quando il volume dati viene inizializzato per la prima volta. Una rotazione successiva della password app richiede l'aggiornamento coordinato del secret e del ruolo DB prima del riavvio dei servizi; non eliminare il volume per applicare una rotazione.

## Backup e disaster recovery

Il backup automatico comprende database e file privati: PostgreSQL viene esportato in formato custom con il ruolo dedicato read-only; documenti, foto ed export vengono archiviati dal volume Docker `private-data`; entrambi gli archivi hanno checksum SHA-256, controlli di leggibilità e cifratura tramite repository Restic locale.

Le copie cifrate sono conservate sullo stesso filesystem della VPS. Questo protegge da alcuni errori logici o da deploy problematici finché il repository resta intatto, ma **non** protegge da guasto/perdita del disco, cancellazione o compromissione dell'intera VPS, ransomware con privilegi root o perdita della password Restic. Non è un backup off-site e non soddisfa da solo un piano di disaster recovery.

Il dump PostgreSQL e l'archivio file vengono creati in sequenza mentre l'applicazione resta attiva: non sono uno snapshot transazionale unico. Per questo motivo può esistere una breve finestra di inconsistenza per upload o cancellazioni effettuati durante il backup. Eseguire i backup in una fascia di basso utilizzo, ripristinare sempre la coppia con lo stesso timestamp e svolgere periodicamente un restore drill isolato.

Il repository locale è cifrato, ma i dati applicativi in esecuzione (volume PostgreSQL e volume `private-data`) non diventano automaticamente cifrati dal fatto che Restic cifri le copie. Verificare separatamente la cifratura del disco/host offerta dal provider e limitare gli accessi root. Per protezione da perdita fisica della VPS servirà in futuro una seconda copia esterna o su un dispositivo indipendente; quella copia non è prevista in questa configurazione gratuita.

## Ripristino dal repository Restic locale

Il restore va provato prima in un ambiente isolato. Non ripristinare direttamente sul database o sul volume file attualmente in uso.

1. Elenca separatamente gli snapshot applicativi e quello analytics:

    sudo bash -c 'set -a; . /etc/vivarqo/local-backup.env; set +a; restic snapshots --tag vivarqo'
    sudo bash -c 'set -a; . /etc/vivarqo/local-backup.env; set +a; restic snapshots --tag umami'

2. Prepara una directory vuota su un filesystem con spazio sufficiente. Scegli uno snapshot applicativo e, per ripristinare anche le statistiche, lo snapshot Umami latest-only più recente:

    sudo install -d -o root -g root -m 0700 /mnt/vivarqo-restore
    sudo bash -c 'set -a; . /etc/vivarqo/local-backup.env; set +a; export RESTIC_SNAPSHOT="<application-snapshot-id>" RESTIC_UMAMI_SNAPSHOT="<umami-snapshot-id>" VIVARQO_RESTORE_ROOT=/mnt/vivarqo-restore; exec bash /opt/vivarqo/app/backend/scripts/restore-postgres-restic.sh'

   RESTIC_UMAMI_SNAPSHOT è opzionale se devi ripristinare soltanto l'applicazione o verificare uno snapshot combinato legacy. I due snapshot sono indipendenti: quello analytics può essere più recente dello snapshot applicativo. Lo script rifiuta una directory non vuota, verifica checksum e archivi e non modifica alcun database né volume Docker.

3. Ripristina il dump Vivarqo e il dump Umami in database nuovi e vuoti distinti usando PostgreSQL 18 e `pg_restore`; estrai l'archivio `.files.tar` abbinato al dump Vivarqo in un volume `private-data` nuovo e vuoto. Non ripristinare mai il dump Umami nel database applicativo e non mescolare dump/file di snapshot differenti.

4. Avvia un ambiente Compose isolato con database e volume ripristinati. Verifica login, record principali, download di documenti, immagini animali/uova ed export. Registra snapshot, durata, risultati e anomalie. Solo dopo un controllo completo pianifica un cutover separato.

Per un restore su un host diverso occorrono anche una copia esterna del repository Restic e la password salvata offline. Il repository sul disco della VPS non aiuta se la VPS o il disco sono persi.

## File privati: restore locale e modalità S3 opzionale

La modalità predefinita `PRIVATE_STORAGE_DRIVER=local` salva gli oggetti con chiavi casuali sotto `/app/var/private`, sul volume persistente Compose `private-data`. L'archivio `.files.tar` contiene il contenuto di quel volume. Durante un restore usa sempre il file archivio abbinato al dump PostgreSQL dello stesso snapshot: i record DB contengono le chiavi degli oggetti e devono corrispondere ai file recuperati.

Il codice conserva anche il driver S3 per eventuali deployment futuri. Se si imposta `PRIVATE_STORAGE_DRIVER=s3`, occorrono `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` e `S3_SECRET_ACCESS_KEY`; l'endpoint personalizzato deve usare HTTPS. **La pipeline locale descritta in questa guida si rifiuta di eseguire il backup completo in modalità S3**, perché il volume `private-data` non contiene quegli oggetti. Prima di passare a S3 bisogna implementare e verificare una strategia separata di backup/replica degli oggetti e il restore coordinato con PostgreSQL.
