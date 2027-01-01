import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AnimalDto } from "@vivarqo/contracts/animals";
import type { DocumentDto } from "@vivarqo/contracts/inventory";
import type { ReproductionCycleSummaryDto } from "@vivarqo/contracts/reproduction";
import type { TaskDto } from "@vivarqo/contracts/operations";
import { api } from "../lib/api";
import { Button, Icon, IconButton, Input, LoadingState, Modal } from "../components/ui";
import { getString, queryString } from "../lib/domain";
import type { Locale } from "../lib/domain";
import { translate } from "../lib/i18n";
import { OnboardingTour } from "../components/OnboardingTour";
import { openCookiePreferences } from "../lib/cookieConsent";
import { getMobileNavigationItems } from "../lib/mobile-navigation";
import "./AppShell.css";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isPwaInstalled(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = "standalone" in navigator
    && Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return standalone || iosStandalone;
}
type User = { displayName: string; email: string; locale: Locale; isPlatformAdmin?: boolean };
type TutorialStatus = "not_started" | "in_progress" | "interrupted" | "skipped" | "completed";
type TutorialAction = "start" | "progress" | "interrupt" | "skip" | "complete";

const CURRENT_TUTORIAL_VERSION = 2;
type TutorialState = {
  status: TutorialStatus;
  step: number;
  version: number;
  startedAt: string | null;
  completedAt: string | null;
  skippedAt: string | null;
  interruptedAt: string | null;
};
type NavItem = { path: string; label: string; icon: string; readOnly?: boolean };
type WorkspaceContext = { isPersonalWorkspace: boolean; ownerName: string; role: string | null; permissions: string[] | null };
type NavGroup = { title: string; items: NavItem[]; resourceItems?: NavItem[] };
type GlobalSearchResult = { id: string; title: string; subtitle: string; group: string; path: string };

const roleWriteAreas: Record<string, string[]> = {
  admin: ["animals", "care", "health", "tasks", "reproduction", "genetics", "ecosystems", "companion", "inventory", "documents", "imports"],
  operator: ["animals", "care", "health", "tasks", "ecosystems", "companion"],
  breeding: ["reproduction", "genetics"],
  viewer: [],
};

function requiredWorkspaceAreas(path: string): string[] | "owner-only" | null {
  const starts = (prefix: string) => path === prefix || path.startsWith(prefix + "/");
  if (starts("/finance") || starts("/exports")) return "owner-only";
  if (starts("/spaces")) return ["animals"];
  if (starts("/genetics") || starts("/genetic-traits") ||
      /^\/animals\/[^/]+\/(?:genetic-traits|genetic-history|pedigree|inbreeding)$/.test(path)) return ["genetics"];
  if ([
    "/species-breeding-profiles", "/reproduction", "/reproduction-cycles", "/reproduction-pairs",
    "/reproduction-statistics", "/reproductive-events", "/incubators", "/incubation-logs",
    "/clutches", "/eggs", "/offspring-batches", "/bird-breeding-pairs",
    "/companion-reproductions", "/companion-litters", "/companion-litter-puppies",
    "/companion-reproduction",
  ].some(starts)) return ["reproduction"];
  if (/^\/animals\/[^/]+\/(?:dossier|history)$/.test(path)) {
    return ["animals", "care", "health", "reproduction", "genetics", "documents"];
  }
  if (/^\/animals\/[^/]+\/health-records$/.test(path) || starts("/health-records")) return ["health"];
  if (/^\/animals\/[^/]+\/(?:weights|sheds|notes|feeding-summary|measurements|weight-growth)$/.test(path) ||
      ["/care-records", "/feeding-sessions", "/feeding-entries", "/feeding", "/weights", "/sheds", "/animal-notes"].some(starts)) return ["care"];
  if (/^\/animals\/[^/]+$/.test(path) || [ "/animals", "/animal-productivity" ].some(starts)) return ["animals"];
  if ([ "/tasks", "/reminder-rules" ].some(starts)) return ["tasks"];
  if (starts("/home") || starts("/today")) return ["home"];
  if (starts("/calendar")) return ["calendar"];
  if ([ "/aquariums", "/aviaries", "/birds", "/aviary-maintenance", "/quarantines", "/aquarium-treatments" ].some(starts)) return ["ecosystems"];
  if (starts("/companion-care")) return ["companion"];
  if (starts("/inventory")) return ["inventory"];
  if ([ "/documents", "/document-deletions" ].some(starts)) return ["documents"];
  if (starts("/imports")) return ["imports"];
  return null;
}

function canReadWorkspaceArea(area: string, context: WorkspaceContext | null): boolean {
  if (!context) return false;
  if (context.isPersonalWorkspace) return true;
  if (area === "finance" || area === "exports") return false;
  if (context.permissions !== null) {
    return context.permissions.includes(area + ":read") || context.permissions.includes(area + ":write");
  }
  // With role defaults, every collaborator can read workspace data. Roles differ
  // on write access; the backend remains the authority for each mutation.
  return ["admin", "operator", "breeding", "viewer"].includes(context.role ?? "");
}

function canWriteWorkspaceArea(area: string, context: WorkspaceContext | null): boolean {
  if (!context) return false;
  if (context.isPersonalWorkspace) return true;
  if (context.permissions !== null) return context.permissions.includes(area + ":write");
  return (roleWriteAreas[context.role ?? ""] ?? []).includes(area);
}

function filterNavigationItem(item: NavItem, context: WorkspaceContext | null): NavItem | null {
  const sharedWorkspace = !context || !context.isPersonalWorkspace;
  const required = requiredWorkspaceAreas(item.path);
  if (required === "owner-only") return context?.isPersonalWorkspace ? item : null;
  if (!context && required) return null;
  if (!sharedWorkspace) return item;
  if (!required) return item;
  if (required.some((area) => !canReadWorkspaceArea(area, context))) return null;
  return required.length === 1
    ? { ...item, readOnly: !canWriteWorkspaceArea(required[0]!, context) }
    : { ...item, readOnly: true };
}

