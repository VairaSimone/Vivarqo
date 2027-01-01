import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import type { Locale } from "../../lib/domain";
import {
  Alert, Badge, Button, EmptyState, Field, LoadingState, Modal, PageHeader, Panel, PanelHeader, Select
} from "../../components/ui";
import "./CollaboratorsPage.css";

type Role = "admin" | "operator" | "breeding" | "viewer";
type Collaborator = {
  id: string;
  role: Role;
  permissions: string[] | null;
  createdAt: string;
  user: { id: string; email: string; displayName: string };
};
type CollaborationActivity = {
  id: string; action: string; entityType: string | null; entityId: string | null; createdAt: string;
  actor: { id: string; displayName: string; email: string } | null;
  metadata: Record<string, unknown> | null;
  animals: Array<{ id: string; name: string }>;
};
type TaskCount = { assignedToUserId: string | null; status: string; count: number };
type Invitation = { id: string; email: string; role: Role; expiresAt: string; createdAt: string };
type Workspace = {
  ownerUserId: string;
  role: Role;
  owner: { id: string; displayName: string; email: string };
  active: boolean;
};
type Data = {
  collaborators: Collaborator[];
  invitations: Invitation[];
  workspaces: Workspace[];
  activeWorkspaceOwnerId: string | null;
  premiumEnabled: boolean;
  collaboratorLimit: number | null;
  collaboratorSlotsUsed: number;
  activity: CollaborationActivity[];
  taskCounts: TaskCount[];
};
type WorkspaceContext = {
  categories: string[];
  isPersonalWorkspace: boolean;
  ownerName: string;
  role: Role | null;
  workspacePremiumEnabled: boolean | null;
};
type PendingAction =
  | { type: "role"; collaborator: Collaborator; nextRole: Role }
  | { type: "revoke"; collaborator: Collaborator }
  | { type: "revokeInvitation"; invitation: Invitation }
  | { type: "leave"; workspace: Workspace };

type Permission = "manage" | "read" | "none";
type PermissionRow = {
  area: string;
  owner: Permission;
  admin: Permission;
  operator: Permission;
  breeding: Permission;
  viewer: Permission;
};

const roleNames: Record<Role, { it: string; en: string }> = {
  admin: { it: "Amministratore", en: "Administrator" },
  operator: { it: "Operatore", en: "Operator" },
  breeding: { it: "Riproduzione e genetica", en: "Breeding and genetics" },
  viewer: { it: "Sola lettura", en: "Read only" },
};
const roleOptions: Role[] = ["admin", "operator", "breeding", "viewer"];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const permissionRows: Array<{ title: { it: string; en: string }; rows: (it: boolean) => PermissionRow[] }> = [
  {
    title: { it: "Animali, cura e attività", en: "Animals, care and tasks" },
    rows: (it) => [{
      area: it ? "Anagrafiche, alimentazioni, pesi, mute, salute, attività e promemoria" : "Animal records, feeding, weights, sheds, health, tasks and reminders",
      owner: "manage", admin: "manage", operator: "manage", breeding: "read", viewer: "read"
    }]
  },
  {
    title: { it: "Riproduzione e genetica", en: "Breeding and genetics" },
    rows: (it) => [{
      area: it ? "Cicli, covate, uova, incubazione, riproduzione e genetica" : "Cycles, clutches, eggs, incubation, reproduction and genetics",
      owner: "manage", admin: "manage", operator: "read", breeding: "manage", viewer: "read"
    }]
  },
  {
    title: { it: "Gestione e archivi", en: "Management and records" },
    rows: (it) => [{
      area: it ? "Inventario, documenti e importazione dati" : "Inventory, documents and data import",
      owner: "manage", admin: "manage", operator: "read", breeding: "read", viewer: "read"
    }]
  },
  {
    title: { it: "Dati riservati al proprietario", en: "Owner-only data" },
    rows: (it) => [
      {
        area: it ? "Inviti, ruoli, categorie e configurazione del workspace" : "Workspace invitations, roles, categories and configuration",
        owner: "manage", admin: "none", operator: "none", breeding: "none", viewer: "none"
      },
      {
        area: it ? "Abbonamento del workspace, finanze, registri economici ed esportazioni complete" : "Workspace subscription, finance, financial records and full data exports",
        owner: "manage", admin: "none", operator: "none", breeding: "none", viewer: "none"
      }
    ]
  }
];

