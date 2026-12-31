# Vivarqo — documentazione legale e privacy

**Revisione:** 31 dicembre 2026.

Questa cartella raccoglie le pagine legali ufficiali del servizio e i documenti interni di governance privacy. Alla revisione del 31 dicembre 2026, l'informativa privacy pubblicata è alla versione 1.1, i Termini alla versione 1.1 e la Cookie Notice alla versione 1.2; le pagine sono versionate e pubblicate nel prodotto. I testi informativi non costituiscono, da soli, parere legale, certificazione o attestazione generale di conformità.

## Pagine pubbliche

- `PRIVACY-NOTICE-IT.md` e `PRIVACY-NOTICE-EN.md`: informativa sul trattamento dei dati.
- `COOKIE-NOTICE-IT.md` e `COOKIE-NOTICE-EN.md`: cookie e tecnologie analoghe.
- `TERMS-AND-CONDITIONS-IT.md` e `TERMS-AND-CONDITIONS-EN.md`: condizioni di utilizzo, piani Premium ricorrenti, acquisti QR una tantum, pagamenti, recesso, rimborsi e cancellazione.
- `ACCESSIBILITY-STATEMENT-IT.md` e `ACCESSIBILITY-STATEMENT-EN.md`: dichiarazione pubblica versione 1.0, caratteristiche implementate, verifiche automatizzate, limiti noti e canali di segnalazione.

Le pagine effettivamente mostrate dal frontend sono implementate in `packages/frontend/src/features/LegalPage.tsx`. I Markdown sono la copia documentale di riferimento per revisione e versionamento: qualsiasi modifica va riportata in entrambe le sedi.

## Documenti interni e contrattuali

- `DPA-TEMPLATE-IT.md` e `DPA-TEMPLATE-EN.md`: modello di accordo ex art. 28 GDPR per i clienti titolari, da completare e sottoscrivere.
- `SUBPROCESSORS.md`: registro dei fornitori e dei sub-responsabili, con elementi non ancora identificati.
- `RECORD-OF-PROCESSING.md`: mappatura interna delle attività di trattamento e dei ruoli.
- `DATA-RETENTION-AND-ERASURE.md`: retention implementata, lacune e proposte ancora da approvare/implementare.
- `INCIDENT-RESPONSE.md`: procedura proposta per incidenti e data breach.
- `RELEASE-CHECKLIST.md`: condizioni bloccanti prima della pubblicazione definitiva.

## Blocco specifico per contratti online con consumatori

Il Codice del consumo, come modificato dal D.Lgs. 209/2025, prevede la funzione online di recesso dell'art. 54-bis per i contratti a distanza conclusi mediante interfaccia online; la disposizione è applicabile dal 19 giugno 2026. La funzione deve permettere invio e conferma della dichiarazione e la trasmissione senza indebito ritardo di una ricevuta durevole con testo, data e ora.

Alla revisione del 31 dicembre 2026 il repository non implementa ancora la funzione di recesso online né la raccolta separata e documentata della richiesta espressa di avvio anticipato. Il portale Stripe per la disdetta del rinnovo non sostituisce la funzione di recesso. Il nuovo acquisto dei modelli QR è un flusso di pagamento una tantum per un'etichetta digitale sbloccata nell'account: non viene raccolto un consenso espresso separato all'avvio durante il periodo di recesso né il riconoscimento della perdita del diritto. Non si deve quindi invocare automaticamente l'eccezione prevista per la fornitura di contenuto digitale senza supporto materiale. Prima di concludere contratti online con consumatori, la funzione di recesso online ex art. 54-bis deve essere disponibile e operativa; per l'eventuale eccezione sul contenuto digitale devono essere implementati e documentati tutti i presupposti applicabili, inclusa la conferma su supporto durevole. Il flusso è descritto nella checklist di rilascio.

## Regole di compilazione

1. Non inserire mai dati societari, fiscali, indirizzi, PEC, nomi di provider o località inventati.
2. Distinguere sempre ciò che è verificato nel codice da ciò che è configurato sul server e da ciò che è soltanto proposto.
3. Non indicare come attivo un fornitore finché account, contratto e configurazione effettiva non sono stati verificati.
4. Approvare e versionare privacy notice, cookie notice e Termini nello stesso rilascio, mantenendo le versioni storiche.
5. Le nuove registrazioni inviano e registrano la versione Termini `2026-12-31`. Gli account esistenti conservano la versione accettata in precedenza: il prodotto non impone ancora una nuova accettazione e l'endpoint di acquisto QR non controlla che l'utente abbia accettato i Termini 1.1. Prima di abilitare le vendite agli account già registrati occorre implementare un gate di nuova accettazione, registrare versione e timestamp e conservare una prova durevole dell'accettazione.
6. Mantenere la documentazione pubblica allineata ai flussi effettivi del servizio e coordinare gli aggiornamenti con il processo di nuova accettazione dei Termini.
7. La revisione dei Termini per gli acquisti QR costituisce una modifica commerciale sostanziale: la nuova versione accettata in registrazione e l'eventuale nuova accettazione degli utenti esistenti devono essere coordinate con l'implementazione del relativo flusso, prima di abilitare le vendite agli account interessati.