function groupsForCategories(categories: string[], context: WorkspaceContext | null, isPlatformAdmin = false): NavGroup[] {
  const has = (category: string) => categories.includes(category);
  const sharedWorkspace = !context || !context.isPersonalWorkspace;
  const filterItems = (items: NavItem[]) => items
    .map((item) => filterNavigationItem(item, context))
    .filter((item): item is NavItem => item !== null);
  const animalItems = filterItems([
    { path: "/animals", label: "navAnimals", icon: "snake" },
    { path: "/feeding", label: "navFeeding", icon: "feed" },
    ...(has("reptiles") ? [
      { path: "/spaces", label: "navSpaces", icon: "layout-grid" },
      { path: "/reproduction", label: "navBreeding", icon: "egg" },
      { path: "/genetics", label: "navGenetics", icon: "grid" },
    ] : []),
    ...(has("fish") ? [{ path: "/aquariums", label: "navAquariums", icon: "box" }] : []),
    ...(has("birds") ? [{ path: "/aviaries", label: "navAviaries", icon: "leaf" }] : []),
    ...(has("dogs_cats") ? [
      { path: "/companion-care", label: "navCompanionCare", icon: "checkCircle" },
      { path: "/companion-reproduction", label: "navBreeding", icon: "repeat" },
    ] : []),
  ]);
  const groups: NavGroup[] = [
    { title: "navWorkspace", items: filterItems([
      { path: "/today", label: "navToday", icon: "home" },
      { path: "/calendar", label: "navCalendar", icon: "calendar" },
      { path: "/tasks", label: "navTasks", icon: "check" },
    ]) },
    { title: "navAnimals", items: animalItems },
    { title: "navManagement", items: filterItems([
      { path: "/qr-templates", label: "navQrTemplates", icon: "qr-code" },
      { path: "/inventory", label: "navInventory", icon: "archive" },
      { path: "/documents", label: "navDocuments", icon: "file" },
      { path: "/finance", label: "navFinance", icon: "wallet" },
    ]), resourceItems: filterItems([
      { path: "/imports", label: "navImports", icon: "upload" },
      { path: "/exports", label: "navExports", icon: "download" },
    ]) },
    { title: "navAccount", items: [
      { path: "/help", label: "navHelp", icon: "help" },
      { path: "/notifications", label: "navNotifications", icon: "bell" },
      { path: "/billing", label: "navBilling", icon: "link" },
      ...(!sharedWorkspace ? [{ path: "/settings/categories", label: "navCategories", icon: "sliders" }] : []),
      { path: "/settings", label: "navSettings", icon: "settings" },
    ] },
  ];
  if (isPlatformAdmin) {
    groups.push({
      title: "navAdmin",
      items: [{ path: "/admin/users", label: "navPlatformAdmin", icon: "shield" }],
    });
  }
  return groups.filter((group) => group.items.length > 0 || (group.resourceItems?.length ?? 0) > 0);
}

const routeTitles: Record<string, string> = {
  "/today": "navToday", "/calendar": "navCalendar", "/tasks": "navTasks",
  "/animals": "navAnimals", "/spaces": "navSpaces", "/feeding": "navFeeding", "/reproduction": "navBreeding",
  "/aquariums": "navAquariums", "/aviaries": "navAviaries", "/companion-care": "navCompanionCare", "/companion-reproduction": "navBreeding",
  "/reproduction-cycles": "navBreeding", "/clutches": "navBreeding", "/genetics": "navGenetics",
  "/inventory": "navInventory", "/documents": "navDocuments", "/finance": "navFinance",
  "/notifications": "navNotifications", "/imports": "navImports", "/exports": "navExports",
  "/billing": "navBilling", "/qr-templates": "navQrTemplates", "/settings/categories": "navCategories", "/settings": "navSettings", "/admin/users": "navPlatformAdmin", "/admin/privacy-requests": "navPrivacyRequests", "/help": "navHelp"
};

