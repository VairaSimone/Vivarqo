import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Locale } from "../lib/domain";

export function PrivacyContact({ locale, className }: { locale: Locale; className?: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    api.get<{ email: string | null }>("/privacy-requests/contact")
      .then((result) => {
        if (active) setEmail(result.email);
      })
      .catch(() => {
        if (active) setEmail(null);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => { active = false; };
  }, []);

  const label = email
    ? <a href={"mailto:" + email}>{email}</a>
    : <span>{loaded
      ? (locale === "it" ? "Recapito non disponibile" : "Contact address unavailable")
      : (locale === "it" ? "Caricamento recapito…" : "Loading contact address…")}</span>;

  return <span className={className}>{label}</span>;
}
