import type { RequestHandler } from "express";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { hasPaidSubscriptionEntitlement } from "../domain/billing-entitlements.js";
import type { AuthContext } from "./session.js";

const personalPrefixes = [
  "/auth", "/account", "/privacy-requests", "/billing", "/collaborators", "/onboarding",
  "/notifications", "/notification-preferences", "/push-subscriptions",
  "/push", "/public", "/webhooks", "/healthz", "/readyz",
];
const workspacePrefixes = [
  "/animals", "/animal-productivity", "/care-records", "/feeding-sessions", "/feeding-entries", "/feeding",
  "/aquariums", "/aviaries", "/birds", "/bird-breeding-pairs", "/aviary-maintenance",
  "/quarantines", "/aquarium-treatments", "/companion-care",
  "/companion-reproductions", "/companion-litters", "/companion-litter-puppies",
  "/weights", "/sheds", "/animal-notes", "/health-records",
  "/tasks", "/reminder-rules", "/home", "/calendar",
  "/species-breeding-profiles", "/reproduction", "/reproduction-pairs",
  "/reproduction-statistics", "/reproduction-cycles", "/reproductive-events",
  "/incubators", "/incubation-logs", "/clutches", "/eggs", "/offspring-batches",
  "/genetics", "/genetic-traits", "/inventory", "/documents", "/document-deletions",
  "/imports", "/exports", "/finance",
];
const startsWithPath = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + "/");
export function isWorkspaceRoute(path: string): boolean {
  return !personalPrefixes.some((prefix) => startsWithPath(path, prefix)) &&
    workspacePrefixes.some((prefix) => startsWithPath(path, prefix));
}
const isWrite = (method: string, path = "") =>
  !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) &&
  !(method.toUpperCase() === "POST" && ["/genetics/calculate", "/genetics/calculate-pairing"].includes(path));

function isGeneticPath(path: string): boolean {
  return ["/genetics", "/genetic-traits"].some((prefix) => startsWithPath(path, prefix)) ||
    (/^\/animals\/[^/]+\/(?:genetic-traits|genetic-history|pedigree|inbreeding)$/.test(path));
}

function permissionArea(path: string): string | null {
  if (isGeneticPath(path)) return "genetics";
  // Companion mating, litter and puppy-development records are part of reproduction.
  if (isBreedingPath(path)) return "reproduction";
  if (/^\/animals\/[^/]+\/health-records$/.test(path)) return "health";
  if (/^\/animals\/[^/]+\/(?:weights|sheds|notes|feeding-summary|measurements|weight-growth)$/.test(path)) return "care";
  if (/^\/animals\/[^/]+\/history$/.test(path)) return "history";
  const groups: Array<[string, string[]]> = [
    ["animals", ["/animals", "/animal-productivity"]],
    ["care", ["/care-records", "/feeding-sessions", "/feeding-entries", "/feeding", "/weights", "/sheds", "/animal-notes"]],
    ["health", ["/health-records"]], ["tasks", ["/tasks", "/reminder-rules"]],
    ["home", ["/home"]], ["calendar", ["/calendar"]],
    ["ecosystems", ["/aquariums", "/aviaries", "/birds", "/aviary-maintenance", "/quarantines", "/aquarium-treatments"]],
    ["companion", ["/companion-care"]], ["inventory", ["/inventory"]],
    ["documents", ["/documents", "/document-deletions"]], ["imports", ["/imports"]],
  ];
  return groups.find(([, prefixes]) => prefixes.some((prefix) => startsWithPath(path, prefix)))?.[0] ?? null;
}

function isBreedingPath(path: string): boolean {
  return [
    "/species-breeding-profiles", "/reproduction", "/reproduction-pairs",
    "/reproduction-statistics", "/reproduction-cycles", "/reproductive-events",
    "/incubators", "/incubation-logs", "/clutches", "/eggs", "/offspring-batches",
    "/bird-breeding-pairs", "/companion-reproductions", "/companion-litters",
    "/companion-litter-puppies", "/genetics", "/genetic-traits",
  ].some((prefix) => startsWithPath(path, prefix)) ||
    (/^\/animals\/[^/]+\/(?:genetic-traits|genetic-history|pedigree|inbreeding|hatchling-care)$/.test(path));
}

function canWriteAsOperator(path: string): boolean {
  if (path === "/animals" || path === "/animals/bulk") return true;
  if (/^\/animals\/[^/]+(?:\/archive|\/restore)?$/.test(path)) return true;
  if (["/animals/locations", "/animals/move", "/animals/filters"].some((prefix) => startsWithPath(path, prefix))) return true;
  if (/^\/animals\/[^/]+\/(?:weights|sheds|notes|health-records)$/.test(path)) return true;
  return [
    "/animal-productivity", "/aquariums", "/aviaries", "/birds", "/aviary-maintenance",
    "/quarantines", "/aquarium-treatments", "/companion-care",
    "/care-records", "/feeding-sessions", "/feeding-entries", "/weights", "/sheds",
    "/animal-notes", "/health-records", "/tasks", "/reminder-rules",
  ].some((prefix) => startsWithPath(path, prefix));
}

