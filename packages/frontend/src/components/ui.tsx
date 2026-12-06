import { cloneElement, isValidElement, useEffect, useLayoutEffect, useId, useState, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

type Tone = "success" | "warning" | "danger" | "info" | "primary" | "neutral";
export function Icon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  const paths: Record<string, ReactNode> = {
    brand: <><path d="M4 14c0-5 4-9 10-9h5v5c0 6-4 10-9 10-3 0-6-2-6-6Z"/><path d="M4 21c3-5 7-8 13-11"/><path d="M15 5c1-2 3-3 5-3"/></>,
    leaf: <><path d="M20 4c-7 0-13 3-13 10a6 6 0 0 0 6 6c7 0 10-6 7-16Z"/><path d="M3 21c3-5 7-8 13-11"/></>,
    home: <><path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
    check: <><path d="m5 12 4 4L19 6"/><path d="M21 12a9 9 0 1 1-4-7.5"/></>,
    snake: <><path d="M4 6c0-2 2-3 4-2l10 6c2 1 2 4 0 5l-7 4c-2 1-5 0-5-2s2-3 4-3h4"/><circle cx="8" cy="5" r="1"/></>,
    feed: <><path d="M4 7h16l-2 13H6z"/><path d="M8 7c0-3 2-4 4-4s4 1 4 4M8 12h8"/></>,
    box: <><path d="m3 7 9-4 9 4-9 5z"/><path d="M3 7v10l9 4 9-4V7M12 12v9"/></>,
    file: <><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    link: <><path d="M10 13.5 14 9.5"/><path d="M7.5 15.5H6a4 4 0 0 1 0-8h4"/><path d="M16.5 8.5H18a4 4 0 0 1 0 8h-4"/></>,
    table: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/></>,
    wallet: <><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M16 15h2"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="m19 13 2 1-2 4-2-1-2 1v2H9v-2l-2-1-2 1-2-4 2-1v-2l-2-1 2-4 2 1 2-1V4h4v2l2 1 2-1 2 4-2 1z"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
    menu: <><path d="M3 6h18M3 12h18M3 18h18"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3M12 3h8v18h-8"/></>,
    globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    plus: <path d="M12 5v14M5 12h14"/>,
    arrow: <><path d="M4 12h15M13 5l7 7-7 7"/></>,
    external: <><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></>,
    upload: <><path d="M12 16V4M7 9l5-5 5 5M4 21h16"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
    edit: <><path d="m4 16-.8 4.8L8 20l12-12-4-4zM13.5 6.5l4 4"/></>,
    trash: <><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 10v7M14 10v7"/></>,
    archive: <><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M9 13h6"/></>,
    restore: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 9a7 7 0 0 1 12-3l3 3M4 12l3 3a7 7 0 0 0 12-3"/></>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    alert: <><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.8 3h15.6a2 2 0 0 0 1.8-3l-7.9-14.1a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
    weight: <><path d="M5 7h14l2 14H3z"/><path d="M12 11l2-2M12 11l-2-2"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6z"/><path d="m9 12 2 2 4-4"/></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
    egg: <path d="M12 3c4 0 7 6 7 11a7 7 0 0 1-14 0c0-5 3-11 7-11Z"/>,
    checkCircle: <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>,
    help: <><circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.5 1.5c-.9 1-2.1 1.3-2.1 3M12 17.5h.01"/></>,
    book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M4 5.5v12M8 7h8M8 11h8"/></>,
    lightbulb: <><path d="M9 18h6M10 22h4M8.2 14.5A7 7 0 1 1 15.8 14.5c-.9.7-1.3 1.4-1.5 2.5h-4.6c-.2-1.1-.6-1.8-1.5-2.5Z"/></>,
    message: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-9.5A7.5 7.5 0 0 1 10.5 4h2A7.5 7.5 0 0 1 20 11.5Z"/><path d="M7 10h9M7 14h6"/></>,
    sliders: <><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M2 14h4M10 8h4M18 16h4"/></>,
    repeat: <><path d="m17 2 4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></>
  };
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? <circle cx="12" cy="12" r="8" />}</svg>;
}

