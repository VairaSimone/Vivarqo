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

Alla revisione del 31 dicembre 2026 il branch `feature/qr-print-templates` implementa la funzione online di recesso nell'area Abbonamento per gli acquisti QR e i contratti Premium registrati: il consumatore seleziona il contratto, dichiara di agire come consumatore, conferma nome ed email verificata e trasmette una dichiarazione inequivocabile. Il server conserva testo e timestamp e accoda una ricevuta email su supporto durevole. La funzione è distinta dalla disdetta dei rinnovi e non limita gli altri mezzi validi per recedere. L'operatività reale della ricevuta dipende dal provider email effettivamente configurato e deve essere verificata in staging/produzione; la gestione di rimborso, cessazione del servizio e aggiornamento dello stato della pratica resta manuale e richiede un responsabile.

Nel checkout QR è presente una richiesta separata, esplicita e facoltativa di avvio immediato della fornitura e riconoscimento della perdita del diritto di recesso. Il testo esatto, la versione e la data/ora sono conservati quando l'utente presta la dichiarazione; il pagamento può essere completato anche senza tale scelta. Un acquisto pagato non viene sbloccato finché il provider email non accetta l'invio della conferma contrattuale su supporto durevole che riporta il modello, il prezzo, il riferimento del pagamento e l'eventuale dichiarazione. Il solo pagamento o sblocco non viene trattato come perdita automatica del diritto. L'applicabilità dell'eccezione dell'art. 59, comma 1, lettera o), e la sequenza legale completa devono comunque essere confermate da un professionista: l'accettazione tecnica del provider non prova che il messaggio sia arrivato nella casella del destinatario.

Il flusso implementato non costituisce una certificazione di conformità all'art. 54-bis. Prima del rilascio vanno verificati la visibilità e l'accessibilità della funzione per tutta la durata del periodo applicabile, le informazioni precontrattuali, la conferma del contratto su supporto durevole prima dell'inizio della fornitura e la gestione delle richieste. Consultare la checklist di rilascio per i blocchi operativi ancora aperti.

## Regole di compilazione

1. Non inserire mai dati societari, fiscali, indirizzi, PEC, nomi di provider o località inventati.
2. Distinguere sempre ciò che è verificato nel codice da ciò che è configurato sul server e da ciò che è soltanto proposto.
3. Non indicare come attivo un fornitore finché account, contratto e configurazione effettiva non sono stati verificati.
4. Approvare e versionare privacy notice, cookie notice e Termini nello stesso rilascio, mantenendo le versioni storiche.
5. Le nuove registrazioni e gli account esistenti accettano la versione interna dei Termini `2026-12-31` (documento pubblicato versione 1.1). Il backend applica il gate alle API protette e registra versione, fonte e timestamp in `terms_acceptances`; le funzioni necessarie per recesso, privacy, export e cancellazione restano accessibili. Prima del rilascio verificare in staging gli account preesistenti, i casi di logout, export, recesso e cancellazione.
6. Mantenere la documentazione pubblica allineata ai flussi effettivi del servizio e coordinare gli aggiornamenti con il processo di nuova accettazione dei Termini.
7. La revisione sostanziale dei Termini QR e il gate di nuova accettazione sono implementati nel branch. Prima di abilitare le vendite, verificare la versione pubblicata e quella accettata in staging, conservare le versioni storiche e far approvare i testi dal professionista incaricato.
