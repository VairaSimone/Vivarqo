import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import {
  createReminderRuleSchema,
  createTaskSchema,
  parseBody,
  patchReminderRuleSchema,
  patchTaskSchema,
  reminderListQuerySchema,
  taskListQuerySchema,
} from "./operations.schemas.js";
import { snakeBeeImportTaskDescription } from "../domain/snakebee-import-format.js";
import { addDaysAtLocalTime, localDateFor, parseDateBound } from "./time.js";

function requestId(res: Response): string {
  return typeof res.locals.requestId === "string" ? res.locals.requestId : "unknown";
}
function nextOccurrenceAt(dueAt: Date, intervalDays: number, now: Date, timezone: string): Date {
  let nextDueAt = addDaysAtLocalTime(dueAt, intervalDays, timezone);
  if (nextDueAt <= now) {
    const nextLocalDate = localDateFor(nextDueAt, timezone);
    const nowLocalDate = localDateFor(now, timezone);
    const nextLocalMidnight = Date.parse(`${nextLocalDate}T00:00:00.000Z`);
    const nowLocalMidnight = Date.parse(`${nowLocalDate}T00:00:00.000Z`);
    const daysBehind = Math.max(0, Math.floor((nowLocalMidnight - nextLocalMidnight) / 86_400_000));
    const missedIntervals = Math.floor(daysBehind / intervalDays);
    if (missedIntervals > 0) {
      nextDueAt = addDaysAtLocalTime(nextDueAt, missedIntervals * intervalDays, timezone);
    }
    if (nextDueAt <= now) nextDueAt = addDaysAtLocalTime(nextDueAt, intervalDays, timezone);
  }
  return nextDueAt;
}
async function lockReminderRule(tx: Pick<typeof prisma, "$queryRaw">, userId: string, reminderRuleId: string): Promise<void> {
  await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM reminder_rules WHERE id = ${reminderRuleId}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
}
function routeId(value: string | string[] | undefined, name: string): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) throw new AppError(400, "INVALID_ID", `Invalid ${name}`);
  return id;
}
async function assertOwnedAnimal(userId: string, animalId: string | null | undefined) {
  if (animalId == null) return;
  const animal = await prisma.animal.findFirst({ where: { id: animalId, userId } });
  if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
  if (animal.status !== "active" || animal.archivedAt !== null) {
    throw new AppError(409, "ANIMAL_NOT_ACTIVE", "Tasks and reminders can only be associated with active animals");
  }
}

