import { Router, raw } from "express";
import { randomBytes } from "node:crypto";
import { basename, extname } from "node:path";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { logger } from "../../logger.js";
import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { deletePrivateObject, openPrivateObjectStream, storePrivateObject, validatePrivateFile } from "./private-storage.js";
import { assertDocumentCapacity, backfillLegacyPhotoSizes } from "./billing-entitlements.js";

const uploadBody = raw({
  type: ["application/pdf", "image/jpeg", "image/png", "image/webp", "application/octet-stream"],
  limit: "10mb",
});
const shareFields = ["name", "species", "morph", "sex", "birthDate", "photo"] as const;
function parseBody<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", { issues: result.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })) });
  return result.data;
}
function id(value: string | string[] | undefined, label: string): string {
  const result = Array.isArray(value) ? value[0] : value;
  if (!result || !z.string().uuid().safeParse(result).success) throw new AppError(400, "INVALID_ID", `Invalid ${label}`);
  return result;
}
function requestId(res: import("express").Response): string {
  return typeof res.locals.requestId === "string" ? res.locals.requestId : "unknown";
}
function isValidCalendarDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(isValidCalendarDate, "Invalid calendar date");
function safeFilename(raw: string): string {
  let name = raw;
  try { name = decodeURIComponent(raw); } catch { /* keep raw header */ }
  name = basename(name).replace(/[\r\n\0]/g, "").replace(/[^\p{L}\p{N} ._()-]/gu, "_").trim().slice(0, 255);
  if (!name || name === "." || name === "..") return "document";
  return name;
}
const createDocumentSchema = z.object({
  animalId: z.string().uuid().nullable().optional(),
  cycleId: z.string().uuid().nullable().optional(),
  category: z.string().trim().min(1).max(40),
  note: z.string().trim().max(10_000).nullable().optional(),
  expiresAt: dateOnly.nullable().optional(),
  reminderDays: z.coerce.number().int().min(0).max(3650).default(30),
}).strict().refine((v) => Boolean(v.animalId || v.cycleId), "A document must be linked to an animal or a reproduction cycle");

