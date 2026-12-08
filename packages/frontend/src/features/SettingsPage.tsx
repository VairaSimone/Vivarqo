import type { Locale, WeightUnit, TemperatureUnit, DateFormat } from "../lib/domain";
import type { SettingsUserDto } from "@vivarqo/contracts/settings";
import type { ThemePreference } from "../lib/theme-preference";
import { AccountSettingsPage } from "./settings/AccountSettingsPage";
import { NotificationsPage } from "./settings/NotificationsPage";
import { NotificationSettingsPage } from "./settings/NotificationSettingsPage";
import { BillingPage } from "./settings/BillingPage";
import { PrivacyCenterPage } from "./settings/PrivacyCenterPage";
import { CollaboratorsPage } from "./settings/CollaboratorsPage";

export function SettingsPage({ locale, path, user, onLocaleChange, onUserUpdated, onThemeChange, onDisplayPreferencesChange, navigate }: {
  locale: Locale; path: string; user: SettingsUserDto; onLocaleChange: (locale: Locale, options?: { persist?: boolean }) => void; onUserUpdated: (user: SettingsUserDto) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onDisplayPreferencesChange: (preferences: { weightUnit: WeightUnit; temperatureUnit: TemperatureUnit; dateFormat: DateFormat; compactTables: boolean; timezone: string }) => void;
  navigate: (path: string) => void;
}) {
  if (path.startsWith("/notifications")) return <NotificationsPage locale={locale} navigate={navigate} />;
  if (path.startsWith("/settings/notifications")) return <NotificationSettingsPage locale={locale} />;
  if (path.startsWith("/billing")) return <BillingPage locale={locale} />;
  if (path.startsWith("/settings/privacy")) return <PrivacyCenterPage locale={locale} navigate={navigate} />;
  if (path.startsWith("/settings/collaborators")) return <CollaboratorsPage locale={locale} navigate={navigate} />;
  return <AccountSettingsPage locale={locale} user={user} onLocaleChange={onLocaleChange} onUserUpdated={onUserUpdated}
    onThemeChange={onThemeChange} onDisplayPreferencesChange={onDisplayPreferencesChange} navigate={navigate} />;
}