export function Button({
  children, variant = "primary", size = "md", className = "", type = "button",
  loading = false, disabled = false, "aria-busy": ariaBusy, ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "size"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  return <button
    type={type}
    className={["btn", variant === "primary" ? "btn-primary" : variant === "secondary" ? "btn-secondary" : variant === "danger" ? "btn-danger" : "btn-ghost", size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "", className].filter(Boolean).join(" ")}
    disabled={disabled || loading}
    aria-busy={loading || ariaBusy}
    {...props}
  >
    {loading && <span className="button-spinner" aria-hidden="true" />}
    {children}
  </button>;
}
export function IconButton({
  children, label, className = "", loading = false, disabled = false, "aria-busy": ariaBusy, ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; loading?: boolean }) {
  return <button
    type="button"
    className={["icon-button", className].filter(Boolean).join(" ")}
    aria-label={label}
    title={label}
    disabled={disabled || loading}
    aria-busy={loading || ariaBusy}
    {...props}
  >
    {loading ? <span className="button-spinner" aria-hidden="true" /> : children}
  </button>;
}
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className={"badge " + (tone === "neutral" ? "" : "badge-" + tone)}>{children}</span>;
}
export function Alert({ children, tone = "info" }: { children: ReactNode; tone?: "success" | "warning" | "danger" | "info" }) {
  const icon = tone === "success" ? "checkCircle" : tone === "info" ? "info" : "alert";
  return <div className={"alert " + (tone === "info" ? "" : "alert-" + tone)} role={tone === "danger" ? "alert" : "status"}><Icon name={icon} size={16} />{children}</div>;
}
type AccessibleControlProps = {
  id?: string;
  required?: boolean;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-required"?: boolean | "true" | "false";
};

export function Field({ label, hint, error, required, children }: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const generatedId = useId();
  const hintId = generatedId + "-hint";
  const errorId = generatedId + "-error";
  const control = isValidElement<AccessibleControlProps>(children)
    ? cloneElement(children, {
        id: children.props.id ?? generatedId + "-control",
        "aria-describedby": [
          children.props["aria-describedby"],
          hint ? hintId : undefined,
          error ? errorId : undefined
        ].filter(Boolean).join(" ") || undefined,
        "aria-invalid": error ? true : children.props["aria-invalid"],
        "aria-required": required || children.props.required ? true : children.props["aria-required"]
      })
    : children;

  return <label className="field">
    <span className="field-label">{label}{(required || (isValidElement<AccessibleControlProps>(children) && children.props.required)) && <span className="field-required" aria-hidden="true"> *</span>}</span>
    {control}
    {hint && <small id={hintId} className="field-hint">{hint}</small>}
    {error && <small id={errorId} className="field-error" role="alert">{error}</small>}
  </label>;
}
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={["control", props.className].filter(Boolean).join(" ")} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={["control", props.className].filter(Boolean).join(" ")} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={["control", "textarea", props.className].filter(Boolean).join(" ")} />;
}
export type PanelVariant = "default" | "section" | "metric" | "warning";
export function Panel({ children, className = "", variant = "default" }: { children: ReactNode; className?: string; variant?: PanelVariant }) {
  return <section className={["panel", variant !== "default" ? "panel-" + variant : "", className].filter(Boolean).join(" ")}>{children}</section>;
}
export function PanelHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="panel-header"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action && <div className="inline-actions">{action}</div>}</div>;
}
export function MetricStrip({ children, label }: { children: ReactNode; label?: string }) {
  return <dl className="metric-strip" aria-label={label}>{children}</dl>;
}
export function MetricItem({ label, value, description }: { label: string; value: ReactNode; description?: string }) {
  return <div className="metric-item">
    <dt>{label}</dt>
    <dd>{value}</dd>
    {description && <small>{description}</small>}
  </div>;
}