async function assertTaskAssignee(tx: Pick<typeof prisma, "$queryRaw">, userId: string, assigneeUserId: string | null | undefined): Promise<void> {
  if (assigneeUserId == null || assigneeUserId === userId) return;
  const memberships = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM workspace_memberships
    WHERE owner_user_id = ${userId}::uuid
      AND collaborator_user_id = ${assigneeUserId}::uuid
      AND revoked_at IS NULL
      AND ((permissions IS NULL AND role IN ('admin', 'operator')) OR permissions @> '["tasks:write"]'::jsonb)
    FOR UPDATE
  `;
  if (!memberships.length) throw new AppError(400, "TASK_ASSIGNEE_NOT_IN_WORKSPACE", "The assignee must belong to this workspace");
}

export function createTasksRouter() {
  const router = Router();

  router.get("/assignees", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const [owner, memberships] = await Promise.all([
      prisma.user.findUnique({ where: { id: auth.userId }, select: { id: true, displayName: true, email: true } }),
      prisma.workspaceMembership.findMany({
        where: { ownerUserId: auth.userId, revokedAt: null }, orderBy: { createdAt: "asc" },
        include: { collaborator: { select: { id: true, displayName: true, email: true } } },
      }),
    ]);
    const assignableMemberships = memberships.filter((item) => Array.isArray(item.permissions)
      ? item.permissions.includes("tasks:write")
      : ["admin", "operator"].includes(item.role));
    const members = [
      ...(owner ? [{ id: owner.id, displayName: owner.displayName, email: owner.email, isOwner: true }] : []),
      ...assignableMemberships.map((item) => ({ id: item.collaborator.id, displayName: item.collaborator.displayName, email: item.collaborator.email, isOwner: false })),
    ];
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ members });
  });

  router.get("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const query = parseBody(taskListQuerySchema, req.query);
    const where: Record<string, unknown> = { userId: auth.userId };
    if (query.status !== "all") where.status = query.status;
    if (query.category) where.category = query.category;
    if (query.assignedTo === "mine") where.assignedToUserId = auth.actorUserId ?? auth.userId;
    if (query.assignedTo === "unassigned") where.assignedToUserId = null;
    if (query.animalId) {
      const animal = await prisma.animal.findFirst({ where: { id: query.animalId, userId: auth.userId }, select: { id: true } });
      if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
      where.animalId = query.animalId;
    }
    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: "insensitive" } },
        { description: { contains: query.q, mode: "insensitive" } },
        { animal: { is: { name: { contains: query.q, mode: "insensitive" } } } },
        { animal: { is: { identifier: { contains: query.q, mode: "insensitive" } } } },
      ];
    }
    const from = parseDateBound(query.from, auth.timezone);
    const to = parseDateBound(query.to, auth.timezone, true);
    if (from || to) {
      const dueAt: Record<string, Date> = {};
      if (from) dueAt.gte = from;
      if (to) dueAt.lt = to;
      where.dueAt = dueAt;
    }
    const [total, tasks] = await Promise.all([
      prisma.task.count({ where: where as never }),
      prisma.task.findMany({
        where: where as never,
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          animal: { select: { id: true, name: true, identifier: true, species: true } },
          assignedTo: { select: { id: true, displayName: true, email: true } },
          reminderRule: { select: { id: true, intervalDays: true, isEnabled: true } },
        },
      }),
    ]);
    res.status(200).json({
      tasks,
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    });
  });

  router.post("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(createTaskSchema, req.body);
    await assertOwnedAnimal(auth.userId, input.animalId);
    const task = await prisma.$transaction(async (tx) => {
      await assertTaskAssignee(tx, auth.userId, input.assignedToUserId);
      const created = await tx.task.create({
        data: {
          userId: auth.userId,
          title: input.title,
          description: input.description ?? null,
          category: input.category,
          dueAt: new Date(input.dueAt),
          animalId: input.animalId ?? null,
          assignedToUserId: input.assignedToUserId ?? null,
        },
        include: { animal: { select: { id: true, name: true, identifier: true, species: true } }, assignedTo: { select: { id: true, displayName: true, email: true } } },
      });
      await tx.auditEvent.create({
        data: { userId: auth.actorUserId ?? auth.userId, action: "task.created", entityType: "task", entityId: created.id, requestId: requestId(res), metadata: { ownerUserId: auth.userId, assignedToUserId: input.assignedToUserId ?? null } },
      });
      return created;
    });
    res.status(201).json({ task });
  });

  router.patch("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id, "task id");
    const input = parseBody(patchTaskSchema, req.body);
    if (input.animalId !== undefined) await assertOwnedAnimal(auth.userId, input.animalId);
    const data: Record<string, unknown> = { ...input };
    if (input.dueAt) data.dueAt = new Date(input.dueAt);
    const updated = await prisma.$transaction(async (tx) => {
      const initial = await tx.task.findFirst({ where: { id, userId: auth.userId } });
      if (!initial) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
      if (initial.reminderRuleId) await lockReminderRule(tx, auth.userId, initial.reminderRuleId);
      const existing = await tx.task.findFirst({ where: { id, userId: auth.userId } });
      if (!existing) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
      if (input.assignedToUserId !== undefined) await assertTaskAssignee(tx, auth.userId, input.assignedToUserId);
      if (existing.companionCareRecordId && ("status" in input || "category" in input || "animalId" in input)) {
        throw new AppError(409, "CARE_TASK_MANAGED_BY_RECORD", "Change status, category and animal from the care record");
      }
      if (existing.status === "completed" && ("status" in input || "dueAt" in input)) {
        throw new AppError(409, "TASK_ALREADY_COMPLETED", "Completed tasks are historical records and cannot be reopened or rescheduled");
      }
      if (existing.status !== "open" && input.status === "open" && existing.reminderRuleId) {
        const linkedRule = await tx.reminderRule.findFirst({
          where: { id: existing.reminderRuleId, userId: auth.userId },
          select: { isEnabled: true },
        });
        if (!linkedRule?.isEnabled) {
          throw new AppError(409, "REMINDER_RULE_DISABLED", "A task linked to a disabled reminder rule cannot be reopened");
        }
        const otherOpenTask = await tx.task.findFirst({
          where: { userId: auth.userId, reminderRuleId: existing.reminderRuleId, status: "open", id: { not: id } },
          select: { id: true },
        });
        if (otherOpenTask) {
          throw new AppError(409, "REMINDER_OCCURRENCE_ALREADY_OPEN", "This reminder already has an open occurrence");
        }
      }
      const task = await tx.task.update({
        where: { id }, data: data as never,
        include: { animal: { select: { id: true, name: true, identifier: true, species: true } }, assignedTo: { select: { id: true, displayName: true, email: true } } },
      });
      if (existing.companionCareRecordId) {
        await tx.companionCareRecord.updateMany({
          where: { id: existing.companionCareRecordId, userId: auth.userId, deletedAt: null },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.description !== undefined ? { notes: input.description } : {}),
            ...(input.dueAt !== undefined ? { nextDueAt: new Date(input.dueAt), completedAt: null } : {}),
          },
        });
      }
      let nextTaskCreated = false;
      if (existing.reminderRuleId && (existing.status === "open" || input.status === "open")) {
        const rule = await tx.reminderRule.findFirst({
          where: { id: existing.reminderRuleId, userId: auth.userId, isEnabled: true },
        });
        if (rule) {
          await tx.reminderRule.update({
            where: { id: rule.id },
            data: {
              title: input.title ?? rule.title,
              description: input.description !== undefined ? input.description : rule.description,
              category: input.category ?? rule.category,
              animalId: input.animalId !== undefined ? input.animalId : rule.animalId,
              nextDueAt: input.dueAt ? new Date(input.dueAt) : (existing.status !== "open" && input.status === "open" ? task.dueAt : rule.nextDueAt),
            },
          });
          if (input.status === "dismissed") {
            const nextDueAt = nextOccurrenceAt(task.dueAt, rule.intervalDays, new Date(), auth.timezone);
            await tx.reminderRule.update({ where: { id: rule.id }, data: { nextDueAt } });
            await tx.task.create({
              data: {
                userId: auth.userId,
                animalId: input.animalId !== undefined ? input.animalId : rule.animalId,
                title: input.title ?? rule.title,
                description: input.description !== undefined ? input.description : rule.description,
                category: input.category ?? rule.category,
                dueAt: nextDueAt,
                reminderRuleId: rule.id,
                assignedToUserId: input.assignedToUserId !== undefined ? input.assignedToUserId : existing.assignedToUserId,
              },
            });
            nextTaskCreated = true;
          }
        }
      }
      await tx.auditEvent.create({
        data: { userId: auth.actorUserId ?? auth.userId, action: "task.updated", entityType: "task", entityId: id, requestId: requestId(res), metadata: { ownerUserId: auth.userId, fields: Object.keys(input), nextOccurrenceCreated: nextTaskCreated, assignedToUserId: input.assignedToUserId ?? existing.assignedToUserId } },
      });
      return task;
    });
    res.status(200).json({ task: updated });
  });

  router.post("/:id/complete", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id, "task id");
    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const initial = await tx.task.findFirst({ where: { id, userId: auth.userId } });
      if (!initial) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
      if (initial.reminderRuleId) await lockReminderRule(tx, auth.userId, initial.reminderRuleId);
      const existing = await tx.task.findFirst({ where: { id, userId: auth.userId } });
      if (!existing) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
      if (existing.status !== "open") throw new AppError(409, "TASK_NOT_OPEN", "Only open tasks can be completed");

      const claimed = await tx.task.updateMany({
        where: { id, userId: auth.userId, status: "open" },
        data: { status: "completed", completedAt: now },
      });
      if (claimed.count !== 1) throw new AppError(409, "TASK_NOT_OPEN", "The task has already been completed or dismissed");
      if (existing.companionCareRecordId) {
        await tx.companionCareRecord.updateMany({
          where: { id: existing.companionCareRecordId, userId: auth.userId, deletedAt: null },
          data: { completedAt: now },
        });
      }

      let nextTask: unknown = null;
      let nextDueAt: Date | null = null;
      if (existing.reminderRuleId) {
        const rule = await tx.reminderRule.findFirst({
          where: { id: existing.reminderRuleId, userId: auth.userId, isEnabled: true },
        });
        if (rule) {
          nextDueAt = nextOccurrenceAt(existing.dueAt, rule.intervalDays, now, auth.timezone);
          if (!existing.companionCareRecordId) {
            const template = await tx.companionCareRecord.findFirst({ where: { userId: auth.userId, reminderRuleId: rule.id, deletedAt: null } });
            if (template) {
              await tx.companionCareRecord.create({ data: {
                userId: auth.userId, animalId: existing.animalId!, kind: template.kind,
                title: template.title, occurredAt: now, nextDueAt, completedAt: now,
                provider: template.provider, clinic: template.clinic, dosage: template.dosage,
                frequency: template.frequency, notes: template.notes,
                treatmentStartAt: template.treatmentStartAt, treatmentEndAt: template.treatmentEndAt,
                isOngoing: false,
              } });
            }
          }
          await tx.reminderRule.update({
            where: { id: rule.id },
            data: { nextDueAt },
          });
          nextTask = await tx.task.create({
            data: {
              userId: auth.userId,
              animalId: existing.animalId,
              title: rule.title,
              category: rule.category,
              description: rule.description,
              dueAt: nextDueAt,
              status: "open",
              reminderRuleId: rule.id,
              assignedToUserId: existing.assignedToUserId,
            },
          });
        }
      }
      await tx.auditEvent.create({
        data: {
          userId: auth.actorUserId ?? auth.userId,
          action: "task.completed",
          entityType: "task",
          entityId: id,
          requestId: requestId(res),
          metadata: { ownerUserId: auth.userId, nextOccurrenceCreated: Boolean(nextTask), assignedToUserId: existing.assignedToUserId ?? null },
        },
      });
      const task = await tx.task.findFirstOrThrow({
        where: { id, userId: auth.userId },
        include: { animal: { select: { id: true, name: true } }, assignedTo: { select: { id: true, displayName: true, email: true } } },
      });
      return { task, nextTask, nextDueAt };
    });
    res.status(200).json(result);
  });

  router.get("/reminder-rules", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const query = parseBody(reminderListQuerySchema, req.query);
    const where: Record<string, unknown> = { userId: auth.userId };
    if (query.enabled !== "all") where.isEnabled = query.enabled === "true";
    const [total, rules] = await Promise.all([
      prisma.reminderRule.count({ where: where as never }),
      prisma.reminderRule.findMany({
        where: where as never,
        orderBy: [{ nextDueAt: "asc" }, { createdAt: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { animal: { select: { id: true, name: true, identifier: true } } },
      }),
    ]);
    res.status(200).json({
      reminderRules: rules,
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    });
  });

  router.post("/reminder-rules", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(createReminderRuleSchema, req.body);
    await assertOwnedAnimal(auth.userId, input.animalId);
    const result = await prisma.$transaction(async (tx) => {
      const rule = await tx.reminderRule.create({
        data: {
          userId: auth.userId,
          title: input.title,
          description: input.description ?? null,
          category: input.category,
          intervalDays: input.intervalDays,
          nextDueAt: new Date(input.nextDueAt),
          animalId: input.animalId ?? null,
          isEnabled: input.isEnabled,
        },
      });
      const task = input.isEnabled ? await tx.task.create({
        data: {
          userId: auth.userId,
          animalId: input.animalId ?? null,
          title: input.title,
          description: input.description ?? null,
          category: input.category,
          dueAt: new Date(input.nextDueAt),
          reminderRuleId: rule.id,
        },
      }) : null;
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "reminder_rule.created", entityType: "reminder_rule", entityId: rule.id, requestId: requestId(res) },
      });
      return { rule, task };
    });
    res.status(201).json(result);
  });

  router.patch("/reminder-rules/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id, "reminder rule id");
    const input = parseBody(patchReminderRuleSchema, req.body);
    const existing = await prisma.reminderRule.findFirst({ where: { id, userId: auth.userId } });
    if (!existing) throw new AppError(404, "REMINDER_RULE_NOT_FOUND", "Reminder rule not found");
    if (input.animalId !== undefined) await assertOwnedAnimal(auth.userId, input.animalId);
    const result = await prisma.$transaction(async (tx) => {
      await lockReminderRule(tx, auth.userId, id);
      const rule = await tx.reminderRule.update({
        where: { id },
        data: {
          ...input,
          ...(input.nextDueAt ? { nextDueAt: new Date(input.nextDueAt) } : {}),
        } as never,
      });
      const openTask = await tx.task.findFirst({
        where: { userId: auth.userId, reminderRuleId: id, status: "open" },
        orderBy: { dueAt: "asc" },
      });
      if (!rule.isEnabled) {
        await tx.task.updateMany({
          where: { userId: auth.userId, reminderRuleId: id, status: "open" },
          data: { status: "dismissed" },
        });
      } else if (openTask) {
        await tx.task.update({
          where: { id: openTask.id },
          data: {
            title: rule.title,
            description: rule.description,
            category: rule.category,
            dueAt: rule.nextDueAt,
            animalId: rule.animalId,
          },
        });
      } else {
        await tx.task.create({
          data: {
            userId: auth.userId,
            title: rule.title,
            description: rule.description,
            category: rule.category,
            dueAt: rule.nextDueAt,
            animalId: rule.animalId,
            reminderRuleId: rule.id,
          },
        });
      }
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "reminder_rule.updated", entityType: "reminder_rule", entityId: id, requestId: requestId(res), metadata: { fields: Object.keys(input) } },
      });
      return rule;
    });
    res.status(200).json({ reminderRule: result });
  });

  router.delete("/reminder-rules/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id, "reminder rule id");
    const existing = await prisma.reminderRule.findFirst({ where: { id, userId: auth.userId } });
    if (!existing) throw new AppError(404, "REMINDER_RULE_NOT_FOUND", "Reminder rule not found");
    const rule = await prisma.$transaction(async (tx) => {
      await lockReminderRule(tx, auth.userId, id);
      // Deleting an animal reminder removes the animal association, not the
      // reminder's audit trail. Keep historical occurrences, dismiss open ones,
      // and detach them so they no longer prevent permanent animal deletion.
      const independentTasks = {
        userId: auth.userId,
        reminderRuleId: id,
        companionCareRecordId: null,
        healthRecordId: null,
        documentId: null,
      };
      await tx.task.updateMany({
        where: { ...independentTasks, status: "open" },
        data: { status: "dismissed", animalId: null },
      });
      await tx.task.updateMany({
        where: { ...independentTasks, status: { not: "open" } },
        data: { animalId: null },
      });
      const disabled = await tx.reminderRule.update({
        where: { id },
        data: { isEnabled: false, animalId: null },
      });
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "reminder_rule.disabled", entityType: "reminder_rule", entityId: id, requestId: requestId(res) },
      });
      return disabled;
    });
    res.status(200).json({ reminderRule: rule });
  });



  // One-off cleanup for stale reminders generated by the SnakeBee migration.
  // The exact source marker and null relations prevent touching manual or managed tasks.
  router.get("/imports/snakebee/overdue", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const now = new Date();
    const where = {
      userId: auth.userId,
      status: "open" as const,
      category: "feeding" as const,
      title: "Prossima alimentazione",
      description: snakeBeeImportTaskDescription,
      assignedToUserId: null,
      reminderRuleId: null,
      healthRecordId: null,
      companionCareRecordId: null,
      documentId: null,
      dueAt: { lt: now },
    };
    const count = await prisma.task.count({ where });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ count });
  });

  router.delete("/imports/snakebee/overdue", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const now = new Date();
    const deleted = await prisma.$transaction(async (tx) => {
      const where = {
        userId: auth.userId,
        status: "open",
        category: "feeding",
        title: "Prossima alimentazione",
        description: snakeBeeImportTaskDescription,
        assignedToUserId: null,
        reminderRuleId: null,
        healthRecordId: null,
        companionCareRecordId: null,
        documentId: null,
        dueAt: { lt: now },
      };
      const candidates = await tx.task.findMany({ where, select: { id: true } });
      if (candidates.length === 0) return 0;

      const targetPaths = candidates.map(({ id }) => `/tasks/${id}`);
      // Remove stale inbox entries too. Push attempts referencing these notifications
      // have notificationId set to null by the FK, so the delivery worker will fail
      // them as missing instead of sending a now-irrelevant reminder.
      const notifications = await tx.notification.deleteMany({
        where: { userId: auth.userId, targetPath: { in: targetPaths } },
      });
      const result = await tx.task.deleteMany({ where });
      if (result.count > 0) {
        await tx.auditEvent.create({
          data: {
            userId: auth.actorUserId ?? auth.userId,
            action: "snakebee_import.overdue_tasks_cleaned",
            entityType: "task_collection",
            requestId: requestId(res),
            metadata: {
              ownerUserId: auth.userId,
              deletedCount: result.count,
              notificationsDeleted: notifications.count,
              cutoffAt: now.toISOString(),
            },
          },
        });
      }
      return result.count;
    });
    res.status(200).json({ deletedCount: deleted });
  });

  router.delete("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id, "task id");
    await prisma.$transaction(async (tx) => {
      const initial = await tx.task.findFirst({ where: { id, userId: auth.userId } });
      if (!initial) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
      if (initial.reminderRuleId) await lockReminderRule(tx, auth.userId, initial.reminderRuleId);
      const existing = await tx.task.findFirst({ where: { id, userId: auth.userId } });
      if (!existing) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
      if (existing.companionCareRecordId) {
        throw new AppError(409, "CARE_TASK_MANAGED_BY_RECORD", "Delete this health reminder from its care record");
      }
      await tx.task.delete({ where: { id } });
      let nextOccurrenceCreated = false;
      if (existing.status === "open" && existing.reminderRuleId) {
        const rule = await tx.reminderRule.findFirst({
          where: { id: existing.reminderRuleId, userId: auth.userId, isEnabled: true },
        });
        if (rule) {
          const nextDueAt = nextOccurrenceAt(existing.dueAt, rule.intervalDays, new Date(), auth.timezone);
          await tx.reminderRule.update({ where: { id: rule.id }, data: { nextDueAt } });
          await tx.task.create({
            data: {
              userId: auth.userId,
              animalId: rule.animalId,
              title: rule.title,
              description: rule.description,
              category: rule.category,
              dueAt: nextDueAt,
              reminderRuleId: rule.id,
              assignedToUserId: existing.assignedToUserId,
            },
          });
          nextOccurrenceCreated = true;
        }
      }
      await tx.auditEvent.create({
        data: { userId: auth.userId, action: "task.deleted", entityType: "task", entityId: id, requestId: requestId(res), metadata: { nextOccurrenceCreated } },
      });
    });
    res.status(204).send();
  });

  router.get("/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = routeId(req.params.id, "task id");
    const task = await prisma.task.findFirst({
      where: { id, userId: auth.userId },
      include: { animal: { select: { id: true, name: true, identifier: true, species: true } }, assignedTo: { select: { id: true, displayName: true, email: true } }, reminderRule: { select: { id: true, intervalDays: true, isEnabled: true } } },
    });
    if (!task) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
    res.status(200).json({ task });
  });

  return router;
}
