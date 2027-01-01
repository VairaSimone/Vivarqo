import { Router } from "express";
import { createOpaqueToken, hashOpaqueToken } from "./token-utils.js";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../db/prisma.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { hasPaidSubscriptionEntitlement } from "../domain/billing-entitlements.js";
import { requireSession, type AuthContext } from "./session.js";
import { createConfiguredEmailSender, type EmailSender } from "./email-sender.js";
import { createBrandedEmail, queueEmailMessage } from "./email-outbox.js";

const collaboratorRole = z.enum(["admin", "operator", "breeding", "viewer"]);
const inviteSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  role: collaboratorRole,
}).strict();
const permissionKeys = [
  "animals:read", "animals:write", "care:read", "care:write", "health:read", "health:write",
  "tasks:read", "tasks:write", "reproduction:read", "reproduction:write", "genetics:read", "genetics:write",
  "ecosystems:read", "ecosystems:write", "companion:read", "companion:write",
  "inventory:read", "inventory:write", "documents:read", "documents:write", "imports:read", "imports:write",
  "home:read", "calendar:read",
] as const;
const permissionsSchema = z.array(z.enum(permissionKeys)).max(permissionKeys.length);
const roleSchema = z.object({ role: collaboratorRole.optional(), permissions: permissionsSchema.nullable().optional() })
  .strict().refine((value) => value.role !== undefined || value.permissions !== undefined, "Role or permissions are required");
const acceptSchema = z.object({ token: z.string().min(32).max(128) }).strict();
const workspaceSchema = z.object({ ownerUserId: z.string().uuid().nullable() }).strict();

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", {
    issues: result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })),
  });
  return result.data;
}
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}
async function assertPremium(ownerUserId: string, hasPremium: (ownerUserId: string) => Promise<boolean>): Promise<void> {
  if (!await hasPremium(ownerUserId)) {
    throw new AppError(403, "PREMIUM_REQUIRED", "An active Premium subscription is required to invite or join a shared workspace", {
      upgradeRequired: true, billingPath: "/billing",
    });
  }
}
function throwCollaboratorLimit(active: number, pending: number): never {
  throw new AppError(403, "COLLABORATOR_LIMIT_REACHED", "The Premium workspace has reached its collaborator limit", {
    limit: env.BILLING_PREMIUM_MAX_COLLABORATORS,
    activeCollaborators: active,
    pendingInvitations: pending,
  });
}
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "P2002";
}

async function writeAudit(userId: string, action: string, entityId: string | null, metadata: Record<string, string | number | boolean | null>, requestId?: string) {
  await prisma.auditEvent.create({
    data: {
      userId, action, entityType: "workspace_collaboration", entityId,
      requestId: requestId ?? null, metadata,
    },
  });
}