const operatorProtectedAnimalFields = [
  "morph", "geneticsNotes", "motherAnimalId", "fatherAnimalId",
  "motherDescription", "fatherDescription",
];
function hasGeneticAnimalFields(body: unknown): boolean {
  const hasFields = (value: unknown) => typeof value === "object" && value !== null &&
    operatorProtectedAnimalFields.some((field) => Object.prototype.hasOwnProperty.call(value, field));
  if (hasFields(body)) return true;
  if (typeof body === "object" && body !== null && "animals" in body && Array.isArray((body as { animals?: unknown }).animals)) {
    return (body as { animals: unknown[] }).animals.some(hasFields);
  }
  return false;
}
function isAnimalRecordWrite(path: string): boolean {
  return path === "/animals" || path === "/animals/bulk" || /^\/animals\/[^/]+$/.test(path);
}

export function assertRolePermission(role: string, method: string, path: string, body?: unknown, configuredPermissions: unknown = null): void {
  if (!["admin", "operator", "breeding", "viewer"].includes(role)) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "The collaborator role is not recognized");
  }
  // Financial records and complete data exports always remain owner-only.
  if (startsWithPath(path, "/finance") || startsWithPath(path, "/exports")) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "Only the workspace owner can access financial data and full exports");
  }
  if (configuredPermissions !== null && configuredPermissions !== undefined) {
    const allowed = new Set(Array.isArray(configuredPermissions)
      ? configuredPermissions.filter((item): item is string => typeof item === "string")
      : []);
    const write = isWrite(method, path);
    const dossier = /^\/animals\/[^/]+\/dossier$/.test(path);
    if (dossier || /^\/animals\/[^/]+\/history$/.test(path)) {
      const required = dossier
        ? ["animals", "care", "health", "reproduction", "genetics", "documents"]
        : ["animals", "care", "health", "reproduction", "genetics", "documents"];
      if (required.some((area) => !allowed.has(area + ":read") && !allowed.has(area + ":write"))) {
        throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", dossier
          ? "The dossier requires read access to all information areas it can include"
          : "The combined animal history requires read access to its information areas");
      }
      return;
    }
    const area = permissionArea(path);
    if (!area) throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "This area is not available in the custom permission set");
    if (write ? !allowed.has(area + ":write") : !(allowed.has(area + ":read") || allowed.has(area + ":write"))) {
      throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", write ? "This collaborator cannot edit this area" : "This collaborator cannot view this area");
    }
    if (write && isAnimalRecordWrite(path) && hasGeneticAnimalFields(body) && !allowed.has("genetics:write")) {
      throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "Genetics and parentage fields require genetics edit permission");
    }
    return;
  }
  if (!isWrite(method, path)) return;
  if (role === "viewer") {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "This collaborator has read-only access");
  }
  if (role === "operator" && isWrite(method, path) && isAnimalRecordWrite(path) && hasGeneticAnimalFields(body)) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "Genetics and parentage fields require the reproduction role");
  }
  if (role === "operator" && isBreedingPath(path)) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "Genetics and reproduction changes require the reproduction role");
  }
  if (role === "breeding" && !isBreedingPath(path)) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "This collaborator can modify reproduction and genetics data only");
  }
  if (role === "operator" && !canWriteAsOperator(path)) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "This collaborator cannot modify this area");
  }
  if (!["admin", "operator", "breeding"].includes(role)) {
    throw new AppError(403, "WORKSPACE_PERMISSION_DENIED", "The collaborator role does not allow this operation");
  }
}

