import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { env } from "../../config/env.js";
import { createBrandedEmail, queueEmailMessage } from "../auth/email-outbox.js";

const privacyRequestStatuses = [
  "received",
  "in_review",
  "waiting_for_information",
  "completed",
  "rejected",
] as const;

export const createPrivacyRequestSchema = z.object({
  requestType: z.enum([
    "access",
    "rectification",
    "erasure",
    "restriction",
    "portability",
    "objection",
    "consent_withdrawal",
    "other",
  ]),
  message: z.string().trim().min(10).max(5000),
}).strict();

export const updatePrivacyRequestSchema = z.object({
  status: z.enum(privacyRequestStatuses).optional(),
  assignedToMe: z.boolean().optional(),
  responseMessage: z.string().trim().min(1).max(5000).optional(),
  internalNote: z.string().trim().min(1).max(5000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one update is required");

function parseBody<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Privacy request validation failed", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

function requestIdFromParams(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) {
    throw new AppError(400, "INVALID_ID", "Invalid privacy request id");
  }
  return id;
}

function createPrivacyAdminGuard(adminEmails: Set<string>): RequestHandler {
  return (_req, res, next) => {
    const auth = res.locals.auth as AuthContext | undefined;
    if (!auth) {
      next(new AppError(401, "AUTHENTICATION_REQUIRED", "Authentication required"));
      return;
    }
    if (adminEmails.size === 0) {
      next(new AppError(503, "PRIVACY_ADMIN_NOT_CONFIGURED", "Privacy backoffice access has not been configured"));
      return;
    }
    if (auth.isPlatformAdmin !== true && !adminEmails.has(auth.email.toLowerCase())) {
      next(new AppError(403, "PRIVACY_ADMIN_REQUIRED", "Platform privacy administrator access required"));
      return;
    }
    next();
  };
}

export function createPrivacyRequestsRouter(
  configuredAdminEmails: string[] = env.PRIVACY_ADMIN_EMAILS,
  privacyContactEmail: string | null = env.PRIVACY_CONTACT_EMAIL ?? null,
) {
  const router = Router();
  const adminEmails = new Set(configuredAdminEmails.map((email) => email.trim().toLowerCase()).filter(Boolean));
  const requirePrivacyAdmin = createPrivacyAdminGuard(adminEmails);

  // The contact address is public information, separate from staff access
  // permissions. It is intentionally read from server configuration.
  router.get("/contact", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.status(200).json({ email: privacyContactEmail });
  });

  router.get("/admin/access", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      isPrivacyAdmin: auth.isPlatformAdmin === true || adminEmails.has(auth.email.toLowerCase()),
      userId: auth.userId,
    });
  });

  router.get("/admin", requireSession, requirePrivacyAdmin, async (req, res) => {
    const requestedStatus = typeof req.query.status === "string" ? req.query.status : "all";
    if (requestedStatus !== "all" && !privacyRequestStatuses.includes(requestedStatus as typeof privacyRequestStatuses[number])) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid privacy request status filter");
    }

    const requests = await prisma.privacyRequest.findMany({
      where: requestedStatus === "all" ? {} : { status: requestedStatus },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 200,
      include: {
        user: { select: { id: true, displayName: true, email: true } },
        assignedTo: { select: { id: true, displayName: true, email: true } },
        events: {
          orderBy: { createdAt: "asc" },
          include: { actor: { select: { id: true, displayName: true, email: true } } },
        },
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ requests });
  });

  router.patch("/admin/:id", requireSession, requirePrivacyAdmin, persistentRateLimit(30, "privacy-request-admin-update"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = requestIdFromParams(req.params.id);
    const input = parseBody(updatePrivacyRequestSchema, req.body);

    const updateResult = await prisma.$transaction(async (tx) => {
      // Serialize ownership and status transitions so two staff members cannot
      // take the same unassigned request at the same time.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM privacy_requests WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked.length) throw new AppError(404, "PRIVACY_REQUEST_NOT_FOUND", "Privacy request not found");

      const current = await tx.privacyRequest.findUniqueOrThrow({
        where: { id },
        select: { id: true, status: true, assignedToUserId: true, assignedAt: true },
      });
      const now = new Date();
      let assignedToUserId = current.assignedToUserId;
      let assignedAt = current.assignedAt;
      const events: Array<{
        actorUserId: string;
        eventType: string;
        previousStatus?: string | null;
        newStatus?: string | null;
        publicMessage?: string | null;
        internalNote?: string | null;
      }> = [];

      if (input.assignedToMe === true) {
        if (assignedToUserId && assignedToUserId !== auth.userId) {
          throw new AppError(409, "PRIVACY_REQUEST_ASSIGNED", "This privacy request is assigned to another staff member");
        }
        if (!assignedToUserId) {
          assignedToUserId = auth.userId;
          assignedAt = now;
          events.push({ actorUserId: auth.userId, eventType: "assigned" });
        }
      } else if (input.assignedToMe === false) {
        if (assignedToUserId !== auth.userId) {
          throw new AppError(409, "PRIVACY_REQUEST_NOT_ASSIGNED_TO_YOU", "Only the assigned staff member can release this request");
        }
        assignedToUserId = null;
        assignedAt = null;
        events.push({ actorUserId: auth.userId, eventType: "unassigned" });
      }

      const hasCaseWork = input.status !== undefined || input.responseMessage !== undefined || input.internalNote !== undefined;
      if (hasCaseWork && assignedToUserId !== auth.userId) {
        throw new AppError(409, "PRIVACY_REQUEST_ASSIGNMENT_REQUIRED", "Take ownership of this request before updating its status or notes");
      }

      const nextStatus = input.status ?? current.status;
      if (input.status !== undefined && input.status !== current.status) {
        events.push({
          actorUserId: auth.userId,
          eventType: "status_changed",
          previousStatus: current.status,
          newStatus: nextStatus,
        });
      }
      if (input.responseMessage !== undefined) {
        events.push({ actorUserId: auth.userId, eventType: "public_response", publicMessage: input.responseMessage });
      }
      if (input.internalNote !== undefined) {
        events.push({ actorUserId: auth.userId, eventType: "internal_note", internalNote: input.internalNote });
      }

      const updateData: {
        status?: string;
        assignedToUserId?: string | null;
        assignedAt?: Date | null;
        resolvedAt?: Date | null;
      } = {};
      if (input.status !== undefined) {
        updateData.status = nextStatus;
        updateData.resolvedAt = nextStatus === "completed" || nextStatus === "rejected" ? now : null;
      }
      if (input.assignedToMe !== undefined) {
        updateData.assignedToUserId = assignedToUserId;
        updateData.assignedAt = assignedAt;
      }
      if (Object.keys(updateData).length > 0) {
        await tx.privacyRequest.update({ where: { id }, data: updateData });
      }
      if (events.length > 0) {
        await tx.privacyRequestEvent.createMany({
          data: events.map((event) => ({ requestId: id, ...event })),
        });
      }

      const request = await tx.privacyRequest.findUniqueOrThrow({
        where: { id },
        include: {
          user: { select: { id: true, displayName: true, email: true } },
          assignedTo: { select: { id: true, displayName: true, email: true } },
          events: {
            orderBy: { createdAt: "asc" },
            include: { actor: { select: { id: true, displayName: true, email: true } } },
          },
        },
      });
      return { request, notifyUser: events.some((event) => event.eventType === "status_changed" || event.eventType === "public_response") };
    });

    if (updateResult.notifyUser) {
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findFirst({
          where: { id: updateResult.request.user.id, deletedAt: null, accountStatus: "active" },
          select: { email: true, locale: true },
        });
        if (!user) return;
        const english = user.locale === "en";
        const status = updateResult.request.status;
        const statusLabels: Record<string, [string, string]> = {
          received: ["ricevuta", "received"],
          in_review: ["in lavorazione", "in review"],
          waiting_for_information: ["in attesa di informazioni", "waiting for information"],
          completed: ["completata", "completed"],
          rejected: ["rifiutata", "rejected"],
        };
        const statusLabel = statusLabels[status] ?? [status, status];
        await queueEmailMessage(tx, {
          userId: updateResult.request.user.id,
          to: user.email,
          deliveryKey: "privacy:update:" + id + ":" + updateResult.request.updatedAt.getTime(),
          emailKind: "privacy_request_updated",
          message: createBrandedEmail({
            locale: user.locale,
            title: english ? "An update is available for your privacy request" : "È disponibile un aggiornamento sulla tua richiesta privacy",
            paragraphs: english
              ? ["The status of your privacy request is now: " + statusLabel[1] + ".", "Sign in to Vivarqo to review the update. The email does not contain the request details."]
              : ["Lo stato della tua richiesta privacy è: " + statusLabel[0] + ".", "Accedi a Vivarqo per consultare l'aggiornamento. Questa email non contiene i dettagli della richiesta."],
            actionPath: "/settings/privacy",
          }),
        });
      });
    }

    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ request: updateResult.request });
  });

  router.get("/", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const requests = await prisma.privacyRequest.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        requestType: true,
        message: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
        events: {
          where: { eventType: { in: ["status_changed", "public_response"] } },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            eventType: true,
            previousStatus: true,
            newStatus: true,
            publicMessage: true,
            createdAt: true,
          },
        },
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ requests });
  });

  router.post("/", requireSession, persistentRateLimit(5, "privacy-request-submit"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(createPrivacyRequestSchema, req.body);
    const privacyRequest = await prisma.$transaction(async (tx) => {
      const created = await tx.privacyRequest.create({
        data: {
          userId: auth.userId,
          requestType: input.requestType,
          message: input.message,
        },
      });
      await tx.privacyRequestEvent.create({
        data: {
          requestId: created.id,
          actorUserId: auth.userId,
          eventType: "created",
          newStatus: "received",
        },
      });
      const english = auth.locale === "en";
      await queueEmailMessage(tx, {
        userId: auth.userId,
        to: auth.email,
        deliveryKey: "privacy:received:" + created.id,
        emailKind: "privacy_request_received",
        message: createBrandedEmail({
          locale: auth.locale,
          title: english ? "Your privacy request was received" : "La tua richiesta privacy è stata ricevuta",
          paragraphs: english
            ? ["Vivarqo has received your privacy request.", "You can review its progress from the Privacy area of your account."]
            : ["Vivarqo ha ricevuto la tua richiesta relativa ai dati personali.", "Puoi consultare gli aggiornamenti dalla sezione Privacy del tuo account."],
          actionPath: "/settings/privacy",
        }),
      });
      return tx.privacyRequest.findUniqueOrThrow({
        where: { id: created.id },
        select: {
          id: true,
          requestType: true,
          message: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          resolvedAt: true,
          events: {
            where: { eventType: { in: ["status_changed", "public_response"] } },
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              eventType: true,
              previousStatus: true,
              newStatus: true,
              publicMessage: true,
              createdAt: true,
            },
          },
        },
      });
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(201).json({ request: privacyRequest });
  });

  return router;
}