export function createCollaboratorRouter(sender?: EmailSender, hasPremium: (ownerUserId: string) => Promise<boolean> = hasPaidSubscriptionEntitlement) {
  const router = Router();
  const emailSender = sender ?? createConfiguredEmailSender();

  router.get("/collaborators/context", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const session = await prisma.userSession.findFirst({
      where: { id: auth.sessionId, userId: auth.userId },
      select: { activeWorkspaceOwnerId: true },
    });
    const ownerUserId = session?.activeWorkspaceOwnerId ?? auth.userId;
    let role: string | null = null;
    let permissions: string[] | null = null;
    let ownerName = auth.displayName;
    if (ownerUserId !== auth.userId) {
      const membership = await prisma.workspaceMembership.findFirst({
        where: { ownerUserId, collaboratorUserId: auth.userId, revokedAt: null },
        select: { role: true, permissions: true, owner: { select: { displayName: true } } },
      });
      if (!membership) {
        await prisma.userSession.updateMany({
          where: { id: auth.sessionId, userId: auth.userId, activeWorkspaceOwnerId: ownerUserId },
          data: { activeWorkspaceOwnerId: null },
        });
        throw new AppError(403, "WORKSPACE_ACCESS_REVOKED", "Access to this workspace is no longer available");
      }
      role = membership.role;
      permissions = Array.isArray(membership.permissions)
        ? membership.permissions.filter((value): value is string => typeof value === "string")
        : null;
      ownerName = membership.owner.displayName;
    }
    // Keep this context endpoint available when the workspace owner's Premium
    // expires so a collaborator can still identify the selected workspace and
    // switch back to their personal one. Workspace data remains protected by
    // workspaceAccessGuard, which enforces the owner's active Premium entitlement.
    const workspacePremiumEnabled = ownerUserId === auth.userId ? null : await hasPremium(ownerUserId);
    const configuration = await prisma.accountConfiguration.findUnique({
      where: { userId: ownerUserId },
      select: { animalCategories: true },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      categories: configuration?.animalCategories ?? [],
      activeWorkspaceOwnerId: session?.activeWorkspaceOwnerId ?? null,
      role,
      permissions,
      ownerName,
      isPersonalWorkspace: ownerUserId === auth.userId,
      workspacePremiumEnabled,
    });
  });

  router.get("/collaborators", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const [memberships, invitations, session, premiumEnabled, platformAdmin] = await Promise.all([
      prisma.workspaceMembership.findMany({
        where: { ownerUserId: auth.userId, revokedAt: null },
        orderBy: { createdAt: "asc" },
        include: { collaborator: { select: { id: true, email: true, displayName: true, locale: true } } },
      }),
      prisma.workspaceInvitation.findMany({
        where: { ownerUserId: auth.userId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
        select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
      }),
      prisma.userSession.findFirst({ where: { id: auth.sessionId, userId: auth.userId }, select: { activeWorkspaceOwnerId: true } }),
      hasPremium(auth.userId),
      prisma.user.findUnique({ where: { id: auth.userId }, select: { isPlatformAdmin: true } }),
    ]);
    const workspaces = await prisma.workspaceMembership.findMany({
      where: { collaboratorUserId: auth.userId, revokedAt: null },
      orderBy: { createdAt: "asc" },
      include: { owner: { select: { id: true, displayName: true, email: true } } },
    });
    const [activity, taskGroups] = await Promise.all([
      prisma.auditEvent.findMany({
        where: { action: "workspace.collaborator.write", OR: [{ userId: auth.userId }, { metadata: { path: ["ownerUserId"], equals: auth.userId } }] },
        orderBy: { createdAt: "desc" }, take: 100,
        include: { user: { select: { id: true, displayName: true, email: true } } },
      }),
      prisma.task.groupBy({ by: ["assignedToUserId", "status"], where: { userId: auth.userId }, _count: { _all: true } }),
    ]);
    const activityAnimalIds = [...new Set(activity.flatMap((event) => {
      const metadata = event.metadata as unknown as Record<string, unknown> | null;
      return Array.isArray(metadata?.animalIds)
        ? metadata.animalIds.filter((value): value is string => typeof value === "string")
        : [];
    }))];
    const activityAnimals = activityAnimalIds.length
      ? await prisma.animal.findMany({ where: { userId: auth.userId, id: { in: activityAnimalIds } }, select: { id: true, name: true } })
      : [];
    const animalById = new Map(activityAnimals.map((animal) => [animal.id, animal]));
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      activity: activity.map((event) => {
        const metadata = event.metadata as unknown as Record<string, unknown> | null;
        const ids = Array.isArray(metadata?.animalIds)
          ? metadata.animalIds.filter((value): value is string => typeof value === "string")
          : [];
        return {
          id: event.id, action: event.action, entityType: event.entityType, entityId: event.entityId,
          createdAt: event.createdAt, actor: event.user, metadata: event.metadata,
          animals: ids.map((id) => animalById.get(id)).filter((animal): animal is { id: string; name: string } => Boolean(animal)),
        };
      }),
      taskCounts: taskGroups.map((item) => ({ assignedToUserId: item.assignedToUserId, status: item.status, count: item._count._all })),
      collaborators: memberships.map((item) => ({
        id: item.id, role: item.role, permissions: Array.isArray(item.permissions) ? item.permissions : null, createdAt: item.createdAt,
        user: item.collaborator,
      })),
      invitations,
      workspaces: workspaces.map((item) => ({
        ownerUserId: item.ownerUserId, role: item.role,
        owner: item.owner, active: session?.activeWorkspaceOwnerId === item.ownerUserId,
      })),
      activeWorkspaceOwnerId: session?.activeWorkspaceOwnerId ?? null,
      premiumEnabled,
      collaboratorLimit: platformAdmin?.isPlatformAdmin === true ? null : env.BILLING_PREMIUM_MAX_COLLABORATORS,
      collaboratorSlotsUsed: memberships.length + invitations.length,
    });
  });

  router.post("/collaborators/invitations", requireSession, persistentRateLimit(10, "workspace-invitations"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(inviteSchema, req.body);
    if (input.email === auth.email.toLowerCase()) throw new AppError(400, "SELF_INVITATION_NOT_ALLOWED", "You cannot invite your own account");
    await assertPremium(auth.userId, hasPremium);

    const now = new Date();
    const token = createOpaqueToken();
    let invitation: { id: string; email: string; role: string; expiresAt: Date };
    try {
      invitation = await prisma.$transaction(async (tx) => {
        // Serialize invitation creation and acceptance against the owner's account row.
        await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${auth.userId}::uuid FOR UPDATE`;
        await tx.workspaceInvitation.updateMany({
          where: { ownerUserId: auth.userId, acceptedAt: null, revokedAt: null, expiresAt: { lte: now } },
          data: { revokedAt: now },
        });
        const activeMember = await tx.workspaceMembership.findFirst({
          where: { ownerUserId: auth.userId, collaborator: { is: { email: input.email } }, revokedAt: null },
          select: { id: true },
        });
        if (activeMember) throw new AppError(409, "COLLABORATOR_ALREADY_ACTIVE", "This account is already a collaborator");
        const existing = await tx.workspaceInvitation.findFirst({
          where: { ownerUserId: auth.userId, email: input.email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          select: { id: true },
        });
        if (existing) throw new AppError(409, "INVITATION_ALREADY_PENDING", "An invitation for this email is already pending");
        const [activeCount, pendingCount] = await Promise.all([
          tx.workspaceMembership.count({ where: { ownerUserId: auth.userId, revokedAt: null } }),
          tx.workspaceInvitation.count({
            where: { ownerUserId: auth.userId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          }),
        ]);
        const platformAdmin = await tx.user.findUnique({
          where: { id: auth.userId },
          select: { isPlatformAdmin: true },
        });
        if (platformAdmin?.isPlatformAdmin !== true &&
            activeCount + pendingCount >= env.BILLING_PREMIUM_MAX_COLLABORATORS) {
          throwCollaboratorLimit(activeCount, pendingCount);
        }
        return tx.workspaceInvitation.create({
          data: {
            ownerUserId: auth.userId, email: input.email, role: input.role,
            tokenHash: hashOpaqueToken(token), expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
          },
          select: { id: true, email: true, role: true, expiresAt: true },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError(409, "INVITATION_ALREADY_PENDING", "An invitation for this email is already pending");
      throw error;
    }
    const url = new URL("/settings/collaborators", env.APP_ORIGIN);
    url.hash = "invite=" + encodeURIComponent(token);
    const isEnglish = auth.locale === "en";
    try {
      await emailSender.send({
        to: input.email,
        subject: isEnglish ? "Invitation to collaborate on Vivarqo" : "Invito a collaborare su Vivarqo",
        html: isEnglish
          ? `<p>${escapeHtml(auth.displayName)} invited you to collaborate in their Vivarqo workspace.</p><p>Sign in or create your account with this email address, then accept the invitation:</p><p><a href="${escapeHtml(url.toString())}">Review invitation</a></p><p>This link expires in 7 days. If you were not expecting it, ignore this email.</p>`
          : `<p>${escapeHtml(auth.displayName)} ti ha invitato a collaborare nel proprio workspace Vivarqo.</p><p>Accedi o crea un account con questo indirizzo email, poi accetta l'invito:</p><p><a href="${escapeHtml(url.toString())}">Visualizza invito</a></p><p>Il link scade tra 7 giorni. Se non aspettavi questo invito, ignora questa email.</p>`,
      });
    } catch {
      await prisma.workspaceInvitation.deleteMany({ where: { id: invitation.id, acceptedAt: null } });
      throw new AppError(503, "INVITATION_EMAIL_FAILED", "The invitation email could not be delivered");
    }
    await writeAudit(auth.userId, "workspace.invitation.created", invitation.id, { email: input.email, role: input.role },
      typeof res.locals.requestId === "string" ? res.locals.requestId : undefined);
    res.status(201).json({ invitation });
  });

  router.delete("/collaborators/invitations/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, "INVALID_ID", "Invalid invitation id");
    const result = await prisma.workspaceInvitation.updateMany({
      where: { id: id.data, ownerUserId: auth.userId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new AppError(404, "INVITATION_NOT_FOUND", "Pending invitation not found");
    await writeAudit(auth.userId, "workspace.invitation.revoked", id.data, {});
    res.status(204).send();
  });

  router.patch("/collaborators/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, "INVALID_ID", "Invalid collaborator id");
    const input = parse(roleSchema, req.body);
    const existing = await prisma.workspaceMembership.findFirst({
      where: { id: id.data, ownerUserId: auth.userId, revokedAt: null },
      select: { id: true, role: true, permissions: true, collaboratorUserId: true },
    });
    if (!existing) throw new AppError(404, "COLLABORATOR_NOT_FOUND", "Collaborator not found");
    const updateData: Record<string, unknown> = {};
    if (input.role !== undefined) {
      updateData.role = input.role;
      if (input.permissions === undefined) updateData.permissions = Prisma.DbNull;
    }
    if (input.permissions !== undefined) updateData.permissions = input.permissions === null ? Prisma.DbNull : input.permissions as Prisma.InputJsonValue;
    const effectiveRole = input.role ?? existing.role;
    const effectivePermissions = input.permissions !== undefined
      ? input.permissions
      : input.role !== undefined ? null : existing.permissions;
    const canManageTasks = effectivePermissions === null
      ? ["admin", "operator"].includes(effectiveRole)
      : Array.isArray(effectivePermissions) && effectivePermissions.includes("tasks:write");
    const updated = await prisma.$transaction(async (tx) => {
      const membership = await tx.workspaceMembership.update({ where: { id: id.data }, data: updateData as never, select: { id: true, role: true, permissions: true } });
      if (!canManageTasks) {
        await tx.task.updateMany({
          where: { userId: auth.userId, assignedToUserId: existing.collaboratorUserId },
          data: { assignedToUserId: null },
        });
      }
      return membership;
    });
    await writeAudit(auth.userId, input.role !== undefined ? "workspace.collaborator.role_changed" : "workspace.collaborator.permissions_changed", id.data, {
      role: updated.role, customPermissions: updated.permissions !== null, permissionsCount: Array.isArray(updated.permissions) ? updated.permissions.length : 0,
    });
    const permissionsChanged = input.permissions !== undefined &&
      JSON.stringify(existing.permissions) !== JSON.stringify(updated.permissions);
    const roleChanged = input.role !== undefined && input.role !== existing.role;
    if (permissionsChanged || roleChanged) {
      await prisma.$transaction(async (tx) => {
        const collaborator = await tx.user.findFirst({
          where: { id: existing.collaboratorUserId, deletedAt: null, accountStatus: "active" },
          select: { email: true, locale: true },
        });
        if (!collaborator) return;
        const english = collaborator.locale === "en";
        await queueEmailMessage(tx, {
          userId: existing.collaboratorUserId,
          to: collaborator.email,
          deliveryKey: "collaboration:permissions-changed:" + id.data + ":" + Date.now(),
          emailKind: "collaboration_permissions_changed",
          requiresOptIn: true,
          preferenceCategory: "collaboration",
          message: createBrandedEmail({
            locale: collaborator.locale,
            title: english ? "Your Vivarqo workspace access changed" : "I tuoi permessi nel workspace Vivarqo sono cambiati",
            paragraphs: english
              ? ["The owner changed your role or permissions in a shared Vivarqo workspace.", "Sign in to review the workspace access currently assigned to your account."]
              : ["Il proprietario ha modificato il tuo ruolo o i tuoi permessi in un workspace Vivarqo condiviso.", "Accedi per verificare gli accessi attualmente assegnati al tuo account."],
            actionPath: "/settings/collaborators",
          }),
        });
      });
    }
    res.status(200).json({ id: updated.id, role: updated.role, permissions: Array.isArray(updated.permissions) ? updated.permissions : null });
  });

  router.delete("/collaborators/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, "INVALID_ID", "Invalid collaborator id");
    const membership = await prisma.workspaceMembership.findFirst({
      where: { id: id.data, ownerUserId: auth.userId, revokedAt: null },
      select: { collaboratorUserId: true },
    });
    if (!membership) throw new AppError(404, "COLLABORATOR_NOT_FOUND", "Collaborator not found");
    const now = new Date();
    await prisma.$transaction([
      prisma.workspaceMembership.update({ where: { id: id.data }, data: { revokedAt: now } }),
      prisma.task.updateMany({ where: { userId: auth.userId, assignedToUserId: membership.collaboratorUserId }, data: { assignedToUserId: null } }),
      prisma.userSession.updateMany({
        where: { userId: membership.collaboratorUserId, activeWorkspaceOwnerId: auth.userId },
        data: { activeWorkspaceOwnerId: null },
      }),
      prisma.auditEvent.create({
        data: { userId: auth.userId, action: "workspace.collaborator.revoked", entityType: "workspace_collaboration", entityId: id.data },
      }),
    ]);
    await prisma.$transaction(async (tx) => {
      const collaborator = await tx.user.findFirst({
        where: { id: membership.collaboratorUserId, deletedAt: null, accountStatus: "active" },
        select: { email: true, locale: true },
      });
      if (!collaborator) return;
      const english = collaborator.locale === "en";
      await queueEmailMessage(tx, {
        userId: membership.collaboratorUserId,
        to: collaborator.email,
        deliveryKey: "collaboration:revoked:" + id.data,
        emailKind: "collaboration_access_revoked",
        requiresOptIn: true,
        preferenceCategory: "collaboration",
        message: createBrandedEmail({
          locale: collaborator.locale,
          title: english ? "Your Vivarqo workspace access was removed" : "Il tuo accesso al workspace Vivarqo è stato revocato",
          paragraphs: english
            ? ["The workspace owner removed your collaborator access. You can no longer view or manage that workspace."]
            : ["Il proprietario del workspace ha revocato il tuo accesso come collaboratore. Non puoi più visualizzare o gestire quel workspace."],
          actionPath: "/settings/collaborators",
        }),
      });
    });
    res.status(204).send();
  });

  router.post("/collaborators/accept", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(acceptSchema, req.body);
    const now = new Date();
    const tokenHash = hashOpaqueToken(input.token);
    const invitation = await prisma.workspaceInvitation.findUnique({ where: { tokenHash } });
    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= now) {
      throw new AppError(404, "INVITATION_INVALID", "The invitation is invalid or has expired");
    }
    if (invitation.email.toLowerCase() !== auth.email.toLowerCase()) {
      throw new AppError(403, "INVITATION_EMAIL_MISMATCH", "Sign in with the email address that received the invitation");
    }
    await assertPremium(invitation.ownerUserId, hasPremium);
    if (invitation.ownerUserId === auth.userId) throw new AppError(400, "SELF_INVITATION_NOT_ALLOWED", "You cannot join your own workspace");

    await prisma.$transaction(async (tx) => {
      // Serialize acceptance with other pending invitations for this owner.
      await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${invitation.ownerUserId}::uuid FOR UPDATE`;
      const existingMembership = await tx.workspaceMembership.findUnique({
        where: {
          ownerUserId_collaboratorUserId: {
            ownerUserId: invitation.ownerUserId,
            collaboratorUserId: auth.userId,
          },
        },
        select: { revokedAt: true },
      });
      if (!existingMembership || existingMembership.revokedAt !== null) {
        const [activeCount, pendingCount] = await Promise.all([
          tx.workspaceMembership.count({ where: { ownerUserId: invitation.ownerUserId, revokedAt: null } }),
          tx.workspaceInvitation.count({
            where: { ownerUserId: invitation.ownerUserId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          }),
        ]);
        const owner = await tx.user.findUnique({
          where: { id: invitation.ownerUserId },
          select: { isPlatformAdmin: true },
        });
        if (owner?.isPlatformAdmin !== true && activeCount >= env.BILLING_PREMIUM_MAX_COLLABORATORS) {
          throwCollaboratorLimit(activeCount, pendingCount);
        }
      }
      const claimed = await tx.workspaceInvitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1) throw new AppError(409, "INVITATION_ALREADY_USED", "This invitation has already been used");
      await tx.workspaceMembership.upsert({
        where: { ownerUserId_collaboratorUserId: { ownerUserId: invitation.ownerUserId, collaboratorUserId: auth.userId } },
        create: { ownerUserId: invitation.ownerUserId, collaboratorUserId: auth.userId, role: invitation.role },
        update: { role: invitation.role, permissions: Prisma.DbNull, revokedAt: null },
      });
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "workspace.invitation.accepted", entityType: "workspace_collaboration", entityId: invitation.id,
          metadata: { ownerUserId: invitation.ownerUserId, role: invitation.role } },
      });
    });
    await prisma.$transaction(async (tx) => {
      const owner = await tx.user.findFirst({
        where: { id: invitation.ownerUserId, deletedAt: null, accountStatus: "active" },
        select: { email: true, locale: true },
      });
      if (!owner) return;
      const english = owner.locale === "en";
      await queueEmailMessage(tx, {
        userId: invitation.ownerUserId,
        to: owner.email,
        deliveryKey: "collaboration:invitation-accepted:" + invitation.id,
        emailKind: "collaboration_invitation_accepted",
        requiresOptIn: true,
        preferenceCategory: "collaboration",
        message: createBrandedEmail({
          locale: owner.locale,
          title: english ? "Your Vivarqo invitation was accepted" : "Il tuo invito Vivarqo è stato accettato",
          paragraphs: english
            ? ["A collaborator accepted your workspace invitation.", "You can review collaborators and their permissions in workspace settings."]
            : ["Un collaboratore ha accettato il tuo invito al workspace.", "Puoi consultare i collaboratori e i relativi permessi nelle impostazioni del workspace."],
          actionPath: "/settings/collaborators",
        }),
      });
    });
    res.status(200).json({ ownerUserId: invitation.ownerUserId, role: invitation.role });
  });

  router.post("/collaborators/leave", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(workspaceSchema, req.body);
    if (!input.ownerUserId) throw new AppError(400, "INVALID_WORKSPACE", "Choose the workspace you want to leave");
    const membership = await prisma.workspaceMembership.findFirst({
      where: { ownerUserId: input.ownerUserId, collaboratorUserId: auth.userId, revokedAt: null },
      select: { id: true },
    });
    if (!membership) throw new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
    const now = new Date();
    await prisma.$transaction([
      prisma.workspaceMembership.update({ where: { id: membership.id }, data: { revokedAt: now } }),
      prisma.task.updateMany({ where: { userId: input.ownerUserId, assignedToUserId: auth.userId }, data: { assignedToUserId: null } }),
      prisma.userSession.updateMany({
        where: { userId: auth.userId, activeWorkspaceOwnerId: input.ownerUserId },
        data: { activeWorkspaceOwnerId: null },
      }),
      prisma.auditEvent.create({
        data: { userId: auth.userId, action: "workspace.collaborator.left", entityType: "workspace_collaboration", entityId: membership.id,
          metadata: { ownerUserId: input.ownerUserId } },
      }),
    ]);
    res.status(204).send();
  });

  router.post("/collaborators/active-workspace", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(workspaceSchema, req.body);
    if (input.ownerUserId) {
      if (input.ownerUserId === auth.userId) throw new AppError(400, "INVALID_WORKSPACE", "Use null to return to your personal workspace");
      const membership = await prisma.workspaceMembership.findFirst({
        where: { ownerUserId: input.ownerUserId, collaboratorUserId: auth.userId, revokedAt: null },
        select: { id: true },
      });
      if (!membership) throw new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
      await assertPremium(input.ownerUserId, hasPremium);
    }
    const result = await prisma.userSession.updateMany({
      where: { id: auth.sessionId, userId: auth.userId },
      data: { activeWorkspaceOwnerId: input.ownerUserId },
    });
    if (!result.count) throw new AppError(401, "SESSION_EXPIRED", "Session expired");
    res.status(200).json({ activeWorkspaceOwnerId: input.ownerUserId });
  });

  return router;
}