export function createWorkspaceAccessGuard(hasPremium: (ownerUserId: string) => Promise<boolean> = hasPaidSubscriptionEntitlement): RequestHandler {
  return async (req, res, next) => {
  try {
    const path = req.path;
    if (!isWorkspaceRoute(path)) {
      next();
      return;
    }
    const auth = res.locals.auth as AuthContext | undefined;
    if (!auth) { next(); return; }

    const session = await prisma.userSession.findFirst({
      where: { id: auth.sessionId, userId: auth.userId },
      select: { activeWorkspaceOwnerId: true },
    });
    const ownerUserId = session?.activeWorkspaceOwnerId;
    if (!ownerUserId) { next(); return; }

    const membership = await prisma.workspaceMembership.findFirst({
      where: { ownerUserId, collaboratorUserId: auth.userId, revokedAt: null },
      select: { id: true, role: true, permissions: true },
    });
    if (!membership) {
      await prisma.userSession.updateMany({
        where: { id: auth.sessionId, userId: auth.userId, activeWorkspaceOwnerId: ownerUserId },
        data: { activeWorkspaceOwnerId: null },
      });
      throw new AppError(403, "WORKSPACE_ACCESS_REVOKED", "Access to this workspace is no longer available. Switch back to your personal workspace.");
    }

    if (!await hasPremium(ownerUserId)) {
      throw new AppError(403, "PREMIUM_REQUIRED", "The workspace owner must have an active Premium subscription to share this workspace", {
        upgradeRequired: true, billingPath: "/billing",
      });
    }
    assertRolePermission(membership.role, req.method, path, req.body, membership.permissions);

    const actorUserId = auth.userId;
    res.locals.auth = {
      ...auth,
      userId: ownerUserId,
      actorUserId,
      workspaceOwnerId: ownerUserId,
      workspaceRole: membership.role,
    } satisfies AuthContext;

    if (isWrite(req.method, path)) {
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const directAnimal = path.match(/^\/animals\/([0-9a-f-]{36})(?:\/|$)/i)?.[1];
      const requestBody = req.body as { animalId?: unknown; entries?: unknown } | undefined;
      const bodyAnimalId = typeof requestBody?.animalId === "string" && uuidPattern.test(requestBody.animalId)
        ? requestBody.animalId : null;
      const rawEntries = requestBody?.entries;
      const entryAnimalIds = Array.isArray(rawEntries)
        ? rawEntries.map((entry) => (entry as Record<string, unknown> | null)?.animalId)
            .filter((value): value is string => typeof value === "string" && uuidPattern.test(value))
        : [];
      const rawAnimalIds = requestBody as ({ animalIds?: unknown } | undefined);
      const bulkAnimalIds = Array.isArray(rawAnimalIds?.animalIds)
        ? rawAnimalIds.animalIds.filter((value): value is string => typeof value === "string" && uuidPattern.test(value))
        : [];
      const animalIds = [...new Set([
        ...(directAnimal && uuidPattern.test(directAnimal) ? [directAnimal] : []),
        ...(bodyAnimalId ? [bodyAnimalId] : []), ...entryAnimalIds, ...bulkAnimalIds,
      ])];
      if (!animalIds.length) {
        const recordMatch = path.match(/^\/(weights|sheds|health-records|feeding-entries)\/([0-9a-f-]{36})$/i);
        if (recordMatch) {
          const [, recordType, recordId] = recordMatch;
          const record = recordType === "weights"
            ? await prisma.weightMeasurement.findFirst({ where: { id: recordId, animal: { is: { userId: ownerUserId } } }, select: { animalId: true } })
            : recordType === "sheds"
              ? await prisma.shedRecord.findFirst({ where: { id: recordId, animal: { is: { userId: ownerUserId } } }, select: { animalId: true } })
              : recordType === "health-records"
                ? await prisma.healthRecord.findFirst({ where: { id: recordId, animal: { is: { userId: ownerUserId } } }, select: { animalId: true } })
                : await prisma.feedingEntry.findFirst({ where: { id: recordId, session: { is: { userId: ownerUserId } } }, select: { animalId: true } });
          if (record?.animalId) animalIds.push(record.animalId);
        }
      }
      if (!animalIds.length) {
        const companionMatch = path.match(/^\/companion-care\/(?:logs\/|policies\/)?([0-9a-f-]{36})$/i);
        if (companionMatch) {
          const recordId = companionMatch[1]!;
          const record = path.includes("/logs/")
            ? await prisma.companionCareLog.findFirst({ where: { id: recordId, userId: ownerUserId }, select: { animalId: true } })
            : path.includes("/policies/")
              ? await prisma.companionPolicy.findFirst({ where: { id: recordId, userId: ownerUserId }, select: { animalId: true } })
              : await prisma.companionCareRecord.findFirst({ where: { id: recordId, userId: ownerUserId }, select: { animalId: true } });
          if (record?.animalId) animalIds.push(record.animalId);
        }
      }
      const entityId = animalIds.length === 1 ? animalIds[0]! : null;
      res.on("finish", () => {
        if (res.statusCode < 400) {
          void prisma.auditEvent.create({
            data: {
              userId: actorUserId, action: "workspace.collaborator.write",
              entityType: animalIds.length ? "animal_activity" : "workspace_activity", entityId,
              requestId: typeof res.locals.requestId === "string" ? res.locals.requestId : null,
              metadata: {
                ownerUserId, role: membership.role, method: req.method, path, animalIds, statusCode: res.statusCode,
                fields: typeof req.body === "object" && req.body !== null
                  ? Object.keys(req.body).filter((field) => /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(field)).slice(0, 40)
                  : [],
              },
            },
          }).catch(() => undefined);
        }
      });
    }
    next();
  } catch (error) {
    next(error);
  }
  };
}

export const workspaceAccessGuard = createWorkspaceAccessGuard();
