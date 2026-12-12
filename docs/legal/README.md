# Vivarqo — documentazione legale e privacy

**Revisione:** 10 dicembre 2026.

Questa cartella raccoglie le informative pubbliche e i documenti interni di governance privacy. La Cookie Notice italiana e inglese è stata aggiornata alla versione 1.1 per descrivere Umami self-hosted e il consenso facoltativo alle statistiche. L'informativa privacy, i Termini e la dichiarazione di accessibilità restano documenti in revisione; la retention Umami e l'identificazione dell'hosting devono essere completate. I testi non costituiscono parere legale, certificazione o attestazione generale di conformità.

## Pagine pubbliche

- `PRIVACY-NOTICE-IT.md` e `PRIVACY-NOTICE-EN.md`: informativa sul trattamento dei dati.
- `COOKIE-NOTICE-IT.md` e `COOKIE-NOTICE-EN.md`: cookie e tecnologie analoghe.
- `TERMS-AND-CONDITIONS-IT.md` e `TERMS-AND-CONDITIONS-EN.md`: condizioni di utilizzo, piani, pagamenti, recesso e cancellazione.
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

Alla revisione del 10 dicembre 2026 il repository non implementa ancora tale funzione né la raccolta separata e documentata della richiesta espressa di avvio del servizio durante il periodo di recesso. Il portale Stripe per la disdetta del rinnovo non sostituisce la funzione di recesso. Questi elementi sono bloccanti per la pubblicazione definitiva dei Termini e per la vendita online ai consumatori; sono elencati nella checklist di rilascio.

## Regole di compilazione

1. Non inserire mai dati societari, fiscali, indirizzi, PEC, nomi di provider o località inventati.
2. Distinguere sempre ciò che è verificato nel codice da ciò che è configurato sul server e da ciò che è soltanto proposto.
3. Non indicare come attivo un fornitore finché account, contratto e configurazione effettiva non sono stati verificati.
4. Approvare e versionare privacy notice, cookie notice e Termini nello stesso rilascio, mantenendo le versioni storiche.
5. Il codice attuale registra i Termini accettati alla registrazione, ma non forza automaticamente una nuova accettazione degli utenti esistenti quando la versione cambia. Non cambiare la versione accettata senza implementare e coordinare il relativo flusso.
6. La pubblicazione definitiva richiede il completamento delle voci bloccanti del `RELEASE-CHECKLIST.md` e la revisione del professionista legale/privacy incaricato.
