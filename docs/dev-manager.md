# Vivarqo Manager — guida operativa

Questa guida spiega come installare, avviare, usare, aggiornare e arrestare il supervisore Vivarqo. Il manager ha due modalità distinte:

- **Development (Windows/Linux):** prepara l'ambiente di sviluppo, installa le dipendenze, avvia PostgreSQL locale e i processi API, worker e frontend.
- **Production (Linux VPS):** avvia e sorveglia lo stack Docker Compose di produzione. Non installa dipendenze Node del progetto e, quando il manager viene fermato, lascia intenzionalmente attivi i container.

> Non usare il Compose di sviluppo su una VPS pubblica. Per il deployment pubblico segui anche [Deployment production/staging](../backend/docs/production-deployment.md): questa guida riguarda il processo manager, non sostituisce la configurazione di dominio, TLS, provider, backup e segreti.

## 1. Windows — prima installazione e primo avvio

### Prerequisiti

Installa e verifica:

- Windows 10/11;
- Git;
- Node.js **24.11.x** (la versione deve essere almeno 24.11 e inferiore a 25);
- Corepack/pnpm 10.20;
- Docker Desktop con Docker Compose v2, avviato e funzionante.

Apri PowerShell e controlla:

```powershell
node --version
corepack --version
docker --version
docker compose version
```

Se pnpm non è già disponibile, abilita Corepack:

```powershell
corepack enable
corepack prepare pnpm@10.20.0 --activate
pnpm --version
```

### Scaricare il progetto

Se non hai ancora il repository:

```powershell
git clone https://github.com/VairaSimone/Vivarqo.git
cd Vivarqo
```

Se il repository è già presente, entra nella sua cartella e aggiorna il branch:

```powershell
cd C:\percorso\Vivarqo
git switch main
git pull --ff-only origin main
```

### Avviare il manager

Dalla cartella principale del repository:

```powershell
pnpm dev:manager
```

In alternativa fai doppio clic su `dev-manager.cmd`.

Al primo avvio e agli avvii successivi il manager:
1. verifica Node, pnpm e Docker Compose;
2. crea `.env` copiando `.env.example` solo se manca, con permessi privati, e genera un CSRF secret casuale per lo sviluppo;
3. normalizza i placeholder opzionali e valida la configurazione prima di avviare i servizi, senza stampare segreti;
4. esegue `pnpm install --frozen-lockfile`; gli script di installazione consentiti sono limitati alla allowlist `onlyBuiltDependencies` in `pnpm-workspace.yaml`;
5. controlla la porta host di PostgreSQL, riutilizza quella del container Vivarqo già attivo oppure sceglie una porta libera e sincronizza `VIVARQO_POSTGRES_HOST_PORT` e il `DATABASE_URL` locale;
6. non termina processi PostgreSQL o altri servizi esterni che occupano porte;
7. avvia PostgreSQL, attende `pg_isready`, genera il client Prisma e verifica/applica lo schema tramite `db:ensure`;
8. compila una sola volta i Contracts condivisi, poi avvia API, worker e frontend;
9. apre la dashboard locale.

Se una dipendenza richiede uno script non presente nella allowlist, il manager non lo autorizza automaticamente: mostra il pacchetto e indica di verificarne la provenienza prima di usare `pnpm approve-builds`. Se trova una configurazione VAPID parziale o una coppia di chiavi non valida, si ferma indicando i nomi delle variabili da correggere senza mostrarne i valori.

La preparazione può richiedere diversi minuti al primo avvio perché Docker deve scaricare le immagini e pnpm deve installare i pacchetti.

URL predefiniti:
- Dashboard manager: http://127.0.0.1:4179
- Frontend: http://127.0.0.1:5173
- API health: http://127.0.0.1:3000/healthz

La dashboard del manager è separata dall'interfaccia utente di Vivarqo. Se la porta 4179 è già occupata, imposta `VIVARQO_MANAGER_PORT` a una porta libera prima dell'avvio.

### Avvii successivi su Windows

