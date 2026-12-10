# Dichiarazione di accessibilità — Vivarqo

**Versione:** 0.2-review  
**Aggiornamento:** 10 dicembre 2026  
**Stato:** bozza per revisione; non costituisce certificazione o dichiarazione di conformità.

## 1. Impegno e obiettivo

Vivarqo mira a essere utilizzabile da persone con esigenze di accessibilità diverse. L'obiettivo interno di progettazione è WCAG 2.2 livello AA, con attenzione a tastiera, focus, contrasto, etichette, messaggi di stato, target touch, ridimensionamento del testo, layout responsive e compatibilità con tecnologie assistive.

Questo obiettivo non significa che tutte le pagine e tutti i flussi siano già conformi. Non viene dichiarata una certificazione indipendente, una conformità complessiva a WCAG 2.2 AA o la conformità automatica a EN 301 549/EAA.

## 2. Funzionalità e verifiche presenti nel repository

Il frontend include controlli automatici Playwright e axe, controlli di contrasto in temi chiaro e scuro, controlli di tastiera e verifiche responsive. Sono presenti inoltre etichette per i controlli, messaggi di stato, supporto ai layout mobile e gestione del focus per alcuni dialoghi.

I test automatici sono una parte del processo e non sostituiscono una valutazione manuale completa con screen reader, tastiera e tecnologie assistive.

## 3. Limitazioni e verifiche da completare

Prima di una dichiarazione definitiva occorre verificare manualmente:
- registrazione, login, reset password e gestione sessioni;
- dashboard, calendario, tabelle, filtri e paginazione;
- moduli complessi, dialoghi, errori e stati di caricamento;
- upload di documenti e fotografie;
- impostazioni, abbonamenti, import/export e richieste privacy;
- navigazione mobile e pagine pubbliche;
- uso con tastiera, screen reader, ingrandimento, zoom e contrasto.

Le barriere residue devono essere registrate con pagina, criterio, impatto, priorità e piano di correzione. Non devono essere dichiarati risultati non misurati.

## 4. Ambito normativo

Il D.Lgs. 82/2022 attua la disciplina europea sui requisiti di accessibilità per determinati prodotti e servizi, inclusi alcuni servizi di commercio elettronico. L'applicabilità al gestore di Vivarqo, inclusa l'eventuale esenzione per microimprese che forniscono servizi, deve essere valutata sulla base di forma giuridica, numero di addetti, dati economici e natura dell'offerta. La valutazione non è deducibile dal repository.

Indipendentemente dall'obbligo formale, Vivarqo mantiene l'obiettivo di migliorare l'accessibilità del prodotto.

## 5. Segnalazioni

Per segnalare una barriera o chiedere assistenza nell'accesso a una funzione è possibile utilizzare il modulo pubblico del Centro Assistenza. Indica la pagina interessata, l'operazione che stavi tentando, il dispositivo, il browser e, se possibile, la tecnologia assistiva utilizzata. Non inviare password, token o dati riservati nel modulo.

Prima dell'approvazione definitiva il gestore deve designare un referente, definire un canale alternativo accessibile e pubblicare recapiti verificati.

## 6. Revisione

La dichiarazione deve essere aggiornata dopo una verifica effettiva del prodotto distribuito, dopo modifiche significative all'interfaccia e dopo la valutazione degli obblighi applicabili al gestore.
