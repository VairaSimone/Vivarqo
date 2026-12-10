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

## 4. Ambito normativo e applicabilità

Il D.Lgs. 82/2022 attua in Italia la disciplina europea sui requisiti di accessibilità per determinati prodotti e servizi. Gli obblighi si applicano dal 28 giugno 2025 ai servizi rientranti nel campo di applicazione, inclusi i servizi di commercio elettronico rivolti ai consumatori. L'offerta di un abbonamento e la conclusione del contratto tramite un sito o un'app possono rendere necessaria una valutazione specifica dell'applicabilità a Vivarqo.

Le microimprese che forniscono servizi sono esentate dagli obblighi del decreto. L'esenzione non può essere presunta dal solo fatto che il gestore sia una persona fisica o una nuova attività: occorre verificare la definizione europea di microimpresa, il numero di addetti, i dati economici e la natura del servizio offerto. Le Linee guida AgID sull'accessibilità dei servizi, versione 1.0 del 4 marzo 2026, costituiscono il riferimento operativo nazionale da considerare nella valutazione.

La valutazione di applicabilità per il gestore effettivo di Vivarqo non è deducibile dal repository e resta da completare. Indipendentemente dall'obbligo formale, Vivarqo mantiene l'obiettivo di migliorare l'accessibilità del prodotto.

## 5. Segnalazioni

Per segnalare una barriera o chiedere assistenza nell'accesso a una funzione è possibile utilizzare il modulo pubblico del Centro Assistenza. Indica la pagina interessata, l'operazione che stavi tentando, il dispositivo, il browser e, se possibile, la tecnologia assistiva utilizzata. Non inviare password, token o dati riservati nel modulo.

Prima dell'approvazione definitiva il gestore deve designare un referente, definire un canale alternativo accessibile e pubblicare recapiti verificati.

## 6. Revisione

La dichiarazione deve essere aggiornata dopo una verifica effettiva del prodotto distribuito, dopo modifiche significative all'interfaccia e dopo la valutazione degli obblighi applicabili al gestore.
