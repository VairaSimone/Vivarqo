import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Button, Icon } from "../components/ui";
import type { Locale } from "../lib/domain";
import { AnimalListPage } from "./animals/AnimalListPage";
import { AnimalDetailPage } from "./animals/AnimalDetailPage";

type AnimalQrResolution = { animal: { id: string } };

// React StrictMode replays effects during development. Reuse an in-flight lookup
// so a single QR scan never creates duplicate backend requests.
const pendingAnimalQrResolutions = new Map<string, Promise<AnimalQrResolution>>();

function resolveAnimalQr(token: string): Promise<AnimalQrResolution> {
  const pending = pendingAnimalQrResolutions.get(token);
  if (pending) return pending;

  const request = api.get<AnimalQrResolution>("/animals/qr/" + encodeURIComponent(token)).finally(() => {
    if (pendingAnimalQrResolutions.get(token) === request) pendingAnimalQrResolutions.delete(token);
  });
  pendingAnimalQrResolutions.set(token, request);
  return request;
}

const isValidQrToken = (token: string | undefined): token is string =>
  Boolean(token && /^[A-Za-z0-9_-]{32}$/.test(token));

function QrResolutionState({ locale, loading, onBack }: {
  locale: Locale;
  loading: boolean;
  onBack: () => void;
}) {
  const isItalian = locale === "it";
  return <section className="qr-resolution-screen" aria-labelledby="qr-resolution-title">
    <div className="qr-resolution-card">
      <div className="qr-resolution-brand" aria-label="Vivarqo">
        <span className="qr-resolution-brand-mark"><Icon name="leaf" size={18} /></span>
        <strong>Vivarqo</strong>
      </div>
      {loading ? <div className="qr-resolution-loading" role="status" aria-live="polite">
        <span className="qr-resolution-spinner" aria-hidden="true" />
        <div className="qr-resolution-copy">
          <h1 id="qr-resolution-title">{isItalian ? "Sto aprendo la scheda…" : "Opening the animal record…"}</h1>
          <p>{isItalian ? "Verifico il codice QR e i permessi del tuo account." : "Checking the QR code and your account permissions."}</p>
        </div>
      </div> : <>
        <span className="qr-resolution-error-icon" aria-hidden="true"><Icon name="alert" size={25} /></span>
        <div className="qr-resolution-copy" role="alert">
          <h1 id="qr-resolution-title">{isItalian ? "Scheda non disponibile" : "Record unavailable"}</h1>
          <p>{isItalian
            ? "Non è stato possibile aprire questa scheda. Il codice QR potrebbe non essere valido o non essere più disponibile. Controlla la connessione e torna all’elenco degli animali."
            : "This record could not be opened. The QR code may be invalid or no longer available. Check your connection and return to the animal list."}</p>
        </div>
        <Button size="lg" onClick={onBack}>{isItalian ? "Torna agli animali" : "Back to animals"}</Button>
      </>}
    </div>
  </section>;
}

export function AnimalsPage({ locale, navigate, path }: { locale: Locale; navigate: (path: string) => void; path: string }) {
  const pathname = path.split(/[?#]/, 1)[0] || "/";
  const isQrRoute = pathname === "/animals/qr" || pathname.startsWith("/animals/qr/");
  const qrToken = pathname.match(/^\/animals\/qr\/([^/]+)\/?$/)?.[1];
  const [qrErrorToken, setQrErrorToken] = useState<string | null>(null);

  useEffect(() => {
    if (!isQrRoute || !isValidQrToken(qrToken)) return;
    let active = true;
    setQrErrorToken(null);
    resolveAnimalQr(qrToken).then((result) => {
      if (!active) return;
      const animalId = result.animal?.id;
      if (typeof animalId !== "string" || !animalId.trim()) throw new Error("Invalid QR resolution response");
      navigate("/animals/" + encodeURIComponent(animalId));
    }).catch(() => {
      // Keep all failure causes indistinguishable: expired, unknown, forbidden or offline.
      if (active) setQrErrorToken(qrToken);
    });
    return () => { active = false; };
  }, [isQrRoute, qrToken, navigate]);

  if (isQrRoute) {
    const loading = isValidQrToken(qrToken) && qrErrorToken !== qrToken;
    return <QrResolutionState locale={locale} loading={loading} onBack={() => navigate("/animals")} />;
  }

  const animalId = pathname.match(/^\/animals\/([^/?]+)/)?.[1];
  return animalId
    ? <AnimalDetailPage id={animalId} locale={locale} navigate={navigate} />
    : <AnimalListPage locale={locale} navigate={navigate} path={path} />;
}