Quando hai già clonato e configurato il progetto:
1. avvia Docker Desktop e attendi che Docker Engine sia pronto;
2. apri PowerShell nella cartella del repository;
3. esegui `pnpm dev:manager` oppure `dev-manager.cmd`;
4. apri http://127.0.0.1:4179.

Non devi cancellare `.env`, reinstallare manualmente le dipendenze o ricreare il database a ogni avvio. Il manager verifica le dipendenze e usa il volume Docker già esistente. Se il progetto è stato aggiornato, fai prima `git pull --ff-only`; il manager non sostituisce la procedura di aggiornamento del codice.

### Arrestare lo sviluppo

Premi `Ctrl+C` nella finestra del manager. Il manager termina API, worker, frontend e i processi figli che ha avviato; chiude la dashboard. PostgreSQL resta attivo nel container e i dati persistenti non vengono cancellati.

Per arrestare anche PostgreSQL, fallo esplicitamente dalla cartella repository:

```powershell
docker compose -f backend/infra/docker/compose.yaml stop postgres
```

Per riavviarlo:

```powershell
docker compose -f backend/infra/docker/compose.yaml start postgres
```

**Non usare `docker compose down -v` se vuoi conservare il database:** l'opzione `-v` elimina i volumi.

## 2. Linux VPS — installazione da zero

La modalità production del manager è supportata su Linux. La VPS deve essere già predisposta con DNS, firewall, Docker, segreti e configurazione production. Il manager non configura da solo DNS, certificati, account Stripe/email o credenziali provider.

### 2.1 Prerequisiti host

Predisponi una VPS Linux supportata dal provider, con:
- accesso SSH amministrativo;
- DNS del dominio puntato all'indirizzo pubblico della VPS;
- porte TCP 80 e 443 raggiungibili da Internet per Caddy/HTTPS;
- porta SSH accessibile solo dagli indirizzi amministrativi quando possibile;
- Docker Engine e Docker Compose v2;
- Git;
- Node.js 24.11.x;
- spazio libero sufficiente per database, file privati e repository Restic locale (la configurazione predefinita usa lo stesso filesystem della VPS, senza richiedere un secondo volume).

Non pubblicare le porte 5432, 3000, 8080 o 4179 sul firewall. Il manager espone la dashboard soltanto su `127.0.0.1`.

Verifica le versioni:

```bash
node --version
docker --version
docker compose version
git --version
```

Il processo systemd usa l'eseguibile Node indicato in `ExecStart`: verifica il percorso con `command -v node` e correggi l'unità se non è `/usr/bin/node`.

### 2.2 Creare utente e directory

Esempio con utente di servizio `vivarqo` e checkout del repository in `/opt/vivarqo/app`:

```bash
sudo groupadd --system vivarqo 2>/dev/null || true
sudo useradd --system --create-home --gid vivarqo --shell /usr/sbin/nologin vivarqo 2>/dev/null || true
sudo usermod -aG docker vivarqo

sudo install -d -o vivarqo -g vivarqo -m 0750 /opt/vivarqo/app
sudo install -d -o root -g docker -m 0710 /etc/vivarqo/prod/secrets
```

L'accesso al gruppo `docker` equivale, nella pratica, a privilegi root sull'host: concedilo solo all'account di servizio che deve gestire i container. Dopo aver modificato i gruppi, le nuove sessioni devono ricaricare l'appartenenza.

Clona il repository:

```bash
sudo -u vivarqo git clone https://github.com/VairaSimone/Vivarqo.git /opt/vivarqo/app
cd /opt/vivarqo/app
sudo -u vivarqo git switch main
```

### 2.3 Creare i segreti

Genera le password DB e il CSRF secret:

```bash
sudo /opt/vivarqo/app/backend/scripts/init-production-secrets.sh /etc/vivarqo/prod/secrets
```

Lo script crea:
- `postgres_admin_password`
- `postgres_app_password`
- `postgres_backup_password`
- `csrf_secret`
- `restic_repository_password` (permesso `0600`, mai `0444`)