export function ConfirmDialog({ title, description, confirmLabel, cancelLabel, onConfirm, onClose, busy = false }: {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  busy?: boolean;
}) {
  const descriptionId = useId();
  return <Modal title={title} onClose={onClose} descriptionId={descriptionId}>
    <div id={descriptionId} className="confirm-dialog-copy">{description}</div>
    <div className="modal-actions">
      <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
      <Button type="button" variant="danger" loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
    </div>
  </Modal>;
}
export function PageHeader({ eyebrow, title, description, action, primaryAction, secondaryAction }: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
}) {
  const hasStructuredActions = primaryAction !== undefined || secondaryAction !== undefined;
  return <header className="page-header">
    <div className="page-header-copy">
      {eyebrow && <span className="eyebrow"><span className="page-header-eyebrow-dot" aria-hidden="true" />{eyebrow}</span>}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {(hasStructuredActions || action) && <div className="page-actions">
      {hasStructuredActions ? <>{primaryAction}{secondaryAction}</> : action}
    </div>}
  </header>;
}

export type WorkflowGuideStep = { title: string; description: string };

export function WorkflowGuide({ label, title, description, steps }: {
  label: string;
  title: string;
  description: string;
  steps: WorkflowGuideStep[];
}) {
  return <section className="workflow-guide" aria-label={label}>
    <div className="workflow-guide-heading">
      <span className="workflow-guide-kicker">{label}</span>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
    <ol className="workflow-guide-steps">
      {steps.map((step, index) => <li className="workflow-guide-step" key={step.title}>
        <span className="workflow-step-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
        <div className="workflow-step-copy">
          <strong>{step.title}</strong>
          <p>{step.description}</p>
        </div>
        {index < steps.length - 1 && <span className="workflow-step-connector" aria-hidden="true"><Icon name="arrow" size={16} /></span>}
      </li>)}
    </ol>
  </section>;
}
export function ViewSwitcher({ value, onChange, label, cardsLabel, tableLabel }: {
  value: "cards" | "table";
  onChange: (value: "cards" | "table") => void;
  label: string;
  cardsLabel: string;
  tableLabel: string;
}) {
  return <div className="record-view-switcher" role="group" aria-label={label}>
    <Button size="sm" variant={value === "cards" ? "secondary" : "ghost"} aria-pressed={value === "cards"} onClick={() => onChange("cards")}>
      <Icon name="grid" size={15} />{cardsLabel}
    </Button>
    <Button size="sm" variant={value === "table" ? "secondary" : "ghost"} aria-pressed={value === "table"} onClick={() => onChange("table")}>
      <Icon name="table" size={15} />{tableLabel}
    </Button>
  </div>;
}
export function FormStepper({ steps, activeStep }: { steps: string[]; activeStep: number }) {
  const language = typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "it";
  return <ol className="form-stepper" aria-label={language === "it" ? "Passaggi del modulo" : "Form steps"}>
    {steps.map((step, index) => <li className={index === activeStep ? "is-current" : index < activeStep ? "is-complete" : ""} key={step} aria-current={index === activeStep ? "step" : undefined}>
      <span className="form-stepper-number">{index < activeStep ? <Icon name="check" size={14} /> : index + 1}</span>
      <span className="form-stepper-label">{step}</span>
    </li>)}
  </ol>;
}
export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="form-section">
    <header><h3>{title}</h3>{description && <p>{description}</p>}</header>
    <div className="form-section-content">{children}</div>
  </section>;
}

