import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { formatDate } from "../../lib/domain";
import type { DateFormat, Locale, TemperatureUnit, WeightUnit } from "../../lib/domain";
import type { AccountPreferencesDto, SettingsUserDto } from "@vivarqo/contracts/settings";
import { translate } from "../../lib/i18n";
import { normalizeThemePreference, type ThemePreference } from "../../lib/theme-preference";
import { useResource } from "../../hooks/useResource";
import { Alert, Badge, Button, Field, Icon, Input, Modal, PageHeader, Panel, PanelHeader, Select, useToast } from "../../components/ui";
import { BreederProfilePanel } from "./BreederProfilePanel";
import "./AccountSettingsPage.css";

type PreferencesForm = {
  locale: Locale;
  theme: ThemePreference;
  weightUnit: string;
  temperatureUnit: string;
  dateFormat: string;
  timezone: string;
  defaultLandingPage: string;
  compactTables: boolean;
};

type SecurityConfirmation = "password" | "sessions" | null;

const timezoneSuggestions = [
  "Europe/Rome", "Europe/London", "Europe/Paris", "Europe/Berlin",
  "Europe/Madrid", "Europe/Lisbon", "UTC", "America/New_York",
  "America/Chicago", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"
];

function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function getErrorMessage(reason: unknown, fallback: string): string {
  return reason instanceof ApiError ? reason.message : fallback;
}