Devi inoltre provisionare tramite secret manager o procedura sicura i file seguenti, con i valori reali dei provider. Per l'email crea **soltanto** il file del provider selezionato in `.env.production`: `brevo_api_key` con `EMAIL_PROVIDER=brevo`, oppure `resend_api_key` con `EMAIL_PROVIDER=resend`. Compose espone il file selezionato ai container con un unico mount.

- `stripe_secret_key`
- `stripe_webhook_secret`
- `vapid_private_key`

Lo script genera anche i file S3 segnaposto per il Compose. Con `PRIVATE_STORAGE_DRIVER=local` non servono chiavi S3 reali e i valori segnaposto non vengono usati.

Compose legge i file-backed secrets come l'utente host che esegue `docker compose`: il deploy user appartiene quindi al gruppo `docker` e deve poter attraversare la directory dei segreti. La directory è `root:docker` mode `0710`; i segreti montati nei container sono `root:root` mode `0444`. La password Restic resta separata e accessibile soltanto a root (`0600`).

```bash
sudo chown root:root /etc/vivarqo/prod/secrets/*
sudo find /etc/vivarqo/prod/secrets -maxdepth 1 -type f ! -name restic_repository_password -exec chmod 0444 {} +
sudo chown root:root /etc/vivarqo/prod/secrets/restic_repository_password
sudo chmod 0600 /etc/vivarqo/prod/secrets/restic_repository_password
sudo chown root:docker /etc/vivarqo/prod/secrets
sudo chmod 0710 /etc/vivarqo/prod/secrets
```

Il gruppo `docker` equivale sostanzialmente a root: includi soltanto amministratori fidati.

Usa credenziali e risorse **Live** per Stripe solo in produzione. Non mettere mai i valori segreti nel repository, in `.env.production`, nei log o nei comandi salvati nella history della shell. Per staging usa directory, database, dominio, storage e chiavi Stripe Test completamente separati.

### 2.4 Preparare il backup locale cifrato

La VPS IONOS in uso ha un solo disco virtuale. La configurazione prevista usa quindi directory locali root-only: non creare un mountpoint fittizio e non eseguire `parted`, `mkfs` o `mount` sul disco principale.

Dopo il clone del repository, crea le directory:

```bash
sudo install -d -o root -g root -m 0700 /var/backups/vivarqo
sudo install -d -o root -g root -m 0700 /var/backups/vivarqo-restic
sudo install -d -o root -g root -m 0700 /var/cache/vivarqo-restic
sudo bash /opt/vivarqo/app/backend/scripts/verify-production-backup-dir.sh /var/backups/vivarqo
```

La verifica deve riportare che backup e Docker data root condividono il filesystem. È atteso su questa VPS, ma significa anche che la copia non sopravvive alla perdita del disco o dell'host. La configurazione Restic, il file password, il timer systemd e il restore drill sono descritti in [Deployment production/staging](../backend/docs/production-deployment.md). Non abilitare i deploy finché il repository Restic e `vivarqo-local-backup.service` non sono configurati e testati.

### 2.5 Configurare l'ambiente production

Copia il modello non segreto:

```bash
sudo install -o vivarqo -g vivarqo -m 0600 /opt/vivarqo/app/.env.production.example /opt/vivarqo/app/.env.production
sudoedit /opt/vivarqo/app/.env.production
```

Nel file `/opt/vivarqo/app/.env.production`, mantieni **`VIVARQO_ENV_FILE=../../../.env.production`** (perché è il percorso relativo alla directory del Compose) e configura almeno:

