# Dichiarazione di accessibilità — Vivarqo

**Versione:** 1.0  
**Ultimo aggiornamento:** 12 dicembre 2026

## 1. Ambito e impegno

Questa dichiarazione riguarda il sito pubblico **vivarqo.it** e il servizio Vivarqo accessibile da browser, compresa l'interfaccia web installabile come Progressive Web App (PWA).

Il servizio è gestito da **Simone Vaira**, titolare di ditta individuale, partita IVA **13308020018**, con sede in **Via Varaita 10, 10126 Torino (TO), Italia**.

Vivarqo considera l'accessibilità un requisito di progettazione e manutenzione del servizio. Il riferimento tecnico adottato come obiettivo è **WCAG 2.2 livello AA**; la norma **EN 301 549** è un ulteriore riferimento tecnico quando applicabile.

Questa pagina è la dichiarazione informativa pubblicata dal gestore. Non costituisce una certificazione indipendente né una dichiarazione di conformità integrale.

## 2. Ambito normativo

Il D.Lgs. 82/2022 attua in Italia la disciplina europea sui requisiti di accessibilità per determinati prodotti e servizi. Il decreto si applica dal 28 giugno 2025 ai servizi rientranti nel suo ambito, tra cui, alle condizioni previste dalla norma, i servizi di commercio elettronico rivolti ai consumatori.

Le microimprese che forniscono servizi sono escluse dagli obblighi del decreto. La qualifica di microimpresa deve essere verificata sulla base del numero di addetti e dei parametri economici previsti dalla normativa europea: non è dedotta automaticamente dalla forma individuale dell'attività. Questa dichiarazione non afferma che il gestore rientri o non rientri nell'esenzione.

Le informazioni qui pubblicate descrivono le caratteristiche accessibili e le verifiche di Vivarqo. Non sostituiscono gli adempimenti o le dichiarazioni formali eventualmente richiesti dalla normativa applicabile al soggetto e al servizio.

## 3. Caratteristiche di accessibilità implementate

L'interfaccia include un collegamento per saltare direttamente al contenuto principale, indicatori di focus visibili, etichette accessibili per i controlli, messaggi di stato, navigazione da tastiera, gestione del focus in alcuni dialoghi e layout adattivi per schermi di dimensioni differenti.

Il sistema di progettazione definisce dimensioni minime leggibili per il testo operativo e i controlli, target touch di almeno 44 px per i principali controlli e comportamenti specifici per tabelle e navigazione su dispositivi mobili. Sono disponibili temi chiaro e scuro.

## 4. Verifiche effettuate e stato di conformità

La suite E2E del progetto contiene verifiche automatiche Playwright e axe sulle principali aree autenticate:

- oggi, animali e alimentazione;
- attività, calendario, riproduzione e covate;
- inventario, documenti e finanze;
- impostazioni, notifiche e abbonamento;
- importazioni ed esportazioni.

Le scansioni utilizzano regole automatiche WCAG 2.0, 2.1 e 2.2 di livello A/AA e sono previste sia con tema chiaro sia con tema scuro.

Sono inoltre verificati alcuni percorsi da tastiera: accesso allo skip link e al contenuto principale, navigazione tra schede tramite frecce e tasti Home, apertura e chiusura del menu mobile, gestione del focus nei dialoghi e ripristino del focus dopo la chiusura. Sono presenti test dedicati alla leggibilità del testo, alla dimensione dei controlli, ai target touch e al contrasto di alcune azioni nei due temi.

Queste verifiche automatiche coprono percorsi e componenti selezionati, non tutte le combinazioni di pagina, contenuto, dispositivo e tecnologia assistiva. Alla data di aggiornamento di questa dichiarazione non è documentato un audit manuale completo di tutte le schermate con più screen reader e tecnologie assistive. Per questo motivo il gestore non dichiara la piena conformità di ogni parte del servizio a WCAG 2.2 livello AA o a EN 301 549, né una certificazione indipendente. La valutazione è parziale e il lavoro di miglioramento prosegue.

## 5. Limitazioni note e miglioramento continuo

Non è disponibile una mappatura completa e verificata di tutte le barriere residue. I controlli automatici possono non rilevare difficoltà di comprensione, ordine di lettura, uso prolungato, interazioni complesse o compatibilità con specifiche tecnologie assistive.

In particolare, la navigazione di flussi estesi, tabelle complesse, calendari, grafici, importazioni e dialoghi richiede anche verifiche manuali. Le segnalazioni ricevute vengono utilizzate per individuare e dare priorità alle correzioni.

La dichiarazione viene aggiornata quando cambiano in modo significativo il servizio, le verifiche o le caratteristiche di accessibilità.

## 6. Segnalazioni e assistenza

Per segnalare una barriera o chiedere assistenza nell'accesso a una funzione, utilizza il modulo pubblico del [Centro assistenza](/help) oppure invia una comunicazione alla PEC **simonevaira@postecertifica.it**.

Nel messaggio indica la pagina interessata, l'operazione che stavi tentando, il dispositivo, il browser e, se possibile, la tecnologia assistiva utilizzata. Non inviare password, token o altri dati di accesso.

Il modulo pubblico non richiede la creazione di un account, ma può non essere temporaneamente disponibile. In alternativa è possibile utilizzare la PEC indicata in questa dichiarazione.

## 7. Riferimenti

I riferimenti principali utilizzati per la progettazione e la valutazione sono:

- [Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/), livello AA;
- norma EN 301 549, quando applicabile;
- D.Lgs. 82/2022;
- Linee guida AgID sull'accessibilità dei servizi.

Il riferimento a uno standard o a una norma non rappresenta, da solo, una dichiarazione di conformità.