const copy = {
  it: {
    title: "Collaboratori e workspace",
    description: "Seleziona il workspace su cui stai lavorando. Inviti e membri del tuo account restano separati dal workspace condiviso.",
    activeTitle: "Workspace attivo",
    activeDescription: "Questo è il contesto dei dati che stai consultando e modificando in questo momento.",
    workingPersonal: "Stai lavorando nel tuo workspace personale",
    workingShared: "Stai lavorando nel workspace di",
    personalWorkspace: "Workspace personale",
    personalData: "I tuoi dati e le impostazioni del tuo account.",
    selectedWorkspace: "Seleziona workspace",
    switchWorkspace: "Passa al workspace selezionato",
    switching: "Cambio workspace…",
    currentWorkspace: "Workspace corrente",
    activeRole: "Il tuo ruolo",
    workspaceOwnerPremiumRequired: "Il Premium del proprietario non è attivo. I dati condivisi restano bloccati; puoi tornare al tuo workspace personale dallo switcher sopra oppure chiedere al proprietario di riattivare il piano.",
    sharedWorkspaces: "Workspace a cui partecipi",
    noSharedWorkspaces: "Non hai ancora aderito a workspace condivisi. Puoi accettare un invito ricevuto via email.",
    leaveWorkspace: "Esci dal workspace",
    categoryTitle: "Categorie attive",
    categoryHint: "I moduli disponibili dipendono dalle categorie configurate dal proprietario.",
    noCategories: "Nessuna categoria configurata",
    managePersonalTitle: "Gestisci il tuo workspace personale",
    managePersonalDescription: "Questa sezione riguarda sempre il tuo workspace personale, anche quando sopra hai selezionato i dati di un altro proprietario.",
    personalScopeNotice: "Stai gestendo inviti e membri del tuo workspace personale. Non stai amministrando i membri del workspace condiviso selezionato sopra.",
    premiumRequired: "Inviti e condivisione richiedono Premium attivo sul tuo account personale. Il piano del workspace di un altro proprietario non abilita gli inviti dal tuo account.",
    billingCta: "Vai a Abbonamento",
    inviteTitle: "Invita una persona",
    inviteDescription: "L'invito viene inviato via email, vale 7 giorni e assegna l'accesso al tuo workspace personale.",
    collaboratorCapacity: "Posti riservati: {used}/{limit}. Anche gli inviti in attesa occupano un posto.",
    collaboratorLimitReached: "Hai già riservato tutti i posti collaboratore inclusi in Premium. Revoca un invito o un collaboratore prima di aggiungerne un altro.",
    email: "Indirizzo email",
    role: "Ruolo iniziale",
    inviteSubmit: "Invia invito",
    inviting: "Invio…",
    inviteValidation: "Inserisci un indirizzo email valido e seleziona un ruolo disponibile.",
    activeMembers: "Collaboratori attivi",
    activeMembersDescription: "Puoi cambiare il livello di accesso o revocarlo. Le modifiche vengono applicate alle richieste successive.",
    noMembers: "Nessun collaboratore attivo",
    noMembersHint: "Quando qualcuno accetta un tuo invito comparirà qui.",
    roleLabel: "Ruolo",
    joinedOn: "Accesso dal",
    changeRole: "Modifica ruolo",
    revoke: "Revoca accesso",
    pendingInvitations: "Inviti in attesa",
    noPending: "Non ci sono inviti in attesa.",
    pending: "In attesa",
    expires: "Scade il",
    revokeInvitation: "Revoca invito",
    permissions: "Matrice dei permessi",
    permissionsDescription: "Riepilogo delle autorizzazioni applicate dal backend ai collaboratori del workspace.",
    owner: "Proprietario",
    manage: "Lettura e modifica",
    read: "Sola lettura",
    none: "Non accessibile",
    ownerOnlyNote: "Inviti, ruoli, configurazione, abbonamento del workspace, finanze ed esportazioni complete restano sotto il controllo del proprietario. La pagina Abbonamento del tuo account gestisce soltanto il tuo abbonamento personale.",
    premiumStatus: "Premium richiesto",
    roleChangeTitle: "Conferma cambio ruolo",
    roleChangeHint: "Stai per modificare i permessi di {name}.",
    fromRole: "Ruolo attuale",
    toRole: "Nuovo ruolo",
    roleChangeImpact: "Le nuove autorizzazioni si applicheranno alle richieste successive. L'accesso a finanze ed esportazioni complete resterà comunque riservato al proprietario.",
    revokeTitle: "Conferma revoca accesso",
    revokeHint: "Stai per revocare l'accesso di {name} ({email}) al tuo workspace personale.",
    revokeImpact: "La persona non potrà più consultare o modificare i dati del tuo workspace. Le sue sessioni attive verranno scollegate da questo workspace; il suo account personale non verrà eliminato.",
    invitationRevokeTitle: "Conferma revoca invito",
    invitationRevokeHint: "Stai per revocare l'invito inviato a {email}.",
    invitationRevokeImpact: "Il link non potrà più essere utilizzato per aderire al tuo workspace.",
    leaveTitle: "Conferma uscita dal workspace",
    leaveHint: "Stai per uscire dal workspace di {name}.",
    leaveImpact: "Perderai l'accesso ai suoi dati condivisi. Il tuo account e il tuo workspace personale resteranno invariati.",
    confirm: "Conferma",
    cancel: "Annulla",
    actionSuccess: "Modifica completata.",
    inviteSuccess: "Invito inviato. Il link è valido per 7 giorni.",
    inviteAccepted: "Invito accettato. Puoi passare al workspace condiviso dalla sezione in alto.",
    roleUpdated: "Ruolo aggiornato.",
    accessRevoked: "Accesso revocato.",
    invitationRevoked: "Invito revocato.",
    workspaceLeft: "Hai lasciato il workspace.",
    loadFailed: "Impossibile caricare collaboratori e workspace.",
    retry: "Riprova",
    invitationPendingHint: "L'invito non è ancora stato accettato.",
    ownerBilling: "Abbonamento e dati economici del workspace",
    activityTitle: "Registro attività",
    activityDescription: "Operazioni effettuate nel workspace dai collaboratori; vengono registrate solo le richieste API completate correttamente.",
    noActivity: "Nessuna attività dei collaboratori registrata.",
    assignedWork: "Attività assegnate", openTasks: "aperte", completedTasks: "completate",
    customPermissions: "Permessi personalizzati", customPermissionsHint: "Questa matrice sostituisce i permessi predefiniti del ruolo. Finanze ed esportazioni complete restano sempre riservate al proprietario.",
    savePermissions: "Salva permessi", resetPermissions: "Ripristina permessi del ruolo",
    customRead: "Lettura", customWrite: "Modifica",
    areas: { animals: "Anagrafiche", care: "Alimentazione, peso e mute", health: "Salute", tasks: "Attività e promemoria", reproduction: "Riproduzione", genetics: "Genetica", ecosystems: "Acquari e voliere", companion: "Cani e gatti", inventory: "Inventario", documents: "Documenti", imports: "Importazione", home: "Dashboard", calendar: "Calendario" }
  },
  en: {
    title: "Collaborators and workspaces",
    description: "Choose the workspace you are working in. Your account's invitations and members remain separate from any shared workspace.",
    activeTitle: "Active workspace",
    activeDescription: "This is the data context you are currently viewing and editing.",
    workingPersonal: "You are working in your personal workspace",
    workingShared: "You are working in",
    personalWorkspace: "Personal workspace",
    personalData: "Your own data and account settings.",
    selectedWorkspace: "Select workspace",
    switchWorkspace: "Switch to selected workspace",
    switching: "Switching workspace…",
    currentWorkspace: "Current workspace",
    activeRole: "Your role",
    workspaceOwnerPremiumRequired: "The workspace owner does not have active Premium. Shared data remains blocked; switch back to your personal workspace above or ask the owner to reactivate the plan.",
    sharedWorkspaces: "Workspaces you joined",
    noSharedWorkspaces: "You have not joined a shared workspace yet. You can accept an invitation received by email.",
    leaveWorkspace: "Leave workspace",
    categoryTitle: "Active categories",
    categoryHint: "Available modules depend on the categories configured by the workspace owner.",
    noCategories: "No categories configured",
    managePersonalTitle: "Manage your personal workspace",
    managePersonalDescription: "This section always concerns your personal workspace, even when you selected another owner's data above.",
    personalScopeNotice: "You are managing invitations and members for your personal workspace. You are not administering members of the shared workspace selected above.",
    premiumRequired: "Invitations and sharing require Premium on your personal account. Another owner's workspace plan does not enable invitations from your account.",
    billingCta: "Go to subscription",
    inviteTitle: "Invite someone",
    inviteDescription: "The invitation is emailed, remains valid for 7 days and grants access to your personal workspace.",
    collaboratorCapacity: "Reserved seats: {used}/{limit}. Pending invitations also use a seat.",
    collaboratorLimitReached: "All collaborator seats included in Premium are already reserved. Revoke a pending invitation or an existing collaborator before adding another.",
    email: "Email address",
    role: "Initial role",
    inviteSubmit: "Send invitation",
    inviting: "Sending…",
    inviteValidation: "Enter a valid email address and select an available role.",
    activeMembers: "Active collaborators",
    activeMembersDescription: "Change access levels or revoke access. Changes apply to subsequent requests.",
    noMembers: "No active collaborators",
    noMembersHint: "Accepted invitations will appear here.",
    roleLabel: "Role",
    joinedOn: "Access since",
    changeRole: "Change role",
    revoke: "Revoke access",
    pendingInvitations: "Pending invitations",
    noPending: "There are no pending invitations.",
    pending: "Pending",
    expires: "Expires",
    revokeInvitation: "Revoke invitation",
    permissions: "Permission matrix",
    permissionsDescription: "Summary of permissions enforced by the backend for workspace collaborators.",
    owner: "Owner",
    manage: "Read and edit",
    read: "Read only",
    none: "No access",
    ownerOnlyNote: "Workspace invitations, roles, configuration, billing, finances and full exports remain under the owner's control. The Subscription page in your account manages only your own personal subscription.",
    premiumStatus: "Premium required",
    roleChangeTitle: "Confirm role change",
    roleChangeHint: "You are about to change permissions for {name}.",
    fromRole: "Current role",
    toRole: "New role",
    roleChangeImpact: "The new permissions apply to subsequent requests. Financial records and full exports remain owner-only.",
    revokeTitle: "Confirm access revocation",
    revokeHint: "You are about to revoke {name} ({email}) from your personal workspace.",
    revokeImpact: "This person will no longer be able to view or edit your workspace data. Their active sessions will be detached from this workspace; their personal account will not be deleted.",
    invitationRevokeTitle: "Confirm invitation revocation",
    invitationRevokeHint: "You are about to revoke the invitation sent to {email}.",
    invitationRevokeImpact: "The link can no longer be used to join your workspace.",
    leaveTitle: "Confirm leaving workspace",
    leaveHint: "You are about to leave {name}'s workspace.",
    leaveImpact: "You will lose access to its shared data. Your account and personal workspace remain unchanged.",
    confirm: "Confirm",
    cancel: "Cancel",
    actionSuccess: "Changes saved.",
    inviteSuccess: "Invitation sent. The link is valid for 7 days.",
    inviteAccepted: "Invitation accepted. You can switch to the shared workspace in the section above.",
    roleUpdated: "Role updated.",
    accessRevoked: "Access revoked.",
    invitationRevoked: "Invitation revoked.",
    workspaceLeft: "You left the workspace.",
    loadFailed: "Could not load collaborators and workspaces.",
    retry: "Retry",
    invitationPendingHint: "The invitation has not been accepted yet.",
    ownerBilling: "Workspace subscription and financial records",
    activityTitle: "Activity log",
    activityDescription: "Actions performed in this workspace by collaborators; only API requests that complete successfully are logged.",
    noActivity: "No collaborator activity has been recorded.",
    assignedWork: "Assigned tasks", openTasks: "open", completedTasks: "completed",
    customPermissions: "Custom permissions", customPermissionsHint: "This matrix replaces the role defaults. Financial data and full exports always remain owner-only.",
    savePermissions: "Save permissions", resetPermissions: "Restore role defaults",
    customRead: "Read", customWrite: "Edit",
    areas: { animals: "Animal records", care: "Feeding, weights and sheds", health: "Health", tasks: "Tasks and reminders", reproduction: "Reproduction", genetics: "Genetics", ecosystems: "Aquariums and aviaries", companion: "Dogs and cats", inventory: "Inventory", documents: "Documents", imports: "Imports", home: "Dashboard", calendar: "Calendar" }
  }
} as const;