- `COMPOSE_PROJECT_NAME=vivarqo-prod`
- `VIVARQO_NODE_ENV=production`
- `VIVARQO_SECRETS_DIR=/etc/vivarqo/prod/secrets`
- `VIVARQO_BACKUP_DIR=/var/backups/vivarqo`
- `PUBLIC_DOMAIN`, `ACME_EMAIL`, `APP_ORIGIN`, `API_ORIGIN`
- `TRUST_PROXY_HOPS=2` per la catena Caddy → Nginx → API prevista dal Compose;
- `DATABASE_NAME`, `DATABASE_ADMIN_USER`, `DATABASE_USER`, `DATABASE_BACKUP_USER`;
- `EMAIL_FROM`, `STRIPE_PRICE_ID`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`;
- `PRIVATE_STORAGE_DRIVER=local` (default), per salvare documenti e immagini nel volume privato persistente;
- `BACKUP_MIN_FREE_KIB=1048576` come riserva minima di spazio libero.

Sostituisci tutti i valori di esempio: dominio, email, Price ID e chiave VAPID pubblica devono essere reali. Configura DNS, sender email e Stripe prima dell'avvio. S3 non è necessario con il driver locale. Le credenziali private rimangono nei file della directory `VIVARQO_SECRETS_DIR`, non nel file environment.

Verifica proprietà e permessi:

```bash
sudo chown vivarqo:vivarqo /opt/vivarqo/app/.env.production
sudo chmod 0600 /opt/vivarqo/app/.env.production
```

### 2.6 Validare Compose e avviare lo stack la prima volta

Esegui i comandi come utente `vivarqo`, dalla root del repository:

```bash
cd /opt/vivarqo/app
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml config --quiet
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml up -d
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml ps
```

Il comando `config --quiet` deve terminare senza errori: se fallisce, non avviare il servizio. `up -d` costruisce le immagini necessarie se non sono ancora disponibili, avvia PostgreSQL, esegue le migrazioni e porta su API, worker, web e Caddy. Il servizio one-shot `backup` è escluso dall'avvio ordinario tramite il profilo `manual-backup`; i backup sono eseguiti da `vivarqo-local-backup.service` tramite timer systemd e prima delle migrazioni nel workflow GitHub Actions.

Controlla i log iniziali:

```bash
docker compose --env-file /opt/vivarqo/app/.env.production -f backend/infra/docker/compose.production.yaml logs --tail=200 postgres migrate api worker web caddy
```

Verifica che:
- PostgreSQL sia healthy;
- `migrate` termini con exit code 0;
- API e web risultino healthy;
- Caddy abbia ottenuto il certificato HTTPS;
- il timer `vivarqo-local-backup.timer` sia attivo e l'ultimo `vivarqo-local-backup.service` sia terminato con exit code 0.

### 2.7 Installare e avviare systemd

Il repository contiene `deploy/systemd/vivarqo-manager.service`. Il file predefinito assume:
- repository in `/opt/vivarqo/app`;
- utente/gruppo `vivarqo`;
- Node in `/usr/bin/node`;
- environment file in `/opt/vivarqo/app/.env.production`.

Se uno di questi percorsi è diverso, modifica il file prima di installarlo. Poi:

```bash
sudo install -m 0644 /opt/vivarqo/app/deploy/systemd/vivarqo-manager.service /etc/systemd/system/vivarqo-manager.service
sudo systemctl daemon-reload
sudo systemctl enable --now vivarqo-manager
sudo systemctl status vivarqo-manager
```

Da questo momento systemd avvia il manager al boot e lo riavvia se il processo termina inaspettatamente. Il manager esegue `docker compose up -d`, controlla i container ogni 10 secondi, raccoglie i log e richiede il recupero dei servizi non sani.

**Nota:** l'unità usa `SupplementaryGroups=docker`. Verifica che l'utente esista e che il gruppo `docker` sia installato. Il manager deve essere eseguito in una sola istanza per stack.

### 2.8 Aprire la dashboard dalla propria postazione

La dashboard non è pubblicata su Internet e non va esposta tramite Caddy o firewall. Dal PC amministratore apri un tunnel SSH:

```bash
ssh -N -L 4179:127.0.0.1:4179 utente-ssh@IP-DELLA-VPS
```

Lascia il tunnel aperto e visita sul PC:

http://127.0.0.1:4179

Se hai cambiato `VIVARQO_MANAGER_PORT`, usa la stessa porta sia nel tunnel sia nell'URL. Chiudendo il tunnel non arresti il manager o i servizi Vivarqo.

## 3. Utilizzo quotidiano sulla VPS

### Avvio e stato

Con systemd abilitato, dopo un reboot non devi lanciare manualmente il manager:

```bash
sudo systemctl status vivarqo-manager
sudo systemctl start vivarqo-manager
sudo systemctl restart vivarqo-manager
```

- `start`: avvia il manager se è fermo.
- `restart`: riavvia il manager; i container production restano attivi e vengono riadottati dal manager.
- `status`: mostra lo stato dell'unità systemd.

### Arresto

```bash
sudo systemctl stop vivarqo-manager
```

Questo arresta **solo il supervisore e la dashboard**. Non arresta API, worker, frontend, PostgreSQL, Caddy o backup: i container restano gestiti da Docker e dalle rispettive restart policy.

Per fermare intenzionalmente lo stack applicativo durante una manutenzione:

```bash
cd /opt/vivarqo/app
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml stop
```

Per riavviarlo:

```bash
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml up -d
sudo systemctl start vivarqo-manager
```

Non usare `down -v` come comando di arresto ordinario: rimuove i volumi e può distruggere database e file privati.

### Consultare log e diagnostica

Log del manager e systemd:

```bash
sudo journalctl -u vivarqo-manager -f
sudo journalctl -u vivarqo-manager --since "1 hour ago"

