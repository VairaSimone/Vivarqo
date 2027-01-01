import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../errors/app-error.js";
import { persistentRateLimit } from "../../middleware/persistent-rate-limit.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
  q: z.string().trim().max(120).optional().default(""),
  status: z.enum(["all", "active", "blocked"]).default("all"),
}).strict();

const animalPageSchema = z.object({
  animalsPage: z.coerce.number().int().min(1).max(100_000).default(1),
  animalsPageSize: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

const roleSchema = z.object({
  isPlatformAdmin: z.boolean(),
}).strict();

const accountStatusSchema = z.object({
  accountStatus: z.enum(["active", "blocked"]),
  reason: z.string().trim().max(500).optional().default(""),
}).strict();

function routeUserId(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) {
    throw new AppError(400, "INVALID_USER_ID", "Invalid user id");
  }
  return id;
}

function requestIdFromResponse(res: Parameters<RequestHandler>[1]): string | null {
  return typeof res.locals.requestId === "string" ? res.locals.requestId : null;
}

const requirePlatformAdmin: RequestHandler = async (_req, res, next) => {
  try {
    const auth = res.locals.auth as AuthContext | undefined;
    if (!auth) {
      next(new AppError(401, "AUTHENTICATION_REQUIRED", "Authentication required"));
      return;
    }
    // Re-check the database on every backoffice request. A session must not
    // retain support access after another administrator revokes its role.
    const current = await prisma.user.findFirst({
      where: {
        id: auth.userId,
        isPlatformAdmin: true,
        accountStatus: "active",
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!current) {
      next(new AppError(403, "PLATFORM_ADMIN_REQUIRED", "Platform administrator access required"));
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    next();
  } catch (error) {
    next(error);
  }
};

async function lockAndVerifyActor(tx: Prisma.TransactionClient, actorUserId: string): Promise<void> {
  // A single advisory lock makes the last-admin check serializable across API replicas.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(18362712, 1)`;
  const actor = await tx.user.findFirst({
    where: {
      id: actorUserId,
      isPlatformAdmin: true,
      accountStatus: "active",
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!actor) {
    throw new AppError(403, "PLATFORM_ADMIN_REQUIRED", "Platform administrator access required");
  }
}

export function createPlatformAdminRouter() {
  const router = Router();
  router.use(requireSession, requirePlatformAdmin);
  router.use(persistentRateLimit(120, "platform-admin-support-read"));
  router.get("/users", async (req, res) => {
    const parsed = pageSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid user list filters", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })),
      });
    }
    const auth = res.locals.auth as AuthContext;
    const { page, pageSize, q, status } = parsed.data;
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(status === "active" ? { accountStatus: "active" } : {}),
      ...(status === "blocked" ? { accountStatus: "blocked" } : {}),
      ...(q ? {
        OR: [
          { displayName: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
        ],
      } : {}),
    };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          email: true,
          displayName: true,
          locale: true,
          timezone: true,
          emailVerifiedAt: true,
          accountStatus: true,
          isPlatformAdmin: true,
          createdAt: true,
          subscription: { select: { status: true, currentPeriodEnd: true } },
          _count: {
            select: {
              animals: true,
              documents: true,
              tasks: true,
              feedingSessions: true,
              reproductionCycles: true,
              inventoryItems: true,
              financeEntries: true,
            },
          },
        },
      }),
    ]);
    res.status(200).json({ actorUserId: auth.userId, users, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
  });

  router.get("/users/:id", async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const userId = routeUserId(req.params.id);
    const parsedAnimalPage = animalPageSchema.safeParse(req.query);
    if (!parsedAnimalPage.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid animal pagination", {
        issues: parsedAnimalPage.error.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })),
      });
    }
    const { animalsPage, animalsPageSize } = parsedAnimalPage.data;
    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        email: true,
        displayName: true,
        locale: true,
        timezone: true,
        emailVerifiedAt: true,
        termsAcceptedAt: true,
        termsVersion: true,
        accountStatus: true,
        isPlatformAdmin: true,
        createdAt: true,
        updatedAt: true,
        subscription: {
          select: {
            status: true,
            stripePriceId: true,
            currentPeriodStart: true,
            currentPeriodEnd: true,
            cancelAtPeriodEnd: true,
          },
        },
        _count: {
          select: {
            animals: true,
            documents: true,
            tasks: true,
            feedingSessions: true,
            reproductionCycles: true,
            inventoryItems: true,
            financeEntries: true,
            notifications: true,
          },
        },
      },
    });
    if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");

    const [animals, animalsTotal, feedings, weights, healthRecords, tasks, documents, financeEntries, inventoryItems, qrPurchases] = await Promise.all([
      prisma.animal.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (animalsPage - 1) * animalsPageSize,
        take: animalsPageSize,
        select: {
          id: true,
          name: true,
          identifier: true,
          species: true,
          category: true,
          domainProfile: true,
          morph: true,
          sex: true,
          birthDate: true,
          birthDateEstimated: true,
          acquiredDate: true,
          collectionEntryDate: true,
          originScope: true,
          originType: true,
          originPlace: true,
          previousOwner: true,
          originDescription: true,
          previousBreeder: true,
          locationLabel: true,
          feedingIntervalDays: true,
          status: true,
          notes: true,
          geneticsNotes: true,
          motherDescription: true,
          fatherDescription: true,
          photoKey: true,
          createdAt: true,
          updatedAt: true,
          archivedAt: true,
          _count: {
            select: {
              measurements: true,
              feedingEntries: true,
              weightMeasurements: true,
              shedRecords: true,
              notesHistory: true,
              healthRecords: true,
              documents: true,
              tasks: true,
              reproductiveEvents: true,
              geneticTraits: true,
            },
          },
        },
      }),
      prisma.animal.count({ where: { userId } }),
      prisma.feedingEntry.findMany({
        where: { animal: { is: { userId } } },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true, animalId: true, outcome: true, foodType: true, foodSize: true,
          foodWeightG: true, preyState: true, notes: true, createdAt: true,
          animal: { select: { name: true } },
        },
      }),
      prisma.weightMeasurement.findMany({
        where: { animal: { is: { userId } } },
        orderBy: { measuredAt: "desc" },
        take: 30,
        select: {
          id: true, animalId: true, measuredAt: true, weightG: true, notes: true,
          animal: { select: { name: true } },
        },
      }),
      prisma.healthRecord.findMany({
        where: { animal: { is: { userId } } },
        orderBy: { occurredAt: "desc" },
        take: 30,
        select: {
          id: true, animalId: true, recordType: true, status: true, occurredAt: true,
          title: true, symptoms: true, diagnosis: true, suspectedCondition: true,
          veterinarian: true, clinic: true, medication: true, dosage: true, frequency: true,
          treatmentStartAt: true, treatmentEndAt: true, nextDueAt: true, notes: true,
          animal: { select: { name: true } },
        },
      }),
      prisma.task.findMany({
        where: { userId },
        orderBy: [{ dueAt: "desc" }, { id: "desc" }],
        take: 30,
        select: {
          id: true, animalId: true, title: true, description: true, category: true,
          dueAt: true, status: true, completedAt: true, createdAt: true,
          animal: { select: { name: true } },
        },
      }),
      prisma.document.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true, animalId: true, cycleId: true, originalFilename: true,
          mimeType: true, sizeBytes: true, category: true, note: true,
          expiresAt: true, createdAt: true, deletedAt: true,
          animal: { select: { name: true } },
        },
      }),
      prisma.financeEntry.findMany({
        where: { userId },
        orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
        take: 30,
        select: {
          id: true, animalId: true, entryType: true, occurredOn: true,
          amountCents: true, currency: true, category: true, description: true,
          createdAt: true, animal: { select: { name: true } },
        },
      }),
      prisma.inventoryItem.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: 50,
        select: {
          id: true, name: true, category: true, unit: true, quantityOnHand: true,
          minimumQuantity: true, isActive: true, notes: true, createdAt: true, updatedAt: true,
        },
      }),
      prisma.qrTemplatePurchase.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true, templateId: true, status: true, amountTotal: true, currency: true,
          paidAt: true, unlockedAt: true, createdAt: true,
        },
      }),
    ]);

    // Do not expose private object keys. Support staff can still see whether a
    // profile has a photo and the user-facing document metadata.
    const safeAnimals = animals.map(({ photoKey, ...animal }) => ({ ...animal, hasPhoto: Boolean(photoKey) }));
    await prisma.auditEvent.create({
      data: {
        userId: auth.userId,
        action: "platform_admin.user_viewed",
        entityType: "user",
        entityId: userId,
        requestId: requestIdFromResponse(res),
        metadata: { animalCount: animals.length, animalsPage, animalsPageSize },
      },
    });
    res.status(200).json({
      user,
      animals: safeAnimals,
      animalsPagination: {
        page: animalsPage,
        pageSize: animalsPageSize,
        total: animalsTotal,
        totalPages: Math.ceil(animalsTotal / animalsPageSize),
      },
      recent: {
        feedings,
        weights,
        healthRecords,
        tasks,
        documents: documents.map(({ sizeBytes, ...document }) => ({ ...document, sizeBytes: sizeBytes.toString() })),
        financeEntries: financeEntries.map(({ amountCents, ...entry }) => ({ ...entry, amountCents: amountCents.toString() })),
        inventoryItems,
        qrPurchases,
      },
    });
  });

  router.patch("/users/:id/role", persistentRateLimit(30, "platform-admin-role-change"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const userId = routeUserId(req.params.id);
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", "Invalid platform role update");
    if (userId === auth.userId) {
      throw new AppError(409, "PLATFORM_ADMIN_SELF_CHANGE_DISABLED", "Use another platform administrator to change your own role");
    }
    const result = await prisma.$transaction(async (tx) => {
      await lockAndVerifyActor(tx, auth.userId);
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const target = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { id: true, email: true, isPlatformAdmin: true, accountStatus: true, emailVerifiedAt: true },
      });
      if (!target) throw new AppError(404, "USER_NOT_FOUND", "User not found");
      if (parsed.data.isPlatformAdmin) {
        if (target.accountStatus !== "active") {
          throw new AppError(409, "USER_NOT_ACTIVE", "Unblock the account before granting platform administrator access");
        }
        if (target.emailVerifiedAt === null) {
          throw new AppError(409, "USER_EMAIL_NOT_VERIFIED", "Verify the account email before granting platform administrator access");
        }
      } else if (target.isPlatformAdmin) {
        const activeAdmins = await tx.user.count({
          where: { isPlatformAdmin: true, accountStatus: "active", deletedAt: null },
        });
        if (activeAdmins <= 1) {
          throw new AppError(409, "LAST_PLATFORM_ADMIN", "Promote another administrator before removing the last active platform administrator");
        }
      }
      const updated = await tx.user.update({
        where: { id: userId },
        data: { isPlatformAdmin: parsed.data.isPlatformAdmin },
        select: { id: true, email: true, displayName: true, isPlatformAdmin: true },
      });
      if (target.isPlatformAdmin !== parsed.data.isPlatformAdmin) {
        await tx.auditEvent.create({
          data: {
            userId: auth.userId,
            action: parsed.data.isPlatformAdmin ? "platform_admin.role_granted" : "platform_admin.role_revoked",
            entityType: "user",
            entityId: userId,
            requestId: requestIdFromResponse(res),
            metadata: { previousIsPlatformAdmin: target.isPlatformAdmin, isPlatformAdmin: parsed.data.isPlatformAdmin },
          },
        });
      }
      return updated;
    });
    res.status(200).json({ user: result });
  });

  router.patch("/users/:id/status", persistentRateLimit(30, "platform-admin-account-status"), async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const userId = routeUserId(req.params.id);
    const parsed = accountStatusSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", "Invalid account status update");
    if (userId === auth.userId && parsed.data.accountStatus === "blocked") {
      throw new AppError(409, "PLATFORM_ADMIN_SELF_BLOCK_DISABLED", "You cannot block your own administrator account");
    }
    const result = await prisma.$transaction(async (tx) => {
      await lockAndVerifyActor(tx, auth.userId);
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const target = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { id: true, email: true, displayName: true, accountStatus: true, isPlatformAdmin: true },
      });
      if (!target) throw new AppError(404, "USER_NOT_FOUND", "User not found");
      if (target.isPlatformAdmin && parsed.data.accountStatus === "blocked") {
        throw new AppError(409, "DEMOTE_ADMIN_BEFORE_BLOCKING", "Revoke platform administrator access before blocking this account");
      }
      if (target.accountStatus === parsed.data.accountStatus) return target;

      const updated = await tx.user.update({
        where: { id: userId },
        data: { accountStatus: parsed.data.accountStatus },
        select: { id: true, email: true, displayName: true, accountStatus: true, isPlatformAdmin: true },
      });
      if (parsed.data.accountStatus === "blocked") {
        await tx.userSession.deleteMany({ where: { userId } });
      }
      await tx.auditEvent.create({
        data: {
          userId: auth.userId,
          action: parsed.data.accountStatus === "blocked" ? "platform_admin.user_blocked" : "platform_admin.user_unblocked",
          entityType: "user",
          entityId: userId,
          requestId: requestIdFromResponse(res),
          metadata: {
            previousAccountStatus: target.accountStatus,
            accountStatus: parsed.data.accountStatus,
            reason: parsed.data.reason || null,
          },
        },
      });
      return updated;
    });
    res.status(200).json({ user: result });
  });

  return router;
}