export function CollaboratorsPage({ locale, navigate }: { locale: Locale; navigate: (path: string) => void }) {
  const en = locale === "en";
  const c = copy[locale];
  const [data, setData] = useState<Data | null>(null);
  const [workspaceContext, setWorkspaceContext] = useState<WorkspaceContext | null>(null);
  const [selectedWorkspaceOwnerId, setSelectedWorkspaceOwnerId] = useState("personal");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const load = useCallback(async () => {
    const [result, context] = await Promise.all([
      api.get<Data>("/collaborators"),
      api.get<WorkspaceContext>("/collaborators/context"),
    ]);
    setData(result);
    setWorkspaceContext(context);
    setSelectedWorkspaceOwnerId(result.activeWorkspaceOwnerId ?? "personal");
  }, []);

  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("invite");
    if (token) {
      window.history.replaceState({}, "", window.location.pathname);
      setBusy(true);
      api.post("/collaborators/accept", { token })
        .then(async () => {
          if (!active) return;
          setMessage(c.inviteAccepted);
          await load();
        })
        .catch(async (reason) => {
          if (!active) return;
          setError(errorMessage(reason, locale, c.loadFailed));
          await load().catch(() => undefined);
        })
        .finally(() => { if (active) setBusy(false); });
    } else {
      load().catch((reason) => {
        if (active) setError(errorMessage(reason, locale, c.loadFailed));
      });
    }
    return () => { active = false; };
  }, [load, locale, c.inviteAccepted, c.loadFailed]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!emailPattern.test(normalizedEmail) || !roleOptions.includes(role) || !data?.premiumEnabled) {
      setError(c.inviteValidation);
      return;
    }
    if (data.collaboratorLimit !== null && data.collaboratorSlotsUsed >= data.collaboratorLimit) {
      setError(c.collaboratorLimitReached);
      return;
    }
    setBusy(true);
    try {
      await api.post("/collaborators/invitations", { email: normalizedEmail, role });
      setEmail("");
      setMessage(c.inviteSuccess);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, locale, c.loadFailed));
    } finally {
      setBusy(false);
    }
  }

  async function switchWorkspace() {
    const ownerUserId = selectedWorkspaceOwnerId === "personal" ? null : selectedWorkspaceOwnerId;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.post("/collaborators/active-workspace", { ownerUserId });
      window.location.assign("/today");
    } catch (reason) {
      setError(errorMessage(reason, locale, c.loadFailed));
      setBusy(false);
    }
  }

  async function confirmAction() {
    if (!pendingAction) return;
    const action = pendingAction;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (action.type === "role") {
        await api.patch("/collaborators/" + action.collaborator.id, { role: action.nextRole });
        setMessage(c.roleUpdated);
      } else if (action.type === "revoke") {
        await api.delete("/collaborators/" + action.collaborator.id);
        setMessage(c.accessRevoked);
      } else if (action.type === "revokeInvitation") {
        await api.delete("/collaborators/invitations/" + action.invitation.id);
        setMessage(c.invitationRevoked);
      } else {
        await api.post("/collaborators/leave", { ownerUserId: action.workspace.ownerUserId });
        if (action.workspace.active) {
          window.location.assign("/today");
          return;
        }
        setMessage(c.workspaceLeft);
      }
      setPendingAction(null);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, locale, c.loadFailed));
    } finally {
      setBusy(false);
    }
  }

  if (!data || !workspaceContext) {
    return <div className="page-stack collaborators-page">
      <PageHeader eyebrow="Workspace" title={c.title} description={c.description} />
      {error ? <Alert tone="danger">{error}</Alert> : <LoadingState />}
      <Button variant="secondary" onClick={() => void load()}>{c.retry}</Button>
    </div>;
  }

  const activeWorkspace = data.workspaces.find((workspace) => workspace.ownerUserId === data.activeWorkspaceOwnerId) ?? null;
  const activeWorkspaceName = workspaceContext.isPersonalWorkspace
    ? workspaceContext.ownerName
    : activeWorkspace?.owner.displayName ?? workspaceContext.ownerName;
  const selectedIsCurrent = selectedWorkspaceOwnerId === (data.activeWorkspaceOwnerId ?? "personal");
  const categoryLabels: Record<string, string> = {
    reptiles: en ? "Reptiles" : "Rettili",
    fish: en ? "Fish" : "Pesci",
    birds: en ? "Birds" : "Uccelli",
    dogs_cats: en ? "Dogs & cats" : "Cani e gatti",
  };
  const roles: Array<{ key: Exclude<keyof PermissionRow, "area">; label: string }> = [
    { key: "owner", label: c.owner },
    { key: "admin", label: roleNames.admin[locale] },
    { key: "operator", label: roleNames.operator[locale] },
    { key: "breeding", label: roleNames.breeding[locale] },
    { key: "viewer", label: roleNames.viewer[locale] },
  ];

  const pendingActionTitle = pendingAction?.type === "role" ? c.roleChangeTitle
    : pendingAction?.type === "revoke" ? c.revokeTitle
      : pendingAction?.type === "revokeInvitation" ? c.invitationRevokeTitle
        : c.leaveTitle;

  return <div className="page-stack collaborators-page">
    <PageHeader eyebrow="Workspace" title={c.title} description={c.description} />
    {error && <Alert tone="danger">{error}</Alert>}
    {message && <Alert tone="success">{message}</Alert>}

    <section className="collaborators-section">
      <Panel>
        <PanelHeader title={c.activeTitle} description={c.activeDescription} />
        <div className="workspace-current-card">
          <div className="workspace-current-mark"><span aria-hidden="true">⌂</span></div>
          <div className="workspace-current-copy">
            <span className="eyebrow">{c.currentWorkspace}</span>
            <h3>{workspaceContext.isPersonalWorkspace ? c.workingPersonal : <>{c.workingShared} {activeWorkspaceName}</>}</h3>
            {!workspaceContext.isPersonalWorkspace && activeWorkspace && <p>{activeWorkspace.owner.email}</p>}
          </div>
          <Badge tone={workspaceContext.isPersonalWorkspace ? "success" : "info"}>
            {workspaceContext.isPersonalWorkspace ? c.personalWorkspace : roleNames[workspaceContext.role ?? "viewer"][locale]}
          </Badge>
        </div>

        {!workspaceContext.isPersonalWorkspace && !workspaceContext.workspacePremiumEnabled && (
          <Alert tone="warning">{c.workspaceOwnerPremiumRequired}</Alert>
        )}

        <div className="workspace-switch-controls">
          <Field label={c.selectedWorkspace}>
            <Select value={selectedWorkspaceOwnerId} onChange={(event) => setSelectedWorkspaceOwnerId(event.target.value)} disabled={busy}>
              <option value="personal">{c.personalWorkspace}</option>
              {data.workspaces.map((workspace) => (
                <option key={workspace.ownerUserId} value={workspace.ownerUserId}>
                  {workspace.owner.displayName} · {workspace.owner.email} ({roleNames[workspace.role][locale]})
                </option>
              ))}
            </Select>
          </Field>
          <Button
            onClick={() => void switchWorkspace()}
            disabled={busy || selectedIsCurrent || (selectedWorkspaceOwnerId !== "personal" && !data.workspaces.some((workspace) => workspace.ownerUserId === selectedWorkspaceOwnerId))}
          >
            {busy ? c.switching : c.switchWorkspace}
          </Button>
        </div>

        {data.workspaces.length > 0 ? (
          <div className="workspace-membership-list">
            <h3>{c.sharedWorkspaces}</h3>
            {data.workspaces.map((workspace) => (
              <article className="workspace-membership-card" key={workspace.ownerUserId}>
                <div>
                  <strong>{workspace.owner.displayName}</strong>
                  <span>{workspace.owner.email}</span>
                </div>
                <Badge tone={workspace.active ? "success" : "neutral"}>{roleNames[workspace.role][locale]}</Badge>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPendingAction({ type: "leave", workspace })}>
                  {c.leaveWorkspace}
                </Button>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted-note workspace-membership-empty">{c.noSharedWorkspaces}</p>
        )}

        <div className="workspace-category-summary">
          <div>
            <strong>{c.categoryTitle}</strong>
            <p>{c.categoryHint}</p>
          </div>
          <div className="workspace-category-chips">
            {workspaceContext.categories.length
              ? workspaceContext.categories.map((category) => <Badge key={category} tone="neutral">{categoryLabels[category] ?? category}</Badge>)
              : <span className="muted-note">{c.noCategories}</span>}
          </div>
        </div>
      </Panel>
    </section>

    <section className="collaborators-section">
      <div className="collaborators-section-heading">
        <div>
          <span className="eyebrow">{c.personalWorkspace}</span>
          <h2>{c.managePersonalTitle}</h2>
          <p>{c.managePersonalDescription}</p>
        </div>
      </div>
      <Alert tone="info">{c.personalScopeNotice}</Alert>

      <Panel>
        <PanelHeader title={c.inviteTitle} description={c.inviteDescription} />
        <p className="muted-note">{data.collaboratorLimit === null
          ? (locale === "it" ? "Posti collaboratore illimitati per l'amministratore piattaforma." : "Unlimited collaborator seats for platform administrators.")
          : c.collaboratorCapacity.replace("{used}", String(data.collaboratorSlotsUsed)).replace("{limit}", String(data.collaboratorLimit))}</p>
        {!data.premiumEnabled ? (
          <Alert tone="warning">
            <span>{c.premiumRequired}</span>
            <Button size="sm" variant="secondary" onClick={() => navigate("/billing")}>{c.billingCta}</Button>
          </Alert>
        ) : data.collaboratorLimit !== null && data.collaboratorSlotsUsed >= data.collaboratorLimit ? (
          <Alert tone="warning">{c.collaboratorLimitReached}</Alert>
        ) : (
          <form className="collaborator-invite-form" onSubmit={(event) => void invite(event)}>
            <Field label={c.email} required>
              <input
                className="control"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="nome@esempio.it"
              />
            </Field>
            <Field label={c.role}>
              <Select value={role} onChange={(event) => setRole(event.target.value as Role)} disabled={busy}>
                {roleOptions.map((item) => <option key={item} value={item}>{roleNames[item][locale]}</option>)}
              </Select>
            </Field>
            <div className="collaborator-invite-submit">
              <p>{roleDescription(role, locale)}</p>
              <Button type="submit" disabled={busy || !email.trim()}>{busy ? c.inviting : c.inviteSubmit}</Button>
            </div>
          </form>
        )}
      </Panel>

      <Panel>
        <PanelHeader title={c.activeMembers} description={c.activeMembersDescription} />
        {data.collaborators.length === 0 ? (
          <EmptyState title={c.noMembers} description={c.noMembersHint} />
        ) : (
          <div className="collaborator-cards">
            {data.collaborators.map((item) => (
              <article className="collaborator-card" key={item.id}>
                <div className="collaborator-card-identity">
                  <span className="collaborator-avatar">{item.user.displayName.trim().slice(0, 1).toUpperCase() || "?"}</span>
                  <div className="collaborator-identity">
                    <strong>{item.user.displayName}</strong>
                    <span>{item.user.email}</span>
                    <small>{c.joinedOn} {new Date(item.createdAt).toLocaleDateString(locale)}</small>
                  </div>
                </div>
                <div className="collaborator-workload">
                  <strong>{c.assignedWork}</strong>
                  <span>{taskCountFor(data.taskCounts, item.user.id, "open")} {c.openTasks}</span>
                  <span>{taskCountFor(data.taskCounts, item.user.id, "completed")} {c.completedTasks}</span>
                </div>
                <CollaboratorPermissionEditor collaborator={item} locale={locale} onSaved={load} labels={c} />
                <div className="collaborator-card-actions">
                  <Field label={c.roleLabel}>
                    <Select
                      value={item.role}
                      disabled={busy}
                      onChange={(event) => {
                        const nextRole = event.target.value as Role;
                        if (roleOptions.includes(nextRole) && nextRole !== item.role) {
                          setPendingAction({ type: "role", collaborator: item, nextRole });
                        }
                      }}
                    >
                      {roleOptions.map((value) => <option key={value} value={value}>{roleNames[value][locale]}</option>)}
                    </Select>
                  </Field>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => setPendingAction({ type: "revoke", collaborator: item })}>{c.revoke}</Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader title={c.activityTitle} description={c.activityDescription} />
        {data.activity.length === 0 ? <EmptyState title={c.noActivity} /> : (
          <div className="collaboration-activity-list">
            {data.activity.map((event) => {
              const metadata = event.metadata ?? {};
              const path = typeof metadata.path === "string" ? metadata.path : "";
              const method = typeof metadata.method === "string" ? metadata.method : "";
              const animalIds = Array.isArray(metadata.animalIds) ? metadata.animalIds.length : 0;
              return <article className="collaboration-activity-row" key={event.id}>
                <div><strong>{activityDescription(path, method, locale)}</strong><span>{event.actor?.displayName ?? (locale === "it" ? "Utente non disponibile" : "Unknown user")}</span></div>
                <small>{event.animals.length ? event.animals.map((animal) => animal.name).join(", ") : (animalIds > 0 ? animalIds + " " + (locale === "it" ? "animali" : "animals") : path)}</small>
                <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString(locale === "it" ? "it-IT" : "en-GB")}</time>
              </article>;
            })}
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader title={c.pendingInvitations} />
        {data.invitations.length === 0 ? (
          <p className="muted-note">{c.noPending}</p>
        ) : (
          <div className="pending-invitation-list">
            {data.invitations.map((item) => (
              <article className="pending-invitation-card" key={item.id}>
                <div className="pending-invitation-main">
                  <strong>{item.email}</strong>
                  <div className="pending-invitation-meta">
                    <Badge tone="warning">{c.pending}</Badge>
                    <span>{roleNames[item.role][locale]}</span>
                    <span>{c.expires} {new Date(item.expiresAt).toLocaleDateString(locale)}</span>
                  </div>
                  <small>{c.invitationPendingHint}</small>
                </div>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPendingAction({ type: "revokeInvitation", invitation: item })}>{c.revokeInvitation}</Button>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </section>

    <Panel className="collaborator-permissions-panel">
      <PanelHeader title={c.permissions} description={c.permissionsDescription} />
      <div className="permission-matrix-legend">
        <span><i className="permission-dot permission-dot-manage" />{c.manage}</span>
        <span><i className="permission-dot permission-dot-read" />{c.read}</span>
        <span><i className="permission-dot permission-dot-none" />{c.none}</span>
      </div>
      <div className="permission-groups">
        {permissionRows.map((group, index) => (
          <details className="permission-group" key={group.title.it} open={index === 0}>
            <summary>{group.title[locale]}<span>{group.rows(en).length} {en ? "area" : "area"}</span></summary>
            {group.rows(en).map((row) => (
              <div className="permission-matrix-row" key={row.area}>
                <strong className="permission-area">{row.area}</strong>
                <div className="permission-role-grid">
                  {roles.map((entry) => (
                    <div className="permission-role-cell" key={entry.key}>
                      <span>{entry.label}</span>
                      <Badge tone={row[entry.key] === "manage" ? "success" : row[entry.key] === "read" ? "neutral" : "warning"}>
                        {row[entry.key] === "manage" ? c.manage : row[entry.key] === "read" ? c.read : c.none}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </details>
        ))}
      </div>
      <p className="muted-note collaborator-owner-only-note">{c.ownerOnlyNote}</p>
    </Panel>

    {pendingAction && (
      <Modal title={pendingActionTitle} onClose={() => { if (!busy) setPendingAction(null); }}>
        <div className="collaborator-confirmation">
          {pendingAction.type === "role" ? (
            <>
              <p>{c.roleChangeHint.replace("{name}", pendingAction.collaborator.user.displayName)}</p>
              <div className="collaborator-role-change-summary">
                <div><span>{c.fromRole}</span><strong>{roleNames[pendingAction.collaborator.role][locale]}</strong></div>
                <div><span>{c.toRole}</span><strong>{roleNames[pendingAction.nextRole][locale]}</strong></div>
              </div>
              <p>{c.roleChangeImpact}</p>
            </>
          ) : pendingAction.type === "revoke" ? (
            <>
              <p>{c.revokeHint.replace("{name}", pendingAction.collaborator.user.displayName).replace("{email}", pendingAction.collaborator.user.email)}</p>
              <p>{c.revokeImpact}</p>
            </>
          ) : pendingAction.type === "revokeInvitation" ? (
            <>
              <p>{c.invitationRevokeHint.replace("{email}", pendingAction.invitation.email)}</p>
              <p>{c.invitationRevokeImpact}</p>
            </>
          ) : (
            <>
              <p>{c.leaveHint.replace("{name}", pendingAction.workspace.owner.displayName)}</p>
              <p>{c.leaveImpact}</p>
            </>
          )}
        </div>
        <div className="modal-actions">
          <Button variant="secondary" onClick={() => setPendingAction(null)} disabled={busy}>{c.cancel}</Button>
          <Button
            variant={pendingAction.type === "role" ? "primary" : "danger"}
            onClick={() => void confirmAction()}
            disabled={busy}
          >
            {busy ? c.inviting : c.confirm}
          </Button>
        </div>
      </Modal>
    )}
  </div>;
}

function roleDescription(role: Role, locale: Locale): string {
  const descriptions: Record<Role, { it: string; en: string }> = {
    admin: {
      it: "Gestisce tutte le aree operative. Non può accedere a finanze ed esportazioni complete né gestire l'abbonamento.",
      en: "Manages all operational areas. Cannot access finance or full exports, or manage the subscription."
    },
    operator: {
      it: "Modifica anagrafiche, alimentazioni, pesi, mute, salute e attività; consulta le altre aree operative.",
      en: "Edits animal records, feeding, weights, sheds, health and tasks; can view other operational areas."
    },
    breeding: {
      it: "Modifica riproduzione e genetica; consulta le altre aree senza modificarle.",
      en: "Edits breeding and genetics; can view other areas but cannot modify them."
    },
    viewer: {
      it: "Può consultare i dati del workspace senza modificarli.",
      en: "Can view workspace data but cannot make changes."
    }
  };
  return descriptions[role][locale];
}

function errorMessage(reason: unknown, locale: Locale, fallback: string): string {
  if (!(reason instanceof ApiError)) return reason instanceof Error ? reason.message : fallback;
  const messages: Record<string, { it: string; en: string }> = {
    PREMIUM_REQUIRED: {
      it: "È necessario un abbonamento Premium attivo sul workspace del proprietario.",
      en: "An active Premium subscription is required on the workspace owner's account."
    },
    SELF_INVITATION_NOT_ALLOWED: {
      it: "Non puoi invitare il tuo stesso indirizzo email.",
      en: "You cannot invite your own email address."
    },
    COLLABORATOR_ALREADY_ACTIVE: {
      it: "Questo account è già un collaboratore attivo.",
      en: "This account is already an active collaborator."
    },
    COLLABORATOR_LIMIT_REACHED: {
      it: "Hai raggiunto il limite di 2 collaboratori Premium. Revoca un invito o un accesso prima di aggiungerne un altro.",
      en: "You have reached the 2-collaborator Premium limit. Revoke an invitation or an existing membership before adding another."
    },
    INVITATION_ALREADY_PENDING: {
      it: "Esiste già un invito in attesa per questo indirizzo.",
      en: "An invitation is already pending for this address."
    },
    INVITATION_EMAIL_FAILED: {
      it: "L'email non è stata consegnata e l'invito è stato annullato. Riprova.",
      en: "The email could not be delivered and the invitation was canceled. Try again."
    },
    WORKSPACE_ACCESS_REVOKED: {
      it: "L'accesso al workspace è stato revocato. Torna al workspace personale.",
      en: "Access to this workspace was revoked. Switch back to your personal workspace."
    },
    WORKSPACE_PERMISSION_DENIED: {
      it: "Il tuo ruolo non consente questa operazione.",
      en: "Your role does not allow this action."
    }
  };
  return messages[reason.code]?.[locale] ?? (reason.message || fallback);
}


const permissionAreas: Array<{ key: string; readOnly?: boolean }> = [
  { key: "animals" }, { key: "care" }, { key: "health" }, { key: "tasks" },
  { key: "reproduction" }, { key: "genetics" }, { key: "ecosystems" },
  { key: "companion" }, { key: "inventory" }, { key: "documents" }, { key: "imports" },
  { key: "home", readOnly: true }, { key: "calendar", readOnly: true },
];

function defaultPermissions(role: Role): string[] {
  const values = permissionAreas.map((area) => area.key + ":read");
  const writable = role === "admin"
    ? permissionAreas.filter((area) => !area.readOnly).map((area) => area.key)
    : role === "operator"
      ? ["animals", "care", "health", "tasks", "ecosystems", "companion"]
      : role === "breeding" ? ["reproduction", "genetics"] : [];
  return [...values, ...writable.map((area) => area + ":write")];
}

function taskCountFor(counts: TaskCount[], userId: string, status: string): number {
  return counts.filter((item) => item.assignedToUserId === userId && item.status === status).reduce((sum, item) => sum + item.count, 0);
}

function activityDescription(path: string, method: string, locale: Locale): string {
  const en = locale === "en";
  if (path.includes("feeding")) return en ? "Feeding record updated" : "Registrata o modificata un'alimentazione";
  if (path.includes("weights")) return en ? "Weight record updated" : "Registrata o modificata una pesata";
  if (path.includes("sheds")) return en ? "Shedding record updated" : "Registrata o modificata una muta";
  if (path.includes("health-records") || path.includes("aquarium-treatments") || path.includes("companion-care") || path.includes("quarantines")) return en ? "Treatment or health record updated" : "Aggiornato un trattamento o una scheda sanitaria";
  if (path.includes("tasks") || path.includes("reminder-rules")) return en ? "Task or reminder updated" : "Aggiornata un'attività o un promemoria";
  if (path.includes("reproduction") || path.includes("clutches") || path.includes("eggs")) return en ? "Reproduction data updated" : "Aggiornati i dati di riproduzione";
  if (path.includes("/animals")) return en ? "Animal profile updated" : "Aggiornata una scheda animale";
  return (method === "POST" ? (en ? "Created" : "Creato") : method === "DELETE" ? (en ? "Deleted" : "Eliminato") : (en ? "Updated" : "Aggiornato")) + (en ? " workspace data" : " un dato del workspace");
}

function CollaboratorPermissionEditor({ collaborator, locale, onSaved, labels }: {
  collaborator: Collaborator;
  locale: Locale;
  onSaved: () => Promise<void>;
  labels: typeof copy.it | typeof copy.en;
}) {
  const [draft, setDraft] = useState<string[]>(collaborator.permissions ?? defaultPermissions(collaborator.role));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setDraft(collaborator.permissions ?? defaultPermissions(collaborator.role));
  }, [collaborator.id, collaborator.role, JSON.stringify(collaborator.permissions)]);

  function togglePermission(key: string, checked: boolean) {
    setDraft((current) => {
      const next = new Set(current);
      const separator = key.indexOf(":");
      const area = key.slice(0, separator);
      const action = key.slice(separator + 1);
      if (checked) next.add(key); else next.delete(key);
      if (action === "write" && checked) next.add(area + ":read");
      if (action === "read" && !checked) next.delete(area + ":write");
      return [...next].sort();
    });
  }

  async function save(permissions: string[] | null) {
    setBusy(true);
    setError("");
    try {
      await api.patch("/collaborators/" + collaborator.id, { permissions });
      await onSaved();
    } catch (reason) {
      setError(errorMessage(reason, locale, labels.loadFailed));
    } finally { setBusy(false); }
  }

  return <details className="collaborator-permission-editor">
    <summary>{labels.customPermissions}</summary>
    <p>{labels.customPermissionsHint}</p>
    <div className="collaborator-permission-grid">
      {permissionAreas.map((area) => (
        <div className="collaborator-permission-row" key={area.key}>
          <strong>{labels.areas[area.key as keyof typeof labels.areas]}</strong>
          <label><input type="checkbox" checked={draft.includes(area.key + ":read") || draft.includes(area.key + ":write")} onChange={(event) => togglePermission(area.key + ":read", event.target.checked)} />{labels.customRead}</label>
          <label><input type="checkbox" checked={draft.includes(area.key + ":write")} disabled={area.readOnly} onChange={(event) => togglePermission(area.key + ":write", event.target.checked)} />{labels.customWrite}</label>
        </div>
      ))}
    </div>
    {error && <Alert tone="danger">{error}</Alert>}
    <div className="inline-actions">
      <Button size="sm" onClick={() => void save(draft)} disabled={busy}>{busy ? labels.inviting : labels.savePermissions}</Button>
      <Button size="sm" variant="secondary" onClick={() => { setDraft(defaultPermissions(collaborator.role)); void save(null); }} disabled={busy}>{labels.resetPermissions}</Button>
    </div>
  </details>;
}