export function OptionalFormSection({ title, description, hasValue = false, children }: {
  title: string;
  description?: string;
  hasValue?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(hasValue);
  useEffect(() => {
    if (hasValue) setOpen(true);
  }, [hasValue]);
  return <details className="form-optional-details" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>
    {description && <p className="form-optional-description">{description}</p>}
    {children}
  </details>;
}

export type TabDefinition = { value: string; id: string; panelId: string; label: ReactNode };
export function Tabs({ label, tabs, value, onChange, className = "" }: {
  label: string;
  tabs: TabDefinition[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusValue = useRef<string | null>(null);

  // Route-backed tabs can re-render after onChange. Restore focus after React
  // has committed the selected tab instead of focusing the previous DOM node.
  useLayoutEffect(() => {
    const nextValue = pendingFocusValue.current;
    if (nextValue === null) return;
    pendingFocusValue.current = null;
    if (nextValue !== value) return;
    const nextIndex = tabs.findIndex((tab) => tab.value === nextValue);
    if (nextIndex >= 0) tabRefs.current[nextIndex]?.focus();
  }, [value, tabs]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    const rtl = event.currentTarget.closest("[dir='rtl']") !== null;
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + (rtl ? -1 : 1) + tabs.length) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index + (rtl ? 1 : -1) + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) return;
    pendingFocusValue.current = nextTab.value;
    onChange(nextTab.value);
  }
  return <div className={["tabs-line", className].filter(Boolean).join(" ")} role="tablist" aria-label={label}>
    {tabs.map((tab, index) => <button
      key={tab.value}
      ref={(element) => { tabRefs.current[index] = element; }}
      type="button"
      role="tab"
      id={tab.id}
      aria-controls={tab.panelId}
      aria-selected={value === tab.value}
      tabIndex={value === tab.value ? 0 : -1}
      className={value === tab.value ? "selected" : ""}
      onClick={() => onChange(tab.value)}
      onKeyDown={(event) => handleKeyDown(event, index)}
    >{tab.label}</button>)}
  </div>;
}
export function ListToolbar({ searchValue, onSearchChange, searchPlaceholder, filters, activeFilterCount = 0, onClearFilters, resultCount, onRefresh, loading = false }: {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  filters?: ReactNode;
  activeFilterCount?: number;
  onClearFilters?: () => void;
  resultCount?: number;
  onRefresh?: () => void;
  loading?: boolean;
}) {
  const english = typeof document !== "undefined" && document.documentElement.lang === "en";
  return <section className="list-toolbar" aria-label={english ? "Search and filters" : "Ricerca e filtri"}>
    <div className="list-toolbar-main">
      {onSearchChange && <label className="search-control list-toolbar-search"><Icon name="search" size={17} /><input type="search" aria-label={searchPlaceholder ?? (english ? "Search records" : "Cerca record")} value={searchValue ?? ""} onChange={(event) => onSearchChange(event.target.value)} placeholder={searchPlaceholder ?? (english ? "Search records" : "Cerca record")} /></label>}
      {filters && <div className="list-toolbar-filters">{filters}</div>}
    </div>
    <div className="list-toolbar-meta">
      <span className="list-toolbar-count">{typeof resultCount === "number" ? resultCount + (english ? " records" : " record") : null}</span>
      <div className="list-toolbar-actions">
        {activeFilterCount > 0 && <><span className="active-filter-indicator" role="status">{activeFilterCount} {english ? "active filters" : "filtri attivi"}</span>{onClearFilters && <Button size="sm" variant="ghost" onClick={onClearFilters}>{english ? "Clear filters" : "Azzera filtri"}</Button>}</>}
        {onRefresh && <Button size="sm" variant="ghost" onClick={onRefresh} disabled={loading}><Icon name="refresh" size={15} />{english ? "Refresh" : "Aggiorna"}</Button>}
      </div>
    </div>
  </section>;
}

export function LoadingState({ label }: { label?: string } = {}) {
  const fallback = typeof document !== "undefined" && document.documentElement.lang === "en" ? "Loading" : "Caricamento";
  return <div className="loading-state" role="status" aria-label={label ?? fallback}><span className="spinner" /><span className="loading-state-label">{label ?? fallback}</span></div>;
}
export function Skeleton({ rows = 3, className = "" }: { rows?: number; className?: string }) {
  return <div className={["skeleton-stack", className].filter(Boolean).join(" ")} aria-hidden="true">
    {Array.from({ length: Math.max(1, Math.min(rows, 8)) }, (_, index) => <span className="skeleton-line" key={index} />)}
  </div>;
}
export function EmptyState({ title, description, nextStep, nextStepLabel, action, secondaryAction }: { title: string; description?: string; nextStep?: string; nextStepLabel?: string; action?: ReactNode; secondaryAction?: ReactNode }) {
  const fallbackStepLabel = typeof document !== "undefined" && document.documentElement.lang === "en" ? "First step" : "Primo passo";
  return <div className="empty-state">
    <span className="empty-icon"><Icon name="leaf" size={20} /></span>
    <h3>{title}</h3>
    {description && <p>{description}</p>}
    {nextStep && <div className="empty-state-next-step"><strong>{nextStepLabel ?? fallbackStepLabel}</strong><span>{nextStep}</span></div>}
    {(action || secondaryAction) && <div className="empty-state-actions">{action}{secondaryAction}</div>}
  </div>;
}
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  const retryLabel = typeof document !== "undefined" && document.documentElement.lang === "en" ? "Retry" : "Riprova";
  return <div className="error-state" role="alert"><Icon name="alert" size={19} /><span>{message}</span>{retry && <Button size="sm" variant="secondary" onClick={retry}>{retryLabel}</Button>}</div>;
}