const patchDocumentSchema = z.object({
  category: z.string().trim().min(1).max(40).optional(),
  note: z.string().trim().max(10_000).nullable().optional(),
  expiresAt: dateOnly.nullable().optional(),
  reminderDays: z.number().int().min(0).max(3650).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

function documentReminderDate(expiresAt: Date, reminderDays: number): Date {
  const dueAt = new Date(expiresAt);
  dueAt.setUTCDate(dueAt.getUTCDate() - reminderDays);
  return dueAt;
}

export function createDocumentShareRouter() {
  const router = Router();

  router.get("/document-deletions", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const deletions = await prisma.documentDeletionJob.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true, documentId: true, status: true, attempts: true,
        lastErrorCode: true, createdAt: true, completedAt: true,
        document: { select: { originalFilename: true } },
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ deletions });
  });

  router.get("/documents", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const query = parseBody(z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
      animalId: z.string().uuid().optional(),
      cycleId: z.string().uuid().optional(),
      category: z.string().trim().max(40).optional(),
      q: z.string().trim().max(160).optional(),
      expiry: z.enum(["expired", "expiring", "valid", "no_expiry"]).optional(),
    }), req.query);
    const where: Record<string, unknown> = { userId: auth.userId, deletedAt: null };
    if (query.expiry) {
      const startOfToday = new Date();
      startOfToday.setUTCHours(0, 0, 0, 0);
      const thirtyDaysFromToday = new Date(startOfToday.getTime() + 30 * 24 * 60 * 60 * 1000);
      if (query.expiry === "expired") where.expiresAt = { lt: startOfToday };
      else if (query.expiry === "expiring") where.expiresAt = { gte: startOfToday, lte: thirtyDaysFromToday };
      else if (query.expiry === "valid") where.expiresAt = { gt: thirtyDaysFromToday };
      else where.expiresAt = null;
    }
    if (query.animalId) {
      const owned = await prisma.animal.findFirst({ where: { id: query.animalId, userId: auth.userId }, select: { id: true } });
      if (!owned) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
      where.animalId = query.animalId;
    }
    if (query.cycleId) {
      const owned = await prisma.reproductionCycle.findFirst({ where: { id: query.cycleId, userId: auth.userId }, select: { id: true } });
      if (!owned) throw new AppError(404, "REPRODUCTION_CYCLE_NOT_FOUND", "Reproduction cycle not found");
      where.cycleId = query.cycleId;
    }
    if (query.category) where.category = query.category;
    if (query.q) where.OR = [
      { originalFilename: { contains: query.q, mode: "insensitive" } },
      { category: { contains: query.q, mode: "insensitive" } },
      { note: { contains: query.q, mode: "insensitive" } },
    ];
    const [total, documents] = await Promise.all([
      prisma.document.count({ where: where as never }),
      prisma.document.findMany({
        where: where as never,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true, animalId: true, cycleId: true, originalFilename: true, mimeType: true, sizeBytes: true,
          category: true, note: true, expiresAt: true, reminderDays: true, createdAt: true,
           animal: { select: { id: true, name: true } },
           cycle: { select: { id: true, name: true } },
        },
      }),
    ]);
    // Prisma returns BigInt for sizeBytes; JSON.stringify cannot serialize BigInt.
    // Keep the wire contract consistent with POST/PATCH by exposing an exact decimal string.
    const serializedDocuments = documents.map((document) => ({
      ...document,
      sizeBytes: document.sizeBytes.toString(),
    }));
    res.status(200).json({ documents: serializedDocuments, pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) } });
  });

  router.post("/documents", requireSession, uploadBody, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, "FILE_REQUIRED", "Upload the document bytes as the request body");
    const metadata = parseBody(createDocumentSchema, {
      animalId: req.get("X-Animal-Id") ?? null,
      cycleId: req.get("X-Cycle-Id") ?? null,
      category: req.get("X-Document-Category") ?? "other",
      note: req.get("X-Document-Note") ?? null,
      expiresAt: req.get("X-Document-Expires-At") ?? null,
      reminderDays: req.get("X-Document-Reminder-Days") ?? "30",
    });
    if (metadata.animalId) {
      const animal = await prisma.animal.findFirst({ where: { id: metadata.animalId, userId: auth.userId }, select: { id: true } });
      if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    }
    if (metadata.cycleId) {
      const cycle = await prisma.reproductionCycle.findFirst({ where: { id: metadata.cycleId, userId: auth.userId }, select: { id: true } });
      if (!cycle) throw new AppError(404, "REPRODUCTION_CYCLE_NOT_FOUND", "Reproduction cycle not found");
    }
    const declaredMime = (req.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim();
    const detected = validatePrivateFile(req.body, declaredMime);
    const filename = safeFilename(req.get("X-Document-Name") ?? `document.${detected.extension}`);
    const ext = extname(filename).toLowerCase().replace(".", "");
    const extensionMatch = ext === detected.extension || (ext === "jpeg" && detected.extension === "jpg");
    if (!extensionMatch) throw new AppError(400, "FILE_EXTENSION_MISMATCH", "Filename extension does not match detected content");

    await backfillLegacyPhotoSizes(auth.userId);
    const storageKey = await storePrivateObject("documents", detected.extension as "pdf" | "jpg" | "png" | "webp", req.body);
    try {
      const document = await prisma.$transaction(async (tx) => {
        await assertDocumentCapacity(tx, auth.userId, BigInt(req.body.length));
        const created = await tx.document.create({
          data: {
            userId: auth.userId, animalId: metadata.animalId ?? null, cycleId: metadata.cycleId ?? null,
            originalFilename: filename, storageKey, mimeType: detected.mimeType, sizeBytes: BigInt(req.body.length),
            category: metadata.category,
            note: metadata.note ?? null,
            expiresAt: metadata.expiresAt ? new Date(`${metadata.expiresAt}T00:00:00.000Z`) : null,
            reminderDays: metadata.reminderDays,
          },
          select: {
            id: true, animalId: true, cycleId: true, originalFilename: true, mimeType: true,
            sizeBytes: true, category: true, note: true, expiresAt: true, reminderDays: true, createdAt: true,
          },
        });
        if (created.expiresAt) {
          await tx.task.create({
            data: {
              userId: auth.userId,
              animalId: created.animalId,
              documentId: created.id,
              title: `Scadenza documento: ${created.originalFilename}`.slice(0, 160),
              description: `Il documento ${created.originalFilename} scade il ${created.expiresAt.toISOString().slice(0, 10)}.`,
              category: "custom",
              dueAt: documentReminderDate(created.expiresAt, created.reminderDays),
            },
          });
        }
        await tx.auditEvent.create({ data: { userId: auth.userId, action: "document.created", entityType: "document", entityId: created.id, requestId: requestId(res) } });
        return created;
      });
      res.status(201).json({ document: { ...document, sizeBytes: document.sizeBytes.toString() } });
    } catch (error) {
      try {
        await deletePrivateObject(storageKey);
      } catch {
        logger.error({ storageKey }, "Failed to clean up an uploaded document after database failure");
      }
      throw error;
    }
  });

  router.get("/documents/:id/download", requireSession, async (req, res, next) => {
    const auth = res.locals.auth as AuthContext;
    const documentId = id(req.params.id, "document id");
    const document = await prisma.document.findFirst({
      where: { id: documentId, userId: auth.userId, deletedAt: null },
    });
    if (!document) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");

    const stored = await openPrivateObjectStream(document.storageKey, 10 * 1024 * 1024);
    res.setHeader("Content-Type", document.mimeType);
    if (stored.sizeBytes !== null) res.setHeader("Content-Length", stored.sizeBytes);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(document.originalFilename)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200);

    stored.stream.on("error", (error: Error) => {
      if (res.headersSent) res.destroy(error);
      else next(error);
    });
    res.on("close", () => {
      if (!res.writableEnded) stored.stream.destroy();
    });
    stored.stream.pipe(res);
  });


  router.patch("/documents/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const documentId = id(req.params.id, "document id");
    const input = parseBody(patchDocumentSchema, req.body);
    const existing = await prisma.document.findFirst({
      where: { id: documentId, userId: auth.userId, deletedAt: null },
      select: { id: true, expiresAt: true, reminderDays: true },
    });
    if (!existing) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
    const expirationChanged = input.expiresAt !== undefined || input.reminderDays !== undefined;
    const document = await prisma.$transaction(async (tx) => {
      const updated = await tx.document.update({
        where: { id: documentId },
        data: {
          ...input,
          ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt ? new Date(`${input.expiresAt}T00:00:00.000Z`) : null } : {}),
        },
        select: {
          id: true, animalId: true, cycleId: true, originalFilename: true, mimeType: true,
          sizeBytes: true, category: true, note: true, expiresAt: true, reminderDays: true, createdAt: true,
        },
      });
      if (expirationChanged && updated.expiresAt) {
        const reminderData = {
          userId: auth.userId,
          animalId: updated.animalId,
          title: `Scadenza documento: ${updated.originalFilename}`.slice(0, 160),
          description: `Il documento ${updated.originalFilename} scade il ${updated.expiresAt.toISOString().slice(0, 10)}.`,
          category: "custom",
          dueAt: documentReminderDate(updated.expiresAt, updated.reminderDays),
        };
        await tx.task.upsert({
          where: { documentId },
          create: { ...reminderData, documentId },
          update: { ...reminderData, status: "open", completedAt: null },
        });
      } else if (expirationChanged) {
        await tx.task.deleteMany({ where: { documentId } });
      }
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "document.updated", entityType: "document", entityId: documentId, requestId: requestId(res) },
      });
      return updated;
    });
    res.status(200).json({ document: { ...document, sizeBytes: document.sizeBytes.toString() } });
  });

  router.delete("/documents/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const documentId = id(req.params.id, "document id");
    const deletion = await prisma.$transaction(async (tx) => {
      const document = await tx.document.findFirst({
        where: { id: documentId, userId: auth.userId, deletedAt: null },
        select: { id: true, storageKey: true },
      });
      if (!document) return null;

      const deletedAt = new Date();
      await tx.document.update({ where: { id: documentId }, data: { deletedAt } });
      await tx.task.updateMany({ where: { documentId, status: "open" }, data: { status: "dismissed" } });
      const job = await tx.documentDeletionJob.create({
        data: { userId: auth.userId, documentId, storageKey: document.storageKey, status: "queued", nextAttemptAt: deletedAt },
        select: { id: true, documentId: true, status: true, attempts: true, createdAt: true },
      });
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "document.deletion_queued", entityType: "document", entityId: documentId, requestId: requestId(res) },
      });
      return job;
    });
    if (!deletion) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
    res.status(202).json({ deletion });
  });

  router.post("/document-deletions/:id/retry", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const deletionId = id(req.params.id, "document deletion id");
    const retried = await prisma.documentDeletionJob.updateMany({
      where: { id: deletionId, userId: auth.userId, status: "failed" },
      data: { status: "queued", attempts: 0, nextAttemptAt: new Date(), processingStartedAt: null, leaseToken: null, lastErrorCode: null },
    });
    if (retried.count !== 1) throw new AppError(409, "DOCUMENT_DELETION_NOT_RETRYABLE", "This document deletion is not in a retryable state");
    const deletion = await prisma.documentDeletionJob.findFirst({
      where: { id: deletionId, userId: auth.userId },
      select: { id: true, documentId: true, status: true, attempts: true, createdAt: true },
    });
    res.status(202).json({ deletion });
  });


  router.get("/animals/:id/public-share", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = id(req.params.id, "animal id");
    const animal = await prisma.animal.findFirst({ where: { id: animalId, userId: auth.userId }, select: { id: true } });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    const share = await prisma.publicShare.findFirst({ where: { animalId, userId: auth.userId } });
    if (!share) throw new AppError(404, "PUBLIC_SHARE_NOT_FOUND", "Public share not found");
    res.status(200).json({ share: { ...share, url: share.isEnabled && share.revokedAt === null ? env.APP_ORIGIN + "/public/animals/" + share.slug : null } });
  });

  router.post("/animals/:id/public-share", requireSession, persistentRateLimit(20, "public-share-create"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = id(req.params.id, "animal id");
    const animal = await prisma.animal.findFirst({ where: { id: animalId, userId: auth.userId }, select: { id: true } });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    const input = parseBody(z.object({
      visibleFields: z.array(z.enum(shareFields)).min(1).max(shareFields.length).optional(),
      publicDescription: z.string().trim().max(5000).nullable().optional(),
      isEnabled: z.boolean().optional(),
    }).strict(), req.body ?? {});
    const existing = await prisma.publicShare.findFirst({ where: { animalId, userId: auth.userId } });
    const share = existing
      ? await prisma.publicShare.update({
          where: { id: existing.id },
          data: {
            ...(input.visibleFields ? { visibleFields: input.visibleFields as never } : {}),
            ...(input.publicDescription !== undefined ? { publicDescription: input.publicDescription } : {}),
            ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled, ...(input.isEnabled ? { revokedAt: null } : { revokedAt: new Date() }) } : {}),
          },
        })
      : await prisma.publicShare.create({
          data: {
            userId: auth.userId, animalId, slug: randomBytes(24).toString("base64url"),
            visibleFields: (input.visibleFields ?? ["name", "species", "morph"]) as never,
            publicDescription: input.publicDescription ?? null, isEnabled: input.isEnabled ?? false,
          },
        });
    res.status(201).json({ share: { ...share, url: share.isEnabled && share.revokedAt === null ? env.APP_ORIGIN + "/public/animals/" + share.slug : null } });
  });

  router.patch("/public-shares/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const shareId = id(req.params.id, "public share id");
    const existing = await prisma.publicShare.findFirst({ where: { id: shareId, userId: auth.userId } });
    if (!existing) throw new AppError(404, "PUBLIC_SHARE_NOT_FOUND", "Public share not found");
    const input = parseBody(z.object({
      isEnabled: z.boolean().optional(),
      visibleFields: z.array(z.enum(shareFields)).min(1).max(shareFields.length).optional(),
      publicDescription: z.string().trim().max(5000).nullable().optional(),
      revoke: z.boolean().optional(),
    }).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required"), req.body);
    const share = await prisma.publicShare.update({
      where: { id: shareId },
      data: {
        ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled, ...(input.isEnabled ? { revokedAt: null } : {}) } : {}),
        ...(input.visibleFields ? { visibleFields: input.visibleFields as never } : {}),
        ...(input.publicDescription !== undefined ? { publicDescription: input.publicDescription } : {}),
        ...(input.revoke ? { isEnabled: false, revokedAt: new Date() } : {}),
      },
    });
    res.status(200).json({ share, url: share.isEnabled && share.revokedAt === null ? env.APP_ORIGIN + "/public/animals/" + share.slug : null });
  });

  router.get("/public/animals/:slug", async (req, res) => {
    const slug = req.params.slug;
    if (!slug || !/^[A-Za-z0-9_-]{32}$/.test(slug)) throw new AppError(404, "PUBLIC_PAGE_NOT_FOUND", "Public page not found");
    const share = await prisma.publicShare.findFirst({
      where: { slug, isEnabled: true, revokedAt: null, animal: { is: { archivedAt: null } } },
      select: {
        visibleFields: true,
        publicDescription: true,
        updatedAt: true,
        animal: {
          select: {
            name: true,
            species: true,
            morph: true,
            sex: true,
            birthDate: true,
            photoKey: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!share) throw new AppError(404, "PUBLIC_PAGE_NOT_FOUND", "Public page not found");
    const allowlist = Array.isArray(share.visibleFields) ? share.visibleFields.filter((field): field is string => typeof field === "string" && (shareFields as readonly string[]).includes(field)) : [];
    const animal = share.animal;
    const publicAnimal: Record<string, unknown> = {};
    for (const field of allowlist) {
      switch (field) {
        case "name": publicAnimal.name = animal.name; break;
        case "species": publicAnimal.species = animal.species; break;
        case "morph": if (animal.morph !== null) publicAnimal.morph = animal.morph; break;
        case "sex": publicAnimal.sex = animal.sex; break;
        case "birthDate": if (animal.birthDate !== null) publicAnimal.birthDate = animal.birthDate.toISOString().slice(0, 10); break;
        case "photo": if (animal.photoKey) publicAnimal.photoUrl = "/api/v1/public/animals/" + slug + "/photo?v=" + animal.updatedAt.getTime(); break;
      }
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    res.status(200).json({ animal: publicAnimal, description: share.publicDescription, updatedAt: share.updatedAt });
  });

  return router;
}