export function AccountSettingsPage({ locale, user, onLocaleChange, onUserUpdated, onThemeChange, onDisplayPreferencesChange, navigate }: {
  locale: Locale;
  user: SettingsUserDto;
  onLocaleChange: (locale: Locale, options?: { persist?: boolean }) => void;
  onUserUpdated: (user: SettingsUserDto) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onDisplayPreferencesChange: (preferences: { weightUnit: WeightUnit; temperatureUnit: TemperatureUnit; dateFormat: DateFormat; compactTables: boolean; timezone: string }) => void;
  navigate: (path: string) => void;
}) {
  const t = (key: string) => translate(locale, key);
  const prefs = useResource<{ preferences: AccountPreferencesDto }>("/account/preferences");
  const [profile, setProfile] = useState({
    displayName: user.displayName,
    email: user.email,
    currentPassword: ""
  });
  const [preferences, setPreferences] = useState<PreferencesForm>({
    locale,
    theme: "light",
    weightUnit: "g",
    temperatureUnit: "c",
    dateFormat: "locale",
    timezone: user.timezone || "Europe/Rome",
    defaultLandingPage: "today",
    compactTables: false
  });
  // Track edits per field so an asynchronous cache refresh cannot replace a
  // value that the user has changed but not saved yet.
  const dirtyPreferenceFieldsRef = useRef<Set<keyof PreferencesForm>>(new Set());
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "" });
  const [deleteForm, setDeleteForm] = useState({ currentPassword: "", confirmation: "" });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [profileError, setProfileError] = useState("");
  const [preferencesError, setPreferencesError] = useState("");
  const [securityError, setSecurityError] = useState("");
  const [dangerError, setDangerError] = useState("");
  const [profileSaved, setProfileSaved] = useState(false);
  const [preferencesSaved, setPreferencesSaved] = useState(false);

  const [securityConfirmation, setSecurityConfirmation] = useState<SecurityConfirmation>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [activeSection, setActiveSection] = useState("profile");
  const { toast, show: showToast } = useToast();

  useEffect(() => {
    if (!prefs.data?.preferences) return;
    const value = prefs.data.preferences;
    const dirty = dirtyPreferenceFieldsRef.current;
    setPreferences((current) => ({
      ...current,
      theme: dirty.has("theme") ? current.theme : normalizeThemePreference(value.theme),
      weightUnit: dirty.has("weightUnit") ? current.weightUnit : String(value.weightUnit ?? "g"),
      temperatureUnit: dirty.has("temperatureUnit") ? current.temperatureUnit : String(value.temperatureUnit ?? "c"),
      dateFormat: dirty.has("dateFormat") ? current.dateFormat : String(value.dateFormat ?? "locale"),
      defaultLandingPage: dirty.has("defaultLandingPage") ? current.defaultLandingPage : String(value.defaultLandingPage ?? "today"),
      compactTables: dirty.has("compactTables") ? current.compactTables : Boolean(value.compactTables),
      timezone: dirty.has("timezone") ? current.timezone : (user.timezone || "Europe/Rome")
    }));
  }, [prefs.data, user.timezone]);

  useEffect(() => {
    setPreferences((current) => ({ ...current, locale }));
  }, [locale]);

  function updateProfile<K extends keyof typeof profile>(key: K, value: (typeof profile)[K]) {
    setProfile((current) => ({ ...current, [key]: value }));
    setProfileSaved(false);
    setProfileError("");
  }

  function updatePreference<K extends keyof PreferencesForm>(key: K, value: PreferencesForm[K]) {
    dirtyPreferenceFieldsRef.current.add(key);
    setPreferences((current) => ({ ...current, [key]: value }));
    setPreferencesSaved(false);
    setPreferencesError("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileError("");

    const emailChanged = profile.email.trim().toLowerCase() !== user.email.toLowerCase();
    const body: Record<string, string> = { displayName: profile.displayName.trim() };
    if (emailChanged) {
      body.email = profile.email.trim();
      body.currentPassword = profile.currentPassword;
    }

    try {
      const result = await api.patch<{ user?: SettingsUserDto }>("/account", body);
      if (emailChanged) {
        showToast(locale === "it"
          ? "Richiesta inviata. Verifica il nuovo indirizzo email prima di accedere di nuovo."
          : "Request sent. Verify the new email address before signing in again.");
        navigate("/login");
        return;
      }

      const latest = result.user ?? (await api.get<{ user: SettingsUserDto }>("/auth/me")).user;
      onUserUpdated({ ...user, ...latest });
      setProfile((current) => ({ ...current, currentPassword: "" }));
      setProfileSaved(true);
      showToast(t("saveSuccess"));
    } catch (reason) {
      setProfileError(getErrorMessage(reason, t("operationFailed")));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingPreferences(true);
    setPreferencesError("");
    let accountPartSaved = false;

    if (!isValidTimezone(preferences.timezone.trim())) {
      setPreferencesError(t("invalidTimezone"));
      setSavingPreferences(false);
      return;
    }

    try {
      const accountChanges: Record<string, string> = {};
      if (preferences.locale !== locale) accountChanges.locale = preferences.locale;
      if (preferences.timezone.trim() !== (user.timezone || "Europe/Rome")) {
        accountChanges.timezone = preferences.timezone.trim();
      }

      if (Object.keys(accountChanges).length > 0) {
        const result = await api.patch<{ user?: SettingsUserDto }>("/account", accountChanges);
        const latest = result.user ?? (await api.get<{ user: SettingsUserDto }>("/auth/me")).user;
        onUserUpdated({ ...user, ...latest });
        accountPartSaved = true;

        if (preferences.locale !== locale) onLocaleChange(preferences.locale, { persist: false });
      }

      await api.patch("/account/preferences", {
        theme: preferences.theme,
        weightUnit: preferences.weightUnit,
        temperatureUnit: preferences.temperatureUnit,
        dateFormat: preferences.dateFormat,
        defaultLandingPage: preferences.defaultLandingPage,
        compactTables: preferences.compactTables
      });

      // Preferences are persisted; later revalidations can safely hydrate
      // these values from the authoritative server response again.
      dirtyPreferenceFieldsRef.current.clear();
      onThemeChange(preferences.theme);
      onDisplayPreferencesChange({
        weightUnit: (["g", "kg", "oz", "lb"].includes(preferences.weightUnit) ? preferences.weightUnit : "g") as WeightUnit,
        temperatureUnit: (["c", "f"].includes(preferences.temperatureUnit) ? preferences.temperatureUnit : "c") as TemperatureUnit,
        dateFormat: (["locale", "dd/MM/yyyy", "yyyy-MM-dd"].includes(preferences.dateFormat) ? preferences.dateFormat : "locale") as DateFormat,
        compactTables: Boolean(preferences.compactTables),
        timezone: preferences.timezone.trim()
      });

      setPreferencesSaved(true);
      showToast(t("saveSuccess"));
    } catch (reason) {
      setPreferencesError(accountPartSaved
        ? t("preferencesPartiallySaved")
        : getErrorMessage(reason, t("operationFailed")));
    } finally {
      setSavingPreferences(false);
    }
  }

  function requestPasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSecurityError("");
    setSecurityConfirmation("password");
  }

  async function confirmPasswordChange() {
    setSavingPassword(true);
    setSecurityError("");
    try {
      await api.patch("/account", passwordForm);
      setSecurityConfirmation(null);
      navigate("/login");
    } catch (reason) {
      setSecurityConfirmation(null);
      setSecurityError(getErrorMessage(reason, t("operationFailed")));
    } finally {
      setSavingPassword(false);
    }
  }

  async function confirmSessionRevocation() {
    setRevokingSessions(true);
    setSecurityError("");
    try {
      await api.post("/auth/sessions/revoke-all");
      setSecurityConfirmation(null);
      navigate("/login");
    } catch (reason) {
      setSecurityConfirmation(null);
      setSecurityError(getErrorMessage(reason, t("operationFailed")));
    } finally {
      setRevokingSessions(false);
    }
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeletingAccount(true);
    setDangerError("");
    try {
      await api.delete("/account", deleteForm);
      navigate("/login");
    } catch (reason) {
      setDangerError(getErrorMessage(reason, t("operationFailed")));
    } finally {
      setDeletingAccount(false);
    }
  }

  function openDeleteConfirmation() {
    setDeleteForm({ currentPassword: "", confirmation: "" });
    setDangerError("");
    setShowDelete(true);
  }

  function closeDeleteConfirmation() {
    if (deletingAccount) return;
    setShowDelete(false);
    setDeleteForm({ currentPassword: "", confirmation: "" });
    setDangerError("");
  }

  function jumpToSection(id: string) {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const sectionOptions = [
    { value: "profile", label: t("profileSection") },
    { value: "breeder-profile", label: locale === "it" ? "Dati allevatore" : "Breeder details" },
    { value: "display-preferences", label: t("displayPreferencesSection") },
    { value: "security", label: t("securitySection") },
    { value: "danger-zone", label: t("dangerSection") }
  ];

  const quickLinks = [
    { href: "/billing", label: t("subscription") },
    { href: "/settings/collaborators", label: locale === "it" ? "Collaboratori" : "Collaborators" },
    { href: "/settings/notifications", label: t("notificationPreferences") }
  ];

  // The API only creates authenticated sessions after email verification.
  // A missing field during a rolling frontend/backend deployment must not
  // produce a misleading "status unavailable" badge for an authenticated user.
  const emailVerification = user.emailVerifiedAt !== null
    ? <Badge tone="success">{t("emailStatusVerified")}</Badge>
    : <Badge tone="warning">{t("emailNotVerified")}</Badge>;

  return <div className="page-stack account-settings-page">
    <PageHeader
      eyebrow={t("navPreferences")}
      title={t("settingsTitle")}
      description={t("settingsSubtitle")}
    />

    <div className="account-settings-layout">
      <aside className="account-settings-index" aria-label={t("settingsSectionIndex")}>
        <div className="account-settings-index-heading">
          <span>{t("settingsSectionIndex")}</span>
        </div>
        <nav className="account-settings-index-links" aria-label={t("settingsSectionIndex")}>
          {sectionOptions.map((section, index) => (
            <a
              href={"#" + section.value}
              key={section.value}
              className={activeSection === section.value ? "is-active" : ""}
              onClick={() => setActiveSection(section.value)}
            >
              <span>{String(index + 1).padStart(2, "0")}</span>
              {section.label}
            </a>
          ))}
        </nav>

        <div className="account-settings-shortcuts">
          <span>{t("quickLinks")}</span>
          {quickLinks.map((link) => (
            <a href={link.href} key={link.href}>{link.label}</a>
          ))}
        </div>
      </aside>

      <div className="account-settings-content">
        <div className="account-settings-mobile-index">
          <Field label={t("settingsSectionIndex")}>
            <Select value={activeSection} onChange={(event) => jumpToSection(event.target.value)}>
              {sectionOptions.map((section) => <option value={section.value} key={section.value}>{section.label}</option>)}
            </Select>
          </Field>
          <nav className="account-settings-shortcuts account-settings-mobile-shortcuts" aria-label={t("quickLinks")}>
            <span>{t("quickLinks")}</span>
            {quickLinks.map((link) => (
              <a href={link.href} key={link.href}>{link.label}</a>
            ))}
          </nav>
        </div>

        <section id="profile" className="account-settings-section">
          <Panel className="account-settings-panel">
            <PanelHeader
              title={t("profileSection")}
              description={t("profileSectionDescription")}
            />
            {profileError && <Alert tone="danger">{profileError}</Alert>}
            <form className="form-stack" onSubmit={saveProfile}>
              <div className="account-settings-form-grid">
                <Field label={t("displayName")} required>
                  <Input
                    required
                    maxLength={120}
                    autoComplete="name"
                    value={profile.displayName}
                    onChange={(event) => updateProfile("displayName", event.target.value)}
                  />
                </Field>
                <div className="account-email-field">
                  <Field label={t("email")} required hint={t("emailChangeHint")}>
                    <Input
                      required
                      type="email"
                      autoComplete="email"
                      value={profile.email}
                      onChange={(event) => updateProfile("email", event.target.value)}
                    />
                  </Field>
                  <div className="account-email-status" aria-live="polite">
                    <span>{t("emailVerificationStatus")}</span>
                    {emailVerification}
                    {user.emailVerifiedAt && <small>{formatDate(user.emailVerifiedAt, locale)}</small>}
                  </div>
                </div>
              </div>

              {profile.email.trim().toLowerCase() !== user.email.toLowerCase() && (
                <div className="account-email-change">
                  <Field label={t("currentPassword")} required>
                    <Input
                      required
                      type="password"
                      autoComplete="current-password"
                      maxLength={128}
                      value={profile.currentPassword}
                      onChange={(event) => updateProfile("currentPassword", event.target.value)}
                    />
                  </Field>
                  <Alert tone="info">{t("emailChangeConfirmationHint")}</Alert>
                </div>
              )}

              <div className="account-settings-form-footer">
                <Button type="submit" disabled={savingProfile}>
                  {savingProfile ? t("loading") : t("save")}
                </Button>
                {profileSaved && <span className="account-settings-saved" role="status"><Icon name="checkCircle" size={15} />{t("saved")}</span>}
              </div>
            </form>
          </Panel>
        </section>

        <section id="breeder-profile" className="account-settings-section">
          <BreederProfilePanel locale={locale} />
        </section>

        <section id="display-preferences" className="account-settings-section">
          <Panel className="account-settings-panel">
            <PanelHeader
              title={t("displayPreferencesSection")}
              description={t("displayPreferencesDescription")}
            />
            {preferencesError && <Alert tone="danger">{preferencesError}</Alert>}
            <form className="form-stack" onSubmit={savePreferences}>
              <div className="account-preference-group">
                <h3>{t("displayGroup")}</h3>
                <div className="account-settings-form-grid">
                  <Field label={t("language")}>
                    <Select value={preferences.locale} onChange={(event) => updatePreference("locale", event.target.value as Locale)}>
                      <option value="it">{t("italian")}</option>
                      <option value="en">{t("english")}</option>
                    </Select>
                  </Field>
                  <Field label={t("theme")}>
                    <Select value={preferences.theme} onChange={(event) => updatePreference("theme", event.target.value as ThemePreference)}>
                      <option value="light">{t("light")}</option>
                      <option value="dark">{t("dark")}</option>
                    </Select>
                  </Field>
                  <Field label={t("defaultLandingPage")}>
                    <Select value={preferences.defaultLandingPage} onChange={(event) => updatePreference("defaultLandingPage", event.target.value)}>
                      <option value="today">{t("navToday")}</option>
                      <option value="animals">{t("navAnimals")}</option>
                      <option value="calendar">{t("navCalendar")}</option>
                    </Select>
                  </Field>
                  <label className="account-compact-toggle">
                    <input
                      type="checkbox"
                      checked={preferences.compactTables}
                      onChange={(event) => updatePreference("compactTables", event.target.checked)}
                    />
                    <span>
                      <strong>{t("compactTables")}</strong>
                      <small>{locale === "it" ? "Riduce lo spazio verticale nelle tabelle." : "Reduces vertical spacing in tables."}</small>
                    </span>
                  </label>
                </div>
              </div>

              <div className="account-preference-group">
                <h3>{t("dataGroup")}</h3>
                <div className="account-settings-form-grid">
                  <Field label={t("weightUnit")}>
                    <Select value={preferences.weightUnit} onChange={(event) => updatePreference("weightUnit", event.target.value)}>
                      <option value="g">{t("units_g")}</option>
                      <option value="kg">{t("units_kg")}</option>
                      <option value="oz">{t("units_oz")}</option>
                      <option value="lb">{t("units_lb")}</option>
                    </Select>
                  </Field>
                  <Field label={t("temperatureUnit")}>
                    <Select value={preferences.temperatureUnit} onChange={(event) => updatePreference("temperatureUnit", event.target.value)}>
                      <option value="c">{t("temp_c")}</option>
                      <option value="f">{t("temp_f")}</option>
                    </Select>
                  </Field>
                  <Field label={t("dateFormat")}>
                    <Select value={preferences.dateFormat} onChange={(event) => updatePreference("dateFormat", event.target.value)}>
                      <option value="locale">Locale</option>
                      <option value="dd/MM/yyyy">dd/MM/yyyy</option>
                      <option value="yyyy-MM-dd">yyyy-MM-dd</option>
                    </Select>
                  </Field>
                  <Field label={t("timezone")} hint={t("timezoneHint")}>
                    <Input
                      list="account-timezone-options"
                      autoComplete="off"
                      spellCheck={false}
                      value={preferences.timezone}
                      onChange={(event) => updatePreference("timezone", event.target.value)}
                    />
                  </Field>
                  <datalist id="account-timezone-options">
                    {timezoneSuggestions.map((timezone) => <option value={timezone} key={timezone} />)}
                  </datalist>
                </div>
              </div>

              <div className="account-settings-form-footer">
                <Button type="submit" disabled={savingPreferences}>
                  {savingPreferences ? t("loading") : t("save")}
                </Button>
                {preferencesSaved && <span className="account-settings-saved" role="status"><Icon name="checkCircle" size={15} />{t("saved")}</span>}
              </div>
            </form>
          </Panel>
        </section>

        <section id="security" className="account-settings-section">
          <Panel className="account-settings-panel">
            <PanelHeader
              title={t("securitySection")}
              description={t("securitySectionDescription")}
            />
            {securityError && <Alert tone="danger">{securityError}</Alert>}
            <form className="form-stack" onSubmit={requestPasswordChange}>
              <div className="account-settings-form-grid">
                <Field label={t("currentPassword")} required>
                  <Input
                    required
                    type="password"
                    autoComplete="current-password"
                    maxLength={128}
                    value={passwordForm.currentPassword}
                    onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.target.value }))}
                  />
                </Field>
                  <datalist id="account-timezone-options">
                      {timezoneSuggestions.map((timezone) => <option value={timezone} key={timezone} />)}
                    </datalist>
                <Field label={t("newPassword")} required hint={t("passwordPolicy")}>
                  <Input
                    required
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    value={passwordForm.newPassword}
                    onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))}
                  />
                </Field>
              </div>
              <div className="account-settings-form-footer">
                <Button type="submit" variant="secondary">{t("changePassword")}</Button>
              </div>
            </form>

            <div className="account-settings-security-divider" />
            <div className="account-session-action">
              <div>
                <h3>{t("revokeSessions")}</h3>
                <p>{t("revokeSessionsHint")}</p>
              </div>
              <Button variant="secondary" onClick={() => setSecurityConfirmation("sessions")} disabled={revokingSessions}>
                {t("revokeSessions")}
              </Button>
            </div>
          </Panel>
        </section>

        <section id="danger-zone" className="account-settings-section">
          <Panel className="account-settings-panel account-danger-panel">
            <PanelHeader
              title={t("dangerSection")}
              description={t("dangerZoneDescription")}
            />
            <div className="account-danger-content">
              <div>
                <strong>{t("deleteAccount")}</strong>
                <p>{t("deleteAccountHint")}</p>
              </div>
              <Button variant="danger" onClick={openDeleteConfirmation}>
                <Icon name="trash" size={16} />{t("deleteAccount")}
              </Button>
            </div>
          </Panel>
        </section>
      </div>
    </div>

    {securityConfirmation && (
      <Modal
        title={securityConfirmation === "password" ? t("passwordChangeConfirm") : t("revokeSessionsConfirm")}
        onClose={() => setSecurityConfirmation(null)}
      >
        <div className="account-confirmation-copy">
          <p>{securityConfirmation === "password" ? t("passwordChangeConfirmHint") : t("revokeSessionsConfirmHint")}</p>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" onClick={() => setSecurityConfirmation(null)}>
            {t("cancel")}
          </Button>
          <Button
            variant={securityConfirmation === "sessions" ? "danger" : "primary"}
            disabled={savingPassword || revokingSessions}
            onClick={() => void (securityConfirmation === "password" ? confirmPasswordChange() : confirmSessionRevocation())}
          >
            {securityConfirmation === "password" ? t("changePassword") : t("revokeSessions")}
          </Button>
        </div>
      </Modal>
    )}

    {showDelete && (
      <Modal
        title={t("accountDeleteConfirm")}
        wide
        className="account-delete-modal"
        backdropClassName="account-delete-backdrop"
        onClose={closeDeleteConfirmation}
      >
        <form className="form-stack account-delete-form" onSubmit={deleteAccount}>
          <Alert tone="danger">{t("accountDeleteIntro")}</Alert>
          <div className="account-delete-summary">
            <h3>{t("accountDeleteConsequencesTitle")}</h3>
            <ul>
              <li>{t("accountDeleteDataAnimals")}</li>
              <li>{t("accountDeleteDataOperations")}</li>
              <li>{t("accountDeleteDataBreeding")}</li>
              <li>{t("accountDeleteDataFiles")}</li>
              <li>{t("accountDeleteDataBilling")}</li>
            </ul>
          </div>
          {dangerError && <Alert tone="danger">{dangerError}</Alert>}
          <Field label={t("currentPassword")} required>
            <Input
              required
              type="password"
              autoComplete="current-password"
              maxLength={128}
              value={deleteForm.currentPassword}
              onChange={(event) => {
                setDeleteForm((current) => ({ ...current, currentPassword: event.target.value }));
                setDangerError("");
              }}
            />
          </Field>
          <Field label={t("accountDeleteConfirmationPrompt")} required>
            <Input
              required
              autoComplete="off"
              spellCheck={false}
              value={deleteForm.confirmation}
              onChange={(event) => {
                setDeleteForm((current) => ({ ...current, confirmation: event.target.value }));
                setDangerError("");
              }}
            />
          </Field>
          <div className="modal-actions">
            <Button type="button" variant="secondary" onClick={closeDeleteConfirmation} disabled={deletingAccount}>
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={deletingAccount || deleteForm.confirmation !== "DELETE" || !deleteForm.currentPassword}
            >
              {deletingAccount ? t("loading") : t("deleteAccount")}
            </Button>
          </div>
        </form>
      </Modal>
    )}

    {toast}
  </div>;
}