export function AppShell({ children, path, user, locale, onNavigate, onLocaleChange, onSignOut, unreadCount = 0 }: {
  children: ReactNode; path: string; user: User; locale: Locale;
  onNavigate: (path: string) => void; onLocaleChange: (locale: Locale) => void;
  onSignOut: () => void; unreadCount?: number;
}) {
  const [animalCategories, setAnimalCategories] = useState<string[]>([]);
  const [categoriesReady, setCategoriesReady] = useState(false);
  const tourDecisionMade = useRef(false);
  const [activeWorkspaceContext, setActiveWorkspaceContext] = useState<WorkspaceContext | null>(null);
  const [workspaceContextFailed, setWorkspaceContextFailed] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([]);
  const [recentSearchResults, setRecentSearchResults] = useState<GlobalSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchRetry, setSearchRetry] = useState(0);
  const [showTour, setShowTour] = useState(false);
  const [tutorialState, setTutorialState] = useState<TutorialState | null>(null);
  const tutorialWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [appInstalled, setAppInstalled] = useState(isPwaInstalled);
  const [iosDevice, setIosDevice] = useState(false);
  const mobileMenuReturnFocusRef = useRef<HTMLElement | null>(null);
  const route = path.split("?")[0] || "/today";
  const t = (key: string) => translate(locale, key);

  function persistTutorialAction(action: TutorialAction, step?: number): Promise<TutorialState> {
    const operation = tutorialWriteQueue.current.then(async () => {
      const result = await api.post<TutorialState>("/onboarding/tutorial", {
        action,
        ...(step === undefined ? {} : { step }),
      });
      setTutorialState(result);
      return result;
    });
    // Serialize writes so a delayed "next" request cannot overwrite a later
    // "interrupt" or "complete" action.
    tutorialWriteQueue.current = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async function openTutorial() {
    try {
      await persistTutorialAction("start");
    } catch {
      // Keep the guide available during a temporary API failure. The server
      // state remains authoritative and will be synchronized on the next visit.
    }
    setShowTour(true);
  }

  function closeTutorial(action: Exclude<TutorialAction, "start" | "progress">, step: number) {
    setShowTour(false);
    void persistTutorialAction(action, step).catch(() => {
      // Closing the guide must never block normal navigation. A later manual
      // reopen always reads the persisted position from the API.
    });
  }

  useEffect(() => {
    let active = true;
    setCategoriesReady(false);
    api.get<{ categories: string[]; isPersonalWorkspace: boolean; ownerName: string; role: string | null; permissions: string[] | null }>("/collaborators/context")
      .then((configuration) => {
        if (!active) return;
        setAnimalCategories(configuration.categories);
        setActiveWorkspaceContext({
          isPersonalWorkspace: configuration.isPersonalWorkspace,
          ownerName: configuration.ownerName,
          role: configuration.role,
          permissions: Array.isArray(configuration.permissions) ? configuration.permissions : null,
        });
        setWorkspaceContextFailed(false);
        setCategoriesReady(true);
      })
      .catch(() => {
        if (!active) return;
        setAnimalCategories([]);
        setActiveWorkspaceContext(null);
        setWorkspaceContextFailed(true);
        setCategoriesReady(true);
      });
    return () => { active = false; };
  }, [route]);

  useEffect(() => {
    if (!categoriesReady || animalCategories.length === 0 || tourDecisionMade.current) return;
    let active = true;

    void (async () => {
      try {
        const current = await api.get<TutorialState>("/onboarding/tutorial");
        if (!active) return;
        setTutorialState(current);

        // Open new/in-progress tours and automatically show users a newer guide version.
        // A version upgrade must also reach accounts that previously skipped or completed the tour.
        if (current.version < CURRENT_TUTORIAL_VERSION ||
            current.status === "not_started" || current.status === "in_progress" || current.status === "interrupted") {
          const started = await api.post<TutorialState>("/onboarding/tutorial", { action: "start" });
          if (!active) return;
          setTutorialState(started);
          setShowTour(true);
        }

        // Mark the decision only after this effect instance has completed its
        // server round-trip. React StrictMode runs setup -> cleanup -> setup
        // in development/test: setting the ref before the await would let the
        // abandoned first setup block the live second setup from opening the tour.
        tourDecisionMade.current = true;
      } catch {
        // The rest of the application remains usable if onboarding state is
        // temporarily unavailable. A later route/context refresh can retry.
      }
    })();

    return () => { active = false; };
  }, [categoriesReady, animalCategories]);

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const syncInstalledState = () => {
      const installed = displayMode.matches
        || ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
      if (!installed) return;
      setAppInstalled(true);
      setInstallPrompt(null);
      setInstallHelpOpen(false);
    };
    const userAgent = navigator.userAgent;
    setIosDevice(/iPad|iPhone|iPod/.test(userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    const readInstallPrompt = () => {
      syncInstalledState();
      if (isPwaInstalled()) return;
      const deferred = (window as Window & { __deferredPwaInstallPrompt?: BeforeInstallPromptEvent }).__deferredPwaInstallPrompt;
      if (deferred) setInstallPrompt(deferred);
    };
    const onAppInstalled = () => {
      setAppInstalled(true);
      setInstallPrompt(null);
      setInstallHelpOpen(false);
    };
    readInstallPrompt();
    window.addEventListener("pwa-install-available", readInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener("focus", syncInstalledState);
    document.addEventListener("visibilitychange", syncInstalledState);
    displayMode.addEventListener("change", syncInstalledState);
    return () => {
      window.removeEventListener("pwa-install-available", readInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("focus", syncInstalledState);
      document.removeEventListener("visibilitychange", syncInstalledState);
      displayMode.removeEventListener("change", syncInstalledState);
    };
  }, []);

  useEffect(() => {
    if (!installHelpOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInstallHelpOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [installHelpOpen]);

  async function installApplication() {
    if (!installPrompt) return;
    const promptEvent = installPrompt;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") setAppInstalled(true);
    } catch {
      // Keep the manual installation instructions available if the browser prompt fails.
    } finally {
      setInstallPrompt(null);
      delete (window as Window & { __deferredPwaInstallPrompt?: BeforeInstallPromptEvent }).__deferredPwaInstallPrompt;
    }
  }
  const routePermissions = requiredWorkspaceAreas(route);
  const routeRequiresWorkspaceContext = routePermissions !== null;
  const isSharedWorkspace = activeWorkspaceContext !== null && !activeWorkspaceContext.isPersonalWorkspace;
  const routeAccessDenied = isSharedWorkspace && (
    routePermissions === "owner-only" ||
    (Array.isArray(routePermissions) && routePermissions.some((area) => !canReadWorkspaceArea(area, activeWorkspaceContext)))
  );
  const titleKey = Object.entries(routeTitles).find(([prefix]) => route === prefix || route.startsWith(prefix + "/"))?.[1] ?? "navToday";
  const routeGroupKey = route === "/today" || route === "/calendar" || route === "/tasks" || route.startsWith("/tasks/")
    ? "navWorkspace"
    : ["/animals", "/spaces", "/feeding", "/reproduction", "/reproduction-cycles", "/clutches", "/genetics", "/aquariums", "/aviaries", "/companion-care", "/companion-reproduction"]
      .some((prefix) => route === prefix || route.startsWith(prefix + "/")) ? "navAnimals"
    : ["/inventory", "/documents", "/finance", "/imports", "/exports"]
      .some((prefix) => route === prefix || route.startsWith(prefix + "/")) ? "navManagement"
    : "navAccount";
  const isAnimalDetailRoute = /^\/animals\/[^/]+$/.test(route);
  const [currentAnimalName, setCurrentAnimalName] = useState("");

  useEffect(() => {
    const match = route.match(/^\/animals\/([^/]+)$/);
    if (!match) {
      setCurrentAnimalName("");
      return;
    }
    if (!categoriesReady || workspaceContextFailed || !canReadWorkspaceArea("animals", activeWorkspaceContext)) {
      setCurrentAnimalName("");
      return;
    }
    const controller = new AbortController();
    api.get<{ animal: AnimalDto }>(`/animals/${encodeURIComponent(match[1]!)}`, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setCurrentAnimalName(getString(response.animal, "name"));
      })
      .catch(() => {
        if (!controller.signal.aborted) setCurrentAnimalName("");
      });
    return () => controller.abort();
  }, [route, categoriesReady, workspaceContextFailed, activeWorkspaceContext]);

  const breadcrumbPageTitle = isAnimalDetailRoute
    ? currentAnimalName || t("animalDetailTitle")
    : t(titleKey);
  const showBreadcrumbSection = routeGroupKey !== titleKey || isAnimalDetailRoute;
  const workspaceRoleLabel = activeWorkspaceContext?.role
    ? ({
      admin: locale === "it" ? "Amministratore" : "Administrator",
      operator: locale === "it" ? "Operatore" : "Operator",
      breeding: locale === "it" ? "Riproduzione e genetica" : "Breeding and genetics",
      viewer: locale === "it" ? "Sola lettura" : "Read only",
    } as Record<string, string>)[activeWorkspaceContext.role] ?? activeWorkspaceContext.role
    : "";

  useEffect(() => {
    if (!mobileMenu) return;
    const sidebar = document.getElementById("application-sidebar");
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusable = () => Array.from(sidebar?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
      .filter((element) => !element.closest('[hidden], [inert], [aria-hidden="true"]') && element.getClientRects().length > 0);
    const first = () => focusable()[0] ?? sidebar;
    first()?.focus();

    const onFocusIn = (event: FocusEvent) => {
      if (sidebar && event.target instanceof Node && !sidebar.contains(event.target)) first()?.focus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenu(false);
        return;
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements.length) {
        event.preventDefault();
        sidebar?.focus();
        return;
      }
      const firstElement = elements[0]!;
      const lastElement = elements[elements.length - 1]!;
      if (event.shiftKey && (document.activeElement === firstElement || !sidebar?.contains(document.activeElement))) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && (document.activeElement === lastElement || !sidebar?.contains(document.activeElement))) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKeyDown);
      mobileMenuReturnFocusRef.current?.focus();
      mobileMenuReturnFocusRef.current = null;
    };
  }, [mobileMenu]);

  function openMobileMenu(trigger: HTMLButtonElement) {
    mobileMenuReturnFocusRef.current = trigger;
    setMobileMenu(true);
  }

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    const query = searchTerm.trim();
    if (!searchOpen || query.length < 2 || !categoriesReady) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchFailed(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(async () => {
      setSearchLoading(true);
      setSearchFailed(false);
      const sharedWorkspace = !activeWorkspaceContext || !activeWorkspaceContext.isPersonalWorkspace;
      const canSearchArea = (area: string) => !workspaceContextFailed &&
        (!sharedWorkspace || canReadWorkspaceArea(area, activeWorkspaceContext));
      const skipSearch = Promise.resolve(null);
      const requests = await Promise.allSettled([
        canSearchArea("animals") ? api.get<{ animals: AnimalDto[] }>("/animals" + queryString({ page: 1, pageSize: 5, status: "all", q: query }), { signal: controller.signal }) : skipSearch,
        canSearchArea("tasks") ? api.get<{ tasks: TaskDto[] }>("/tasks" + queryString({ page: 1, pageSize: 5, status: "all", q: query }), { signal: controller.signal }) : skipSearch,
        canSearchArea("documents") ? api.get<{ documents: DocumentDto[] }>("/documents" + queryString({ page: 1, pageSize: 5, q: query }), { signal: controller.signal }) : skipSearch,
        canSearchArea("reproduction") ? api.get<{ cycles: ReproductionCycleSummaryDto[] }>("/reproduction-cycles" + queryString({ page: 1, pageSize: 5, status: "all", q: query }), { signal: controller.signal }) : skipSearch,
        canSearchArea("care") ? api.get<{ sessions: Array<Record<string, unknown>> }>("/feeding-sessions" + queryString({ page: 1, pageSize: 5, q: query }), { signal: controller.signal }) : skipSearch,
        canSearchArea("inventory") ? api.get<{ items: Array<Record<string, unknown>> }>("/inventory/items" + queryString({ page: 1, pageSize: 5, active: "all", q: query }), { signal: controller.signal }) : skipSearch,
        !sharedWorkspace ? api.get<{ entries: Array<Record<string, unknown>> }>("/finance/entries" + queryString({ page: 1, pageSize: 5, q: query }), { signal: controller.signal }) : skipSearch,
        canSearchArea("genetics") ? api.get<{ genes: Array<Record<string, unknown>> }>("/genetics/catalog", { signal: controller.signal }) : skipSearch,
        canSearchArea("ecosystems") && animalCategories.includes("fish") ? api.get<{ aquariums: Array<Record<string, unknown>> }>("/aquariums", { signal: controller.signal }) : skipSearch,
        canSearchArea("ecosystems") && animalCategories.includes("birds") ? api.get<{ aviaries: Array<Record<string, unknown>> }>("/aviaries", { signal: controller.signal }) : skipSearch,
        canSearchArea("reproduction") && animalCategories.includes("birds") ? api.get<{ pairs: Array<Record<string, unknown>> }>("/bird-breeding-pairs?status=all", { signal: controller.signal }) : skipSearch,
        canSearchArea("companion") && animalCategories.includes("dogs_cats") ? api.get<{ records: Array<Record<string, unknown>> }>("/companion-care", { signal: controller.signal }) : skipSearch,
      ]);
      if (!active || controller.signal.aborted) return;
      const [animalResponse, taskResponse, documentResponse, cycleResponse, feedingResponse, inventoryResponse, financeResponse, geneticsResponse, aquariumResponse, aviaryResponse, birdPairResponse, companionCareResponse] = requests;
      const results = [
        ...(animalResponse.status === "fulfilled" && animalResponse.value ? animalResponse.value.animals.map((item) => ({
          id: getString(item, "id"), title: getString(item, "name"), subtitle: getString(item, "species"), group: t("navAnimals"), path: "/animals/" + getString(item, "id")
        })) : []),
        ...(taskResponse.status === "fulfilled" && taskResponse.value ? taskResponse.value.tasks.map((item) => ({
          id: getString(item, "id"), title: getString(item, "title"), subtitle: getString(item.animal, "name") || getString(item, "status"), group: t("navTasks"), path: "/tasks/" + getString(item, "id")
        })) : []),
        ...(documentResponse.status === "fulfilled" && documentResponse.value ? documentResponse.value.documents.map((item) => ({
          id: getString(item, "id"), title: getString(item, "originalFilename"), subtitle: getString(item, "category"), group: t("navDocuments"), path: "/documents?q=" + encodeURIComponent(query)
        })) : []),
        ...(cycleResponse.status === "fulfilled" && cycleResponse.value ? cycleResponse.value.cycles.map((item) => ({
          id: getString(item, "id"), title: getString(item, "name") || t("cycles"), subtitle: getString(item, "status"), group: t("navBreeding"), path: "/reproduction-cycles/" + getString(item, "id")
        })) : []),
        ...(feedingResponse.status === "fulfilled" && feedingResponse.value ? feedingResponse.value.sessions.map((item) => {
          const entries = Array.isArray(item.entries) ? item.entries as Array<Record<string, unknown>> : [];
          const firstEntry = entries[0];
          const animal = firstEntry?.animal;
          return { id: getString(item, "id"), title: entries.length === 1 ? getString(animal, "name") : (locale === "it" ? "Sessione di alimentazione" : "Feeding session"), subtitle: getString(firstEntry, "foodType") || getString(item, "performedAt"), group: t("navFeeding"), path: "/feeding?q=" + encodeURIComponent(query) };
        }) : []),
        ...(inventoryResponse.status === "fulfilled" && inventoryResponse.value ? inventoryResponse.value.items.map((item) => ({
          id: getString(item, "id"), title: getString(item, "name"), subtitle: getString(item, "category"), group: t("navInventory"), path: "/inventory?q=" + encodeURIComponent(query)
        })) : []),
        ...(financeResponse.status === "fulfilled" && financeResponse.value ? financeResponse.value.entries.map((item) => ({
          id: getString(item, "id"), title: getString(item, "description") || getString(item, "category"), subtitle: getString(item, "occurredOn"), group: t("navFinance"), path: "/finance?q=" + encodeURIComponent(query)
        })) : []),
        ...(geneticsResponse.status === "fulfilled" && geneticsResponse.value ? geneticsResponse.value.genes
          .filter((gene) => [getString(gene, "name"), getString(gene, "symbol"), getString(gene, "species")].some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
          .slice(0, 5).map((gene) => ({
            id: getString(gene, "id"), title: getString(gene, "name"), subtitle: getString(gene, "species") + " · " + getString(gene, "symbol"), group: t("navGenetics"), path: "/genetics"
          })) : []),
        ...(aquariumResponse.status === "fulfilled" && aquariumResponse.value ? aquariumResponse.value.aquariums
          .filter((item) => [getString(item, "name"), getString(item, "waterType")].some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
          .slice(0, 5).map((item) => ({
            id: getString(item, "id"), title: getString(item, "name"), subtitle: getString(item, "waterType") || (locale === "it" ? "Acquario" : "Aquarium"), group: t("navAquariums"), path: "/aquariums?id=" + encodeURIComponent(getString(item, "id"))
          })) : []),
        ...(aviaryResponse.status === "fulfilled" && aviaryResponse.value ? aviaryResponse.value.aviaries
          .filter((item) => [getString(item, "name"), getString(item, "environment")].some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
          .slice(0, 5).map((item) => ({
            id: getString(item, "id"), title: getString(item, "name"), subtitle: locale === "it" ? "Voliera" : "Aviary", group: t("navAviaries"), path: "/aviaries?id=" + encodeURIComponent(getString(item, "id"))
          })) : []),
        ...(birdPairResponse.status === "fulfilled" && birdPairResponse.value ? birdPairResponse.value.pairs
          .filter((item) => [getString(item.female, "name"), getString(item.male, "name"), getString(item, "status")].some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
          .slice(0, 5).map((item) => ({
            id: getString(item, "id"), title: [getString(item.female, "name"), getString(item.male, "name")].filter(Boolean).join(" × "), subtitle: getString(item, "status"), group: t("navAviaries"), path: "/aviaries?section=pairs"
          })) : []),
        ...(companionCareResponse.status === "fulfilled" && companionCareResponse.value ? companionCareResponse.value.records
          .filter((item) => [getString(item.animal, "name"), getString(item, "kind"), getString(item, "title"), getString(item, "provider"), getString(item, "clinic")].some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
          .slice(0, 5).map((item) => ({
            id: getString(item, "id"), title: getString(item.animal, "name") || (locale === "it" ? "Evento sanitario" : "Care record"), subtitle: getString(item, "kind") || getString(item, "title"), group: t("navCompanionCare"), path: "/companion-care?animalId=" + encodeURIComponent(getString(item, "animalId"))
          })) : []),
      ].filter((item) => item.id && item.title);
      const groupCounts = new Map<string, number>();
      const visibleResults: GlobalSearchResult[] = [];
      for (const item of results) {
        const count = groupCounts.get(item.group) ?? 0;
        if (count >= 2) continue;
        visibleResults.push(item);
        groupCounts.set(item.group, count + 1);
        if (visibleResults.length >= 8) break;
      }
      setSearchResults(visibleResults);
      setSearchFailed(requests.every((result) => result.status === "rejected"));
      setSearchLoading(false);
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [searchOpen, searchTerm, locale, searchRetry, categoriesReady, activeWorkspaceContext, workspaceContextFailed]);

  function closeSearch() {
    setSearchOpen(false);
    setSearchTerm("");
    setSearchResults([]);
  }

  function openSearchResult(result: GlobalSearchResult) {
    setRecentSearchResults((current) => [
      result,
      ...current.filter((item) => item.group + item.id !== result.group + result.id),
    ].slice(0, 4));
    onNavigate(result.path);
    closeSearch();
  }

  function renderItem(item: NavItem) {
    const active = route === item.path || (item.path !== "/today" && route.startsWith(item.path + "/"))
      || (item.path === "/reproduction" && (route.startsWith("/reproduction-cycles") || route.startsWith("/clutches")));
    const accessLabel = item.readOnly ? (locale === "it" ? "Sola lettura" : "Read only") : "";
    return <button key={item.path} className={`nav-item ${active ? "active" : ""}`} aria-label={accessLabel ? `${t(item.label)} · ${accessLabel}` : t(item.label)} onClick={() => { onNavigate(item.path); setMobileMenu(false); }} title={accessLabel ? `${t(item.label)} · ${accessLabel}` : t(item.label)} aria-current={active ? "page" : undefined}>
      <Icon name={item.icon} size={18} />
      <span>{t(item.label)}</span>
      {item.readOnly && <small className="nav-item-access">{locale === "it" ? "Lettura" : "Read"}</small>}
      {item.path === "/notifications" && unreadCount > 0 && <i className="nav-count">{unreadCount > 9 ? "9+" : unreadCount}</i>}
    </button>;
  }

  const mobileNavigationItems = getMobileNavigationItems(animalCategories, activeWorkspaceContext);


  return <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
    <a className="skip-link" href="#main-content">{locale === "en" ? "Skip to main content" : "Vai al contenuto principale"}</a>
    <aside id="application-sidebar" className={`sidebar ${mobileMenu ? "mobile-open" : ""}`} aria-label={locale === "it" ? "Navigazione principale" : "Main navigation"} role={mobileMenu ? "dialog" : undefined} aria-modal={mobileMenu || undefined} tabIndex={mobileMenu ? -1 : undefined}>
      <button className="brand-lockup" onClick={() => { onNavigate("/today"); setMobileMenu(false); }} aria-label="Vivarqo home">
        <span className="brand-mark"><Icon name="brand" size={23} /></span>
        <span className="brand-copy"><strong>Vivarqo</strong><small>{t("brandTagline")}</small></span>
      </button>
      {activeWorkspaceContext && !activeWorkspaceContext.isPersonalWorkspace && (
        <div className="sidebar-workspace-context" title={locale === "it" ? `Workspace di ${activeWorkspaceContext.ownerName}` : `${activeWorkspaceContext.ownerName}'s workspace`}>
          <Icon name="home" size={17} />
          <span><small>{t("activeWorkspace")}</small><strong>{activeWorkspaceContext.ownerName}</strong>{workspaceRoleLabel && <small className="sidebar-workspace-role">{workspaceRoleLabel}</small>}</span>
        </div>
      )}
      <div className="nav-scroll">
        {groupsForCategories(animalCategories, activeWorkspaceContext, user.isPlatformAdmin === true).map((group) => <div className="nav-section" key={group.title}>
          <span className="nav-caption">{t(group.title)}</span>
          {group.items.map(renderItem)}
          {group.resourceItems && group.resourceItems.length > 0 && (
            <div className="nav-subsection">
              <span>{t("navResources")}</span>
              {group.resourceItems.map(renderItem)}
            </div>
          )}
        </div>)}
      </div>
      <div className="sidebar-bottom">
        <button className="profile-card" onClick={() => { onNavigate("/settings"); setMobileMenu(false); }}>
          <span className="avatar">{user.displayName.trim().slice(0, 1).toUpperCase() || "S"}</span>
          <span className="profile-copy"><strong>{user.displayName}</strong><small>{user.email}</small></span>
          <Icon name="chevron" size={15} />
        </button>
        <div className="sidebar-tools">
          <button className="nav-item" onClick={() => onLocaleChange(locale === "it" ? "en" : "it")}><Icon name="globe" /><span>{locale === "it" ? "Italiano" : "English"}</span><small className="language-code">{locale.toUpperCase()}</small></button>
          <button className="nav-item" onClick={onSignOut}><Icon name="logout" /><span>{t("signOut")}</span></button>
        </div>
      </div>
      <IconButton className="collapse-button" label={collapsed ? t("expand") : t("collapse")} onClick={() => setCollapsed((value) => !value)}><Icon name="chevron" size={15} /></IconButton>
    </aside>
    {mobileMenu && <button className="mobile-scrim" aria-label={t("close")} tabIndex={-1} onClick={() => setMobileMenu(false)} />}
    <div className="main-column" inert={mobileMenu}>
      <header className="topbar">
        <button className="mobile-menu-button" onClick={(event) => openMobileMenu(event.currentTarget)} aria-label={t("expand")} aria-expanded={mobileMenu} aria-controls="application-sidebar"><Icon name="menu" /></button>
        <nav className="topbar-context" aria-label={locale === "it" ? "Percorso pagina" : "Page breadcrumb"}>
          <span className="topbar-dot" />
          {showBreadcrumbSection && <><span className="topbar-breadcrumb-section">{t(routeGroupKey)}</span><span className="topbar-breadcrumb-separator" aria-hidden="true">/</span></>}
          <strong className="topbar-breadcrumb-page">{breadcrumbPageTitle}</strong>
        </nav>
        {activeWorkspaceContext && !activeWorkspaceContext.isPersonalWorkspace && (
          <div className="topbar-workspace-context" title={locale === "it" ? `Workspace di ${activeWorkspaceContext.ownerName}` : `${activeWorkspaceContext.ownerName}'s workspace`} aria-label={locale === "it" ? `Workspace condiviso di ${activeWorkspaceContext.ownerName}` : `Shared workspace owned by ${activeWorkspaceContext.ownerName}`}>
            <Icon name="home" size={15} />
            <span><small>{t("sharedWorkspaceLabel")}</small><strong>{activeWorkspaceContext.ownerName}</strong>{workspaceRoleLabel && <small className="topbar-workspace-role">{workspaceRoleLabel}</small>}</span>
          </div>
        )}
        <div className="topbar-actions">
          <button className="global-search" onClick={() => setSearchOpen(true)} aria-label={t("search")} aria-haspopup="dialog"><Icon name="search" size={16} /><span>{t("search")}</span><kbd>Ctrl/⌘ K</kbd></button>
          {!appInstalled && <button type="button" className="pwa-install-trigger" onClick={() => setInstallHelpOpen(true)} aria-haspopup="dialog" aria-label={t("pwaInstallTitle")}>
            <Icon name="download" size={16} /><span>{t("pwaInstallButton")}</span>
          </button>}
          <button
            type="button"
            className="tour-trigger"
            aria-label={tutorialState?.status === "interrupted"
              ? (locale === "it" ? "Riprendi il tutorial" : "Resume the tutorial")
              : (locale === "it" ? "Rivedi il tutorial introduttivo" : "Review the introductory tour")}
            title={tutorialState?.status === "interrupted"
              ? (locale === "it" ? "Riprendi dal passaggio salvato" : "Resume from the saved step")
              : (locale === "it" ? "Rivedi il tutorial" : "Review the tutorial")}
            onClick={() => void openTutorial()}
          ><Icon name="book-open" size={16} /><span>{tutorialState?.status === "interrupted" ? (locale === "it" ? "Riprendi" : "Resume") : "Tour"}</span></button>
          <IconButton label={t("notifications")} onClick={() => onNavigate("/notifications")}><Icon name="bell" />{unreadCount > 0 && <i className="notification-dot" />}</IconButton>
          <button className="topbar-avatar" onClick={() => onNavigate("/settings")} aria-label={t("profile")}>{user.displayName.trim().slice(0, 1).toUpperCase() || "S"}</button>
        </div>
      </header>
      <main id="main-content" className="page-content" tabIndex={-1}>
        {routeRequiresWorkspaceContext && !categoriesReady
          ? <LoadingState label={locale === "it" ? "Verifica delle autorizzazioni…" : "Checking workspace access…"} />
          : routeRequiresWorkspaceContext && workspaceContextFailed
            ? <section className="workspace-access-notice" role="status">
                <Icon name="shield" size={28} />
                <div>
                  <span className="eyebrow">{locale === "it" ? "WORKSPACE" : "WORKSPACE"}</span>
                  <h1>{locale === "it" ? "Impossibile verificare i permessi" : "Unable to verify permissions"}</h1>
                  <p>{locale === "it" ? "Non è stato possibile recuperare il contesto del workspace. Ricarica la pagina prima di accedere ai dati condivisi." : "The workspace context could not be loaded. Reload the page before accessing shared data."}</p>
                </div>
                <Button onClick={() => window.location.reload()}>{locale === "it" ? "Riprova" : "Retry"}</Button>
              </section>
            : routeAccessDenied
              ? <section className="workspace-access-notice" role="status">
                  <Icon name="lock" size={28} />
                  <div>
                    <span className="eyebrow">{locale === "it" ? "ACCESSO LIMITATO" : "RESTRICTED ACCESS"}</span>
                    <h1>{routePermissions === "owner-only"
                      ? (locale === "it" ? "Funzione riservata al proprietario" : "Owner-only feature")
                      : (locale === "it" ? "Permesso di lettura non disponibile" : "Read permission unavailable")}</h1>
                    <p>{routePermissions === "owner-only"
                      ? (locale === "it" ? "Finanze ed esportazioni complete sono riservate al proprietario del workspace. Il ruolo di collaboratore non può abilitarle." : "Finance and full data exports are reserved for the workspace owner. Collaborator roles cannot enable them.")
                      : (locale === "it" ? "Il tuo ruolo o i permessi personalizzati non includono la lettura di questa sezione. Chiedi al proprietario di aggiornare le autorizzazioni." : "Your role or custom permissions do not include read access to this section. Ask the owner to update your access.")}</p>
                  </div>
                  <Button onClick={() => onNavigate("/today")}>{locale === "it" ? "Torna a Oggi" : "Back to Today"}</Button>
                </section>
              : children}
      </main>
      <footer className="app-footer"><span>Vivarqo · {new Date().getFullYear()}</span><nav aria-label={locale === "it" ? "Informazioni legali" : "Legal information"}><button type="button" onClick={() => onNavigate("/settings/privacy")}>{locale === "it" ? "Centro privacy" : "Privacy centre"}</button><button type="button" onClick={() => onNavigate("/legal/privacy")}>Privacy</button><button type="button" onClick={() => onNavigate("/legal/cookies")}>Cookie</button><button type="button" onClick={openCookiePreferences}>{locale === "it" ? "Preferenze cookie" : "Cookie preferences"}</button><button type="button" onClick={() => onNavigate("/legal/terms")}>{locale === "it" ? "Termini" : "Terms"}</button><button type="button" onClick={() => onNavigate("/legal/accessibility")}>{locale === "it" ? "Accessibilità" : "Accessibility"}</button></nav></footer>
    </div>
    <nav className="mobile-bottom-nav" aria-label={t("navWorkspace")} inert={mobileMenu}>
      {mobileNavigationItems.map((item) => {
        const active = route === item.path || route.startsWith(item.path + "/");
        return <button
          type="button"
          key={item.path}
          onClick={() => onNavigate(item.path)}
          className={active ? "active" : ""}
          aria-current={active ? "page" : undefined}
          aria-label={t(item.label)}
        >
          <Icon name={item.icon} size={18} />
          <span><span className="mobile-nav-label-full">{t(item.label)}</span><span className="mobile-nav-label-short">{t(item.shortLabel)}</span></span>
        </button>;
      })}
      <button type="button" aria-label={t("more")} onClick={(event) => openMobileMenu(event.currentTarget)}><Icon name="more" size={18} /><span>{t("more")}</span></button>
    </nav>
    {installHelpOpen && !appInstalled && <div className="pwa-install-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setInstallHelpOpen(false); }}>
      <section className="pwa-install-dialog" role="dialog" aria-modal="true" aria-labelledby="pwa-install-title">
        <button autoFocus className="pwa-install-close" type="button" onClick={() => setInstallHelpOpen(false)} aria-label={t("close")}>×</button>
        <div className="pwa-install-icon"><Icon name="download" size={25} /></div>
        <p className="pwa-install-eyebrow">{t("pwaInstallEyebrow")}</p>
        <h2 id="pwa-install-title">{appInstalled ? t("pwaInstalledTitle") : t("pwaInstallTitle")}</h2>
        <p className="pwa-install-description">{t("pwaInstallDescription")}</p>
        {appInstalled ? <div className="pwa-install-success" role="status">{t("pwaInstalledDescription")}</div> : <>
          {installPrompt && <button className="btn btn-primary pwa-install-action" type="button" onClick={() => void installApplication()}><Icon name="download" size={17} />{t("pwaInstallNow")}</button>}
          <div className="pwa-install-steps">
            {iosDevice ? <>
              <h3>{t("pwaIosTitle")}</h3>
              <ol><li>{t("pwaIosStep1")}</li><li>{t("pwaIosStep2")}</li><li>{t("pwaIosStep3")}</li></ol>
            </> : <>
              <h3>{t("pwaAndroidTitle")}</h3>
              <ol><li>{t("pwaAndroidStep1")}</li><li>{t("pwaAndroidStep2")}</li></ol>
              <h3>{t("pwaDesktopTitle")}</h3>
              <ol><li>{t("pwaDesktopStep1")}</li><li>{t("pwaDesktopStep2")}</li><li>{t("pwaDesktopStep3")}</li></ol>
            </>}
          </div>
          <p className="pwa-install-footnote">{t("pwaInstallFootnote")}</p>
        </>}
      </section>
    </div>}
    {showTour && <OnboardingTour
      locale={locale}
      categories={animalCategories}
      initialStep={tutorialState?.step ?? 0}
      onNavigate={(next) => onNavigate(next)}
      onStepChange={(step) => {
        setTutorialState((current) => current ? { ...current, status: "in_progress", step } : current);
        void persistTutorialAction("progress", step).catch(() => {});
      }}
      onComplete={(step) => {
        closeTutorial("complete", step);
        onNavigate("/today");
      }}
      onSkip={(step) => closeTutorial("skip", step)}
      onInterrupt={(step) => closeTutorial("interrupt", step)}
    />}
    {searchOpen && <Modal title={t("search")} onClose={closeSearch} wide>
      <div className="global-search-panel" aria-busy={searchLoading}>
        <Input autoFocus type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")} />
        <div className="global-search-guidance">
          <p>{t("searchDomains")}</p>
          <span>{t("searchKeyboardHint")} <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd></span>
        </div>
        {searchTerm.trim().length < 2 ? <>
          {recentSearchResults.length > 0 && <section className="global-search-recent" aria-label={t("searchRecent")}>
            <h3>{t("searchRecent")}</h3>
            {recentSearchResults.map((result) => <button type="button" className="global-search-result global-search-result-recent" key={result.group + result.id} onClick={() => openSearchResult(result)}>
              <span className="global-search-result-group">{t("searchRecent")} · {result.group}</span>
              <strong>{result.title}</strong>
              {result.subtitle && <small>{result.subtitle}</small>}
            </button>)}
          </section>}
          <p className="muted-note" role="status">{t("searchMinChars")}</p>
        </> : searchLoading ? <p className="muted-note" role="status" aria-live="polite">{t("loading")}</p>
          : searchFailed ? <div className="remote-select-error" role="alert"><p className="muted-note">{t("searchFailed")}</p><button type="button" className="btn btn-secondary btn-sm" onClick={() => setSearchRetry((value) => value + 1)}>{locale === "it" ? "Riprova" : "Retry"}</button></div>
          : searchResults.length ? <div className="global-search-results">
              {Object.entries(searchResults.reduce<Record<string, GlobalSearchResult[]>>((groups, result) => {
                (groups[result.group] ??= []).push(result);
                return groups;
              }, {})).map(([group, results]) => <section className="global-search-result-grouping" key={group} aria-label={group}>
                <h3>{group}</h3>
                {results.map((result) => <button type="button" className="global-search-result" key={result.group + result.id} onClick={() => openSearchResult(result)}>
                  <strong>{result.title}</strong>
                  {result.subtitle && <small>{result.subtitle}</small>}
                </button>)}
              </section>)}
            </div>
          : <p className="muted-note" role="status" aria-live="polite">{t("searchNoResults")}</p>}
      </div>
    </Modal>}
  </div>;
}