tail -f /opt/vivarqo/app/.dev-manager/logs/manager.log
```

Log dei container:

```bash
cd /opt/vivarqo/app
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml ps
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml logs --tail=200 api worker postgres
```

La dashboard mostra:
- stato dei servizi e dettagli dell'ultimo controllo;
- numero di riavvii richiesti dal manager;
- log live e filtri per livello/servizio;
- diagnostica raggruppata;
- aggiornamenti automatici e riconnessione SSE.

I log persistenti del manager si trovano in `.dev-manager/logs/manager.log`; la dashboard mostra gli ultimi record disponibili. I log Docker restano consultabili con `docker compose logs`.

### Cosa fa il manager in automatico

- controlla lo stato dei container production;
- tenta il recupero dei container mancanti o non sani, con intervallo minimo tra i tentativi;
- verifica l'heartbeat worker nel database e tenta il riavvio se risulta assente/scaduto;
- registra eventi e diagnostica;
- mantiene la dashboard disponibile solo su loopback.

Non sostituisce backup off-site, monitoraggio del provider, alerting esterno, aggiornamento sicuro delle immagini o prove periodiche di disaster recovery.

## 4. Aggiornare Vivarqo senza perdere i dati

Il manager **non** esegue deploy del nuovo codice. Per questo repository usa il workflow manuale GitHub Actions **Vivarqo production deployment** documentato in [production-deployment.md](../backend/docs/production-deployment.md).

Prima del deploy verifica che il timer `vivarqo-local-backup.timer` sia attivo, che l'ultimo `vivarqo-local-backup.service` sia terminato con exit code 0, che il repository Restic sia leggibile e che lo spazio libero sia sufficiente. Verifica inoltre che `PRIVATE_STORAGE_DRIVER=local` sia coerente con i file effettivamente archiviati nel volume `private-data` e che le nuove migrazioni siano state revisionate con la strategia expand/contract.

Il workflow crea uno snapshot cifrato di PostgreSQL e dei file privati prima delle migrazioni e interrompe il deploy se il backup fallisce. Non eseguire `git pull`, `docker compose build` o migrazioni manuali sul server per sostituire quella procedura.

Dopo il deploy controlla:

```bash
cd /opt/vivarqo/app
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml ps
docker compose --env-file .env.production -f backend/infra/docker/compose.production.yaml logs --tail=200 migrate api worker web caddy
sudo systemctl status vivarqo-local-backup.timer
sudo systemctl status vivarqo-local-backup.service
```

Il backup locale sullo stesso filesystem non protegge dalla perdita della VPS o del disco. Il manager non effettua deploy, backup off-site o restore automatici.

## 5. Windows — notifiche desktop in background

Le notifiche sono mostrate tramite PowerShell/.NET WinForms e richiedono una sessione desktop Windows interattiva. Minimizzare la finestra del manager è supportato; eseguirlo come servizio Windows in Session 0 non lo è.

Per un test reale:
1. avvia `pnpm dev:manager`;
2. minimizza la finestra;
3. apri una seconda PowerShell nella root del repository;
4. esegui:

```powershell
pnpm test:dev-manager:notifications
```

Il test termina forzatamente il processo API, attende che il manager lo riavvii e chiede conferma visiva della notifica. Se non compare, controlla le impostazioni notifiche di Windows e Non disturbare.

## 6. Comandi di test e drill

Dalla root del repository:

```bash
pnpm check:dev-manager
pnpm test:dev-manager
pnpm test:dev-manager:integration
pnpm test:dev-manager:postgres
pnpm test:dev-manager:production
```

I test PostgreSQL e production sono distruttivi **solo per le risorse temporanee di test che creano**: usano Docker Compose e devono essere eseguiti su una macchina di sviluppo/CI, mai puntandoli a un ambiente production. Non eseguire test di resilienza su un database con dati reali.

## 7. Risoluzione problemi

| Problema | Controlli e azioni |
|---|---|
| Docker non disponibile | Avvia Docker Desktop su Windows; su VPS controlla `systemctl status docker` e `docker info`. |
| pnpm non trovato (sviluppo) | `corepack enable` e `corepack prepare pnpm@10.20.0 --activate`. |
| Porta dashboard occupata | Imposta `VIVARQO_MANAGER_PORT` su una porta libera e riavvia il manager. |
| Porta PostgreSQL host occupata | Il manager controlla il processo, non lo termina, seleziona una porta host libera e sincronizza il `.env`. |
| Script pnpm ignorati | I pacchetti approvati sono dichiarati in `onlyBuiltDependencies`; per nuove dipendenze verifica il pacchetto prima dell'approvazione manuale. |
| Configurazione ambiente non valida | Il manager esegue un preflight e indica la variabile o il gruppo VAPID da correggere. I provider opzionali possono restare vuoti. |
| PostgreSQL non diventa ready | Controlla `docker compose logs postgres`, spazio disco e stato del volume. Non cancellare il volume come tentativo di riparazione. |
| API/frontend non partono | Controlla dashboard, `.dev-manager/logs` e `docker compose logs` (su production). Verifica prima configurazione e dipendenze. |
| systemd entra in restart loop | `journalctl -u vivarqo-manager -n 200 --no-pager`; controlla percorso Node, permessi del repository, environment file e accesso al socket Docker. |
| Production Compose config fallisce | Esegui `docker compose ... config --quiet`; controlla tutte le variabili obbligatorie e l'esistenza dei file secret. |
| Dashboard VPS non raggiungibile | Verifica `systemctl status vivarqo-manager`, la porta locale e il tunnel SSH. Non aprire 4179 nel firewall. |
| Backup non parte | Verifica spazio libero, permessi `0700`, stato di `vivarqo-local-backup.timer` e log con `journalctl -u vivarqo-local-backup.service`. Il repository Restic deve essere inizializzato e la password disponibile. |

## 8. Sicurezza e limiti operativi

- La dashboard ascolta su `127.0.0.1`, controlla l'indirizzo remoto e valida l'header Host. Non configurare un reverse proxy pubblico verso la porta 4179.
- Per accesso remoto usa SSH tunnel e proteggi l'accesso SSH con chiavi, utenti autorizzati e firewall.
- Il gruppo Docker concede privilegi equivalenti a root.
- Non cancellare i volumi Docker per risolvere errori di avvio.
- Il manager non è un sistema di backup e non garantisce da solo il disaster recovery.
- Le notifiche desktop sono una funzione Windows; su Linux la supervisione è affidata a systemd, log e strumenti esterni di alerting.
- La modalità production è supportata solo su Linux. Non eseguire `VIVARQO_MANAGER_MODE=production` su Windows.
- Esegui una sola istanza del manager per ogni stack Compose.

Per configurazione completa di staging/production, segreti, rete, storage locale, TLS e backup: [backend/docs/production-deployment.md](../backend/docs/production-deployment.md).
