# Informativa cookie e tecnologie analoghe — Vivarqo

**Versione:** 1.0-review  
**Aggiornamento:** 10 dicembre 2026  
**Stato:** bozza completa per revisione; non efficace fino alla verifica della build e del dominio di produzione.

## 1. Ambito e stato dei servizi facoltativi

Questa informativa riguarda cookie e tecnologie analoghe, compresi localStorage, service worker, identificatori e richieste di rete. Nel registro applicativo `OPTIONAL_COOKIE_SERVICES` non risultano attualmente configurati servizi facoltativi di analytics o marketing. Il banner è informativo e propone la presa visione, non raccoglie un consenso generico per strumenti che non sono presenti.

La classificazione effettiva deve essere verificata sulla build pubblicata e sull'infrastruttura del dominio. Componenti aggiunti fuori dal repository possono modificare l'inventario.

## 2. Cookie di sessione

In produzione il cookie di sessione si chiama `__Host-vivarqo_session`. È HttpOnly, Secure, SameSite=Lax e limitato al percorso `/`. La sessione scade dopo 30 giorni di inattività, viene rinnovata quando resta meno di una settimana e non può superare 90 giorni dalla creazione. Il cookie è necessario per autenticare l'utente e mantenere la sessione.

In sviluppo locale il nome è `vivarqo_session` e gli attributi Secure dipendono dall'ambiente. Il cookie contiene un token casuale opaco, del quale il database conserva soltanto l'hash.

## 3. Cookie CSRF

In produzione il cookie si chiama `__Host-vivarqo_csrf`. È HttpOnly, Secure, SameSite=Lax, limitato a `/` e ha una durata di 24 ore. Il token corrispondente è restituito dall'endpoint CSRF e deve essere rinviato nell'header `X-CSRF-Token` per le richieste mutative del browser. È uno strumento di sicurezza, non un identificatore pubblicitario.

In sviluppo locale il nome è `vivarqo_csrf`.

## 4. Local storage e service worker

La chiave localStorage `vivarqo:cookie-preferences` memorizza la versione dell'informativa, la data e la sola presa visione del banner. Non memorizza preferenze di marketing perché non vi sono servizi facoltativi registrati. La cancellazione dei dati del browser rimuove tale memoria e può far ricomparire il banner.

Il service worker PWA memorizza la shell dell'applicazione e gli asset statici per supportare il caricamento dell'interfaccia. Il codice esclude esplicitamente le richieste `/api/`, `/api` e `/metrics` dalla gestione cache; i dati privati dell'account non vengono memorizzati nella cache del service worker.

## 5. Terze parti, analytics e monitoraggio

Nel codice frontend esaminato non risultano Google Analytics, pixel pubblicitari, tag manager o altri servizi facoltativi di marketing. I pagamenti sono gestiti tramite checkout Stripe; le email transazionali sono inviate dal provider configurato; il servizio Web Push usa gli endpoint del browser. Questi flussi sono descritti anche nell'informativa privacy e nel registro dei fornitori.

Sentry è opzionale per error monitoring lato server. Prometheus e Alertmanager non sono inclusi nel Compose di produzione, e `/metrics` è disabilitato e bloccato da Nginx. Se in futuro vengono aggiunti servizi analytics, advertising o tracciamento non strettamente necessario, questa informativa e il banner dovranno essere aggiornati e gli strumenti bloccati fino al consenso valido, ove richiesto.

## 6. Gestione delle preferenze

Poiché il registro dei servizi facoltativi è vuoto, l'interfaccia mostra il pulsante “Ho capito”. Questa azione registra soltanto la presa visione e non abilita tecnologie facoltative.

Se il registro verrà popolato in futuro, dovranno essere disponibili accettazione, rifiuto e personalizzazione con pari facilità, disattivazione predefinita e revoca sempre accessibile. L'informativa e la versione delle preferenze dovranno essere aggiornate contestualmente.

## 7. Verifiche sulla versione pubblicata

La classificazione descritta deriva dal codice sorgente e deve essere verificata sulla build e sul dominio effettivamente pubblicati: cookie prima e dopo login, local/session storage, richieste di rete, script, CDN, hosting, error monitoring e servizi del browser. Eventuali differenze infrastrutturali prevalgono su questa analisi del repository e richiedono un aggiornamento dell'informativa.

## 8. Contatto

Per domande su cookie e tecnologie analoghe utilizza il recapito privacy pubblicato nell'applicazione o il modulo del Centro Assistenza.

Riferimenti: art. 122 del Codice Privacy, direttiva ePrivacy e Linee guida del Garante per la protezione dei dati personali del 10 giugno 2021.
