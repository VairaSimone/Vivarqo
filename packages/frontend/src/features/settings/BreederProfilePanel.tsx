import { useEffect, useState, type FormEvent } from "react";
import type { BreederProfileDto } from "@vivarqo/contracts/settings";
import { Alert, Button, Field, Icon, Input, Panel, PanelHeader } from "../../components/ui";
import { api, ApiError } from "../../lib/api";
import type { Locale } from "../../lib/domain";

type EditableBreederProfile = Omit<BreederProfileDto, "email">;

const emptyProfile: EditableBreederProfile = {
  fullName: "",
  taxCode: "",
  address: "",
  postalCode: "",
  city: "",
  province: "",
  phone: "",
  breederName: "",
  facilityAddress: "",
};

function editableProfile(profile: BreederProfileDto): EditableBreederProfile {
  return {
    fullName: profile.fullName,
    taxCode: profile.taxCode,
    address: profile.address,
    postalCode: profile.postalCode,
    city: profile.city,
    province: profile.province,
    phone: profile.phone,
    breederName: profile.breederName,
    facilityAddress: profile.facilityAddress,
  };
}

export function BreederProfilePanel({ locale }: { locale: Locale }) {
  const it = locale === "it";
  const [profile, setProfile] = useState<EditableBreederProfile>(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    api.get<{ profile: BreederProfileDto }>("/account/breeder-profile")
      .then((result) => {
        if (!active) return;
        setProfile({ ...emptyProfile, ...editableProfile(result.profile) });
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile caricare i dati allevatore." : "Unable to load breeder details."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [it]);

  function update<K extends keyof EditableBreederProfile>(key: K, value: EditableBreederProfile[K]) {
    setProfile((current) => ({ ...current, [key]: value }));
    setSaved(false);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const result = await api.patch<{ profile: BreederProfileDto }>("/account/breeder-profile", profile);
      setProfile({ ...emptyProfile, ...editableProfile(result.profile) });
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : (it ? "Impossibile salvare i dati allevatore." : "Unable to save breeder details."));
    } finally {
      setSaving(false);
    }
  }

  return <Panel className="account-settings-panel">
    <PanelHeader
      title={it ? "Dati allevatore" : "Breeder details"}
      description={it
        ? "Questi dati vengono inseriti automaticamente nelle dichiarazioni di cessione CITES."
        : "These details are automatically inserted into CITES transfer declarations."}
    />
    <p className="account-settings-hint">
      {it
        ? "Nome, codice fiscale, indirizzo e recapiti del cedente vengono salvati qui. L'email viene ripresa dal tuo account. Controlla che i dati siano aggiornati prima di generare una dichiarazione."
        : "The transferor's name, tax code, address and contact details are stored here. Your account email is reused automatically. Keep these details up to date before generating a declaration."}
    </p>
    {error && <Alert tone="danger">{error}</Alert>}
    {loading
      ? <div className="loading-state"><span className="spinner" /><span className="loading-state-label">{it ? "Caricamento dati allevatore" : "Loading breeder details"}</span></div>
      : <form className="form-stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label={it ? "Nome e cognome del cedente" : "Transferor full name"} required>
            <Input required maxLength={120} autoComplete="name" value={profile.fullName} onChange={(event) => update("fullName", event.target.value)} />
          </Field>
          <Field label={it ? "Codice fiscale" : "Tax code"} required>
            <Input required maxLength={16} autoComplete="off" value={profile.taxCode} onChange={(event) => update("taxCode", event.target.value.toLocaleUpperCase())} />
          </Field>
          <Field label={it ? "Indirizzo di residenza" : "Residential address"} required>
            <Input required maxLength={240} autoComplete="street-address" value={profile.address} onChange={(event) => update("address", event.target.value)} />
          </Field>
          <Field label={it ? "CAP" : "Postal code"} required>
            <Input required maxLength={16} autoComplete="postal-code" value={profile.postalCode} onChange={(event) => update("postalCode", event.target.value)} />
          </Field>
          <Field label={it ? "Comune" : "City"} required>
            <Input required maxLength={120} autoComplete="address-level2" value={profile.city} onChange={(event) => update("city", event.target.value)} />
          </Field>
          <Field label={it ? "Provincia" : "Province / state"} required>
            <Input required maxLength={80} autoComplete="address-level1" value={profile.province} onChange={(event) => update("province", event.target.value)} />
          </Field>
          <Field label={it ? "Telefono" : "Phone"} required>
            <Input required maxLength={40} autoComplete="tel" value={profile.phone} onChange={(event) => update("phone", event.target.value)} />
          </Field>
          <Field label={it ? "Nome allevamento / attività (facoltativo)" : "Breeding facility / business name (optional)"}>
            <Input maxLength={160} value={profile.breederName} onChange={(event) => update("breederName", event.target.value)} />
          </Field>
          <Field label={it ? "Indirizzo sede allevamento (facoltativo)" : "Breeding facility address (optional)"}>
            <Input maxLength={240} value={profile.facilityAddress} onChange={(event) => update("facilityAddress", event.target.value)} />
          </Field>
        </div>
        <div className="account-settings-form-footer">
          <Button type="submit" disabled={saving}>
            {saving ? (it ? "Salvataggio…" : "Saving…") : (it ? "Salva dati allevatore" : "Save breeder details")}
          </Button>
          {saved && <span className="account-settings-saved" role="status"><Icon name="checkCircle" size={15} />{it ? "Salvato" : "Saved"}</span>}
        </div>
      </form>}
  </Panel>;
}
