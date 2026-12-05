export type MobileWorkspaceContext = {
  isPersonalWorkspace: boolean;
  role: string | null;
  permissions: string[] | null;
};

export type MobileNavigationItem = {
  path: string;
  label: string;
  shortLabel: string;
  icon: string;
  area: string;
};

const defaultReadRoles = new Set(["admin", "operator", "breeding", "viewer"]);

function canRead(area: string, context: MobileWorkspaceContext): boolean {
  if (context.isPersonalWorkspace) return true;
  if (context.permissions !== null) {
    return context.permissions.includes(area + ":read") || context.permissions.includes(area + ":write");
  }
  return defaultReadRoles.has(context.role ?? "");
}

/** Keep the four mobile destinations useful for the enabled animal domains. */
export function getMobileNavigationItems(
  categories: string[],
  context: MobileWorkspaceContext | null,
): MobileNavigationItem[] {
  if (!context) return [];

  const specialised: MobileNavigationItem[] = [
    ...(categories.includes("fish") ? [{ path: "/aquariums", label: "navAquariums", shortLabel: "navAquariumsShort", icon: "box", area: "ecosystems" }] : []),
    ...(categories.includes("birds") ? [{ path: "/aviaries", label: "navAviaries", shortLabel: "navAviariesShort", icon: "leaf", area: "ecosystems" }] : []),
    ...(categories.includes("dogs_cats") ? [{ path: "/companion-care", label: "navCompanionCare", shortLabel: "navCompanionCareShort", icon: "checkCircle", area: "companion" }] : []),
    ...(categories.includes("reptiles") ? [{ path: "/reproduction", label: "navBreeding", shortLabel: "navBreedingShort", icon: "egg", area: "reproduction" }] : []),
  ];

  const candidates: MobileNavigationItem[] = [
    { path: "/today", label: "navToday", shortLabel: "navTodayShort", icon: "home", area: "home" },
    ...specialised.slice(0, 2),
    { path: "/animals", label: "navAnimals", shortLabel: "navAnimalsShort", icon: "snake", area: "animals" },
    { path: "/feeding", label: "navFeeding", shortLabel: "navFeedingShort", icon: "feed", area: "care" },
    { path: "/tasks", label: "navTasks", shortLabel: "navTasksShort", icon: "check", area: "tasks" },
    ...specialised.slice(2),
  ];

  return candidates.filter((item) => canRead(item.area, context)).slice(0, 4);
}
