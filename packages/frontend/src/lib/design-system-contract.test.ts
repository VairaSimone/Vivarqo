import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => path === "src/styles.css" ? readGlobalStyles() : readFileSync(resolve(process.cwd(), path), "utf8");

describe("Vivarqo component design contract", () => {
  const theme = read("src/theme.css");
  const styles = read("src/styles.css");
  const ui = read("src/components/ui.tsx");

  it("defines the complete eight-step spacing scale and responsive layout tokens", () => {
    for (const token of [
      "--space-1: 4px", "--space-2: 8px", "--space-3: 12px", "--space-4: 16px",
      "--space-5: 20px", "--space-6: 24px", "--space-7: 32px", "--space-8: 40px"
    ]) expect(theme).toContain(token);

    expect(theme).toContain("--page-padding-desktop: 40px");
    expect(theme).toContain("--page-padding-tablet: 24px");
    expect(theme).toContain("--page-padding-mobile: 16px");
    expect(theme).toContain("--section-gap-desktop: 28px");
    expect(theme).toContain("--section-gap-mobile: 20px");
    expect(theme).toContain("--panel-padding-desktop: 22px");
    expect(theme).toContain("--panel-padding-mobile: 16px");
  });

  it("uses compact card radii, 44px controls and low-depth surfaces", () => {
    expect(theme).toContain("--radius-control: 8px");
    expect(theme).toContain("--radius-card-compact: 12px");
    expect(theme).toContain("--radius-panel: 16px");
    expect(theme).toContain("--radius-modal: 16px");
    expect(theme).toContain("--control-height: 44px");
    expect(theme).toContain("--shadow-card: none");
    expect(theme).toContain("--shadow: none");
    expect(styles).toContain("box-shadow: none !important");
    expect(styles).toContain(".panel .panel");
  });

  it("keeps a single primary action in page-header groups and uses explicit action roles", () => {
    expect(styles).toContain(".btn-primary");
    expect(styles).toContain(":where(.page-actions, .page-actions .inline-actions) > .btn-primary ~ .btn-primary");
    expect(styles).toContain(".btn-secondary");
    expect(styles).toContain(".btn-danger");
  });

  it("standardizes icon actions and keeps accessible names and tooltips", () => {
    expect(ui).toContain("export function IconButton");
    expect(ui).toContain("aria-label={label}");
    expect(ui).toContain("title={label}");
    expect(ui).toContain("loading ? <span className=\"button-spinner\"");
    expect(ui).toContain("disabled={disabled || loading}");
    expect(styles).toContain(".button-spinner");
    expect(styles).toContain(".icon-button > svg");
    expect(theme).toContain("--icon-action: 20px");
  });

  it("keeps badges, tables and responsive table layouts readable", () => {
    expect(styles).toContain(".badge {");
    expect(styles).toContain("font-size: 12px");
    expect(styles).toContain(".data-table thead th");
    expect(styles).toContain(".table-wrap[data-mobile-layout=\"scroll\"]");
    expect(styles).toContain(".table-wrap[data-mobile-layout=\"scroll\"] .data-table");
    expect(ui).toContain('mobileLayout = "cards"');
    expect(ui).toContain('mobileLayout === "scroll" ?');
    expect(ui).toContain('role="status" aria-live="polite"');
    expect(styles).toContain("min-height: 44px;");
  });

  it("caps modals at the specified widths and keeps their action footer sticky", () => {
    expect(styles).toContain("width: min(100%, 480px)");
    expect(styles).toContain("width: min(100%, 720px)");
    expect(styles).toContain("max-height: min(90dvh, 900px)");
    expect(styles).toContain(".modal-content .modal-actions");
    expect(styles).toContain("env(safe-area-inset-bottom)");
    expect(ui).toContain('role={discardOpen ? "alertdialog" : "dialog"}');
    expect(ui).not.toContain("window.confirm");
  });

  it("routes confirmation and text input through a queued, application-level dialog host", () => {
    const host = read("src/components/GlobalDialogHost.tsx");
    const app = read("src/app/App.tsx");
    expect(app).toContain("<DialogHost />");
    expect(host).toContain("export function requestConfirmation");
    expect(host).toContain("export function requestTextInput");
    expect(host).toContain("queuedRequests.shift()");
    expect(host).toContain("request.resolve(value === true)");
    expect(host).toContain('key={request.id}');
    expect(host).toContain("item.resolve(false)");
    expect(host).toContain("item.resolve(null)");
    expect(host).toContain("multiline = false");
    expect(host).not.toContain("window.confirm");
    expect(host).not.toContain("window.prompt");
  });

  it("keeps the main record-management flows free from native browser dialogs", () => {
    for (const path of [
      "src/features/animals/AnimalListPage.tsx",
      "src/features/animals/AnimalProductivityPanel.tsx",
      "src/features/animals/ReptileCarePanel.tsx",
      "src/features/animals/AnimalHealthPanel.tsx",
      "src/features/animals/AnimalManagementPanel.tsx",
      "src/features/inventory/InventoryPage.tsx",
      "src/features/inventory/DocumentsPage.tsx",
      "src/features/FinancePage.tsx",
      "src/features/CarePage.tsx",
      "src/features/operations/TasksPage.tsx",
      "src/features/GeneticsPage.tsx",
      "src/features/EcosystemsPage.tsx",
      "src/features/CompanionCareExtras.tsx",
      "src/features/CompanionCarePage.tsx",
      "src/features/CompanionReproductionPage.tsx",
      "src/features/DataTransferPage.tsx",
      "src/features/settings/NotificationSettingsPage.tsx"
    ]) {
      const source = read(path);
      expect(source, path).not.toContain("window.confirm");
      expect(source, path).not.toContain("window.prompt");
    }
  });

  it("supports recoverable toasts with an optional retry action", () => {
    expect(ui).toContain("export type ToastAction");
    expect(ui).toContain("nextAction?: ToastAction");
    expect(ui).toContain("{action && <Button");
    expect(ui).toContain("aria-live={tone === \"error\" ? \"assertive\" : \"polite\"}");
  });

  it("provides flat form sections for independent sub-flows", () => {
    expect(ui).toContain("export function FormSection");
    expect(ui).toContain("export function OptionalFormSection");
    expect(ui).toContain("export function Tabs");
    expect(ui).toContain('role="tablist" aria-label={label}');
    expect(ui).toContain('event.key === "ArrowRight"');
    expect(ui).toContain("primaryAction");
    expect(ui).toContain("export function MetricStrip");
    expect(styles).toContain(".metric-strip");
    expect(styles).toContain(".form-section");
    expect(styles).toContain("border-bottom: 1px solid var(--border)");
  });
});