function safeDiagnosticPath(path: string): string {
  const pathname = path.split(/[?#]/, 1)[0] || "/";
  return pathname.split("/").map((segment) => {
    if (!segment) return "";
    if (
      segment.length > 48 ||
      /^[a-f\d]{8}-[a-f\d-]{20,}$/i.test(segment) ||
      /^[a-z\d_-]{24,}$/i.test(segment) ||
      segment.includes("@")
    ) return "[parametro]";
    return segment;
  }).join("/") || "/";
}

/** A route-level 404, intentionally separate from API and render failures. */
export function NotFoundState({ locale, requestedPath, onNavigate }: {
  locale: "it" | "en";
  requestedPath: string;
  onNavigate: (path: string) => void;
}) {
  const english = locale === "en";
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const diagnosticPath = safeDiagnosticPath(requestedPath);

  useEffect(() => {
    titleRef.current?.focus();
  }, [requestedPath]);

  return (
    <section className="not-found-state" aria-labelledby="not-found-title">
      <div className="not-found-mark" aria-hidden="true">
        <Icon name="file" size={22} />
        <span>404</span>
      </div>
      <p className="not-found-eyebrow">VIVARQO · 404</p>
      <h1 id="not-found-title" ref={titleRef} tabIndex={-1}>
        {english ? "We couldn't find this page" : "Non troviamo questa pagina"}
      </h1>
      <p className="not-found-description">
        {english
          ? "The address may be incorrect, or the page may have moved. Your account and data have not been changed."
          : "L’indirizzo potrebbe essere errato oppure la pagina è stata spostata. Il tuo account e i tuoi dati non sono stati modificati."}
      </p>
      <div className="not-found-actions">
        <Button size="lg" onClick={() => onNavigate("/today")}>
          <Icon name="home" size={17} />
          {english ? "Back to Today" : "Torna a Oggi"}
        </Button>
        <Button size="lg" variant="secondary" onClick={() => onNavigate("/animals")}>
          <Icon name="snake" size={17} />
          {english ? "Go to Animals" : "Vai ad Animali"}
        </Button>
      </div>
      <p className="not-found-diagnostic">
        <span>{english ? "Requested route" : "Route richiesta"}</span>
        <code>{diagnosticPath}</code>
      </p>
    </section>
  );
}
export function DataTable({ headers, rows, empty = "No records", mobileLayout = "cards" }: { headers: string[]; rows: ReactNode[][]; empty?: string; mobileLayout?: "cards" | "scroll" }) {
  const regionLabel = typeof document !== "undefined" && document.documentElement.lang === "en" ? "Records table" : "Tabella dei record";
  const scrollHintId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const table = tableRef.current;
    if (!wrapper || !table) return;

    const measureOverflow = () => {
      const next = wrapper.scrollWidth > wrapper.clientWidth + 2;
      setHasOverflow((current) => current === next ? current : next);
    };

    measureOverflow();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measureOverflow) : null;
    observer?.observe(wrapper);
    observer?.observe(table);
    window.addEventListener("resize", measureOverflow, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measureOverflow);
    };
  }, [headers.length, rows.length]);

  const isEnglish = typeof document !== "undefined" && document.documentElement.lang === "en";
  return <>
    <div
      ref={wrapperRef}
      className="table-wrap"
      data-mobile-layout={mobileLayout}
      data-overflow={hasOverflow ? "true" : "false"}
      role="region"
      aria-label={regionLabel}
      aria-describedby={hasOverflow ? scrollHintId : undefined}
      tabIndex={hasOverflow ? 0 : -1}
    >
      <table ref={tableRef} className="data-table" style={mobileLayout === "scroll" ? { minWidth: `${Math.max(760, headers.length * 126)}px` } : undefined}>
        <thead><tr>{headers.map((header, index) => <th key={header + index} scope="col">{header}</th>)}</tr></thead>
        <tbody>
          {rows.length
            ? rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  data-label={headers[cellIndex] ?? ""}
                  data-column-index={cellIndex}
                  data-actions={cellIndex === headers.length - 1 ? "true" : undefined}
                >{cell}</td>
              ))}</tr>)
            : <tr className="data-table-empty"><td data-empty-state="true" colSpan={headers.length}><EmptyState title={empty} /></td></tr>}
        </tbody>
      </table>
    </div>
    <p className="table-scroll-hint" id={scrollHintId} hidden={!hasOverflow} role="status" aria-live="polite">
      <Icon name="arrow" size={14} />
      {isEnglish ? "Scroll horizontally to see all columns" : "Scorri orizzontalmente per visualizzare tutte le colonne"}
    </p>
  </>;
}
export function Pagination({ page, totalPages, onChange, label = "Page" }: { page: number; totalPages: number; onChange: (page: number) => void; label?: string }) {
  if (totalPages <= 1) return null;
  const english = typeof document !== "undefined" && document.documentElement.lang === "en";
  return <div className="pagination"><span>{label} {page} / {totalPages}</span><div><Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}><Icon name="chevron" size={13} />{english ? "Previous" : "Precedente"}</Button><Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>{english ? "Next" : "Successivo"}<Icon name="chevron" size={13} /></Button></div></div>;
}
export function Modal({
  title, onClose, children, wide = false, hasUnsavedChanges = false, discardMessage,
  descriptionId, className = "", backdropClassName = ""
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  hasUnsavedChanges?: boolean;
  discardMessage?: string;
  descriptionId?: string;
  className?: string;
  backdropClassName?: string;
}) {
  const english = typeof document !== "undefined" && document.documentElement.lang === "en";
  const closeLabel = english ? "Close" : "Chiudi";
  const discardTitle = english ? "Discard unsaved changes?" : "Scartare le modifiche non salvate?";
  const discardCopy = discardMessage ?? (english
    ? "You have unsaved changes. Choose whether to keep editing or discard them."
    : "Ci sono modifiche non salvate. Scegli se continuare a modificare o scartarle.");
  const keepEditingLabel = english ? "Keep editing" : "Continua a modificare";
  const discardActionLabel = english ? "Discard changes" : "Scarta modifiche";
  const dialogRef = useRef<HTMLElement | null>(null);
  const discardCancelRef = useRef<HTMLButtonElement | null>(null);
  const discardReturnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const discardTitleId = useId();
  const discardDescriptionId = useId();
  const closeRef = useRef(onClose);
  const dirtyRef = useRef(hasUnsavedChanges);
  const discardOpenRef = useRef(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  closeRef.current = onClose;
  dirtyRef.current = hasUnsavedChanges;
  discardOpenRef.current = discardOpen;

  const requestClose = () => {
    if (discardOpenRef.current) {
      setDiscardOpen(false);
      return;
    }
    if (dirtyRef.current) {
      discardReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setDiscardOpen(true);
      return;
    }
    closeRef.current();
  };
  const discardChanges = () => {
    setDiscardOpen(false);
    closeRef.current();
  };

  useEffect(() => {
    if (discardOpen) {
      discardCancelRef.current?.focus();
      return;
    }
    if (discardReturnFocusRef.current?.isConnected) {
      discardReturnFocusRef.current.focus();
      discardReturnFocusRef.current = null;
      return;
    }

    // Keep the initial focus on the first usable control. Focusing the dialog
    // container here would undo the initial focus established by useLayoutEffect.
    const dialog = dialogRef.current;
    const focusableSelector = 'a[href], area[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
    const firstFocusable = Array.from(dialog?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
      .find((element) => !element.closest('[hidden], [inert], [aria-hidden="true"]') && element.getClientRects().length > 0);
    (firstFocusable ?? dialog)?.focus();
  }, [discardOpen]);

  useLayoutEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    const focusableSelector = 'a[href], area[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
      .filter((element) => !element.closest('[hidden], [inert], [aria-hidden="true"]') && element.getClientRects().length > 0);
    const first = () => focusable()[0] ?? dialog;
    first()?.focus();
    const onFocusIn = (event: FocusEvent) => {
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) first()?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements.length) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const firstElement = elements[0]!;
      const lastElement = elements[elements.length - 1]!;
      if (event.shiftKey && (document.activeElement === firstElement || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && (document.activeElement === lastElement || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        firstElement.focus();
      }
    };
    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return <div className={["modal-backdrop", backdropClassName].filter(Boolean).join(" ")} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
    <section
      ref={dialogRef}
      tabIndex={-1}
      className={["modal", wide ? "modal-wide" : "", className].filter(Boolean).join(" ")}
      role={discardOpen ? "alertdialog" : "dialog"}
      aria-modal="true"
      aria-labelledby={discardOpen ? discardTitleId : titleId}
      aria-describedby={discardOpen ? discardDescriptionId : descriptionId}
    >
      <header className="modal-header">
        <h2 id={discardOpen ? discardTitleId : titleId}>{discardOpen ? discardTitle : title}</h2>
        {!discardOpen && <IconButton label={closeLabel} onClick={requestClose}><Icon name="close" size={16} /></IconButton>}
      </header>
      <div className="modal-content">
        {discardOpen ? <div className="modal-discard-confirm">
          <p id={discardDescriptionId}>{discardCopy}</p>
          <div className="modal-actions">
            <button ref={discardCancelRef} type="button" className="btn btn-secondary" onClick={() => setDiscardOpen(false)}>{keepEditingLabel}</button>
            <button type="button" className="btn btn-danger" onClick={discardChanges}>{discardActionLabel}</button>
          </div>
        </div> : children}
      </div>
    </section>
  </div>;
}
export type ToastAction = { label: string; onClick: () => void };

export function useToast() {
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<"success" | "error" | "warning" | "info">("success");
  const [action, setAction] = useState<ToastAction | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => {
      setMessage("");
      setAction(null);
    }, action ? 8000 : tone === "error" ? 7500 : 5500);
    return () => window.clearTimeout(timer);
  }, [message, version, action]);

  const show = (
    nextMessage: string,
    nextTone: "success" | "error" | "warning" | "info" = "success",
    nextAction?: ToastAction
  ) => {
    setMessage(nextMessage);
    setTone(nextTone);
    setAction(nextAction ?? null);
    setVersion((value) => value + 1);
  };

  const dismiss = () => {
    setMessage("");
    setAction(null);
  };
  const runAction = () => {
    const callback = action?.onClick;
    dismiss();
    callback?.();
  };

  const closeLabel = typeof document !== "undefined" && document.documentElement.lang === "en" ? "Close" : "Chiudi";
  const toast = message ? <div className={"toast toast-" + tone} role={tone === "error" ? "alert" : "status"} aria-live={tone === "error" ? "assertive" : "polite"}>
    <Icon name={tone === "success" ? "checkCircle" : "alert"} size={18} />
    <span>{message}</span>
    {action && <Button type="button" size="sm" variant="secondary" onClick={runAction}>{action.label}</Button>}
    <IconButton label={closeLabel} onClick={dismiss}><Icon name="close" size={18} /></IconButton>
  </div> : null;

  return { toast, show };
}
