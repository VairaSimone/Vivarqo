import { Router } from "express";
import { parseDateBound } from "../operations/time.js";
import type { Response } from "express";
import { z } from "zod";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { decimalToScaledInteger } from "../domain/decimal-precision.js";
import { calculateFeedingMetrics } from "./feeding-metrics.js";
import {
  feedingSessionSchema,
  bulkCareRecordsSchema,
  noteSchema,
  pageQuerySchema,
  patchFeedingEntrySchema,
  patchNoteSchema,
  patchShedSchema,
  patchWeightSchema,
  shedSchema,
  weightSchema,
} from "./animals.schemas.js";

function parseBody<TSchema extends z.ZodType>(schema: TSchema, body: unknown): z.output<TSchema> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

function parseUuid(value: string | string[] | undefined, label = "id"): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !z.string().uuid().safeParse(id).success) throw new AppError(400, "INVALID_ID", `Invalid ${label}`);
  return id;
}

async function getOwnedAnimal(userId: string, animalId: string, writable = false) {
  const animal = await prisma.animal.findFirst({ where: { id: animalId, userId } });
  if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
  if (writable && (animal.status !== "active" || animal.archivedAt !== null)) {
    throw new AppError(409, "ANIMAL_NOT_ACTIVE", "New care records can only be added to active animals");
  }
  return animal;
}

async function getOwnedReptile(userId: string, animalId: string, writable = false) {
  const animal = await getOwnedAnimal(userId, animalId, writable);
  if (animal.category !== "reptiles") {
    throw new AppError(404, "ANIMAL_NOT_FOUND", "Reptile not found");
  }
  return animal;
}

function pageOptions(query: unknown) {
  return parseBody(pageQuerySchema, query);
}

export function createCareRouter() {
  const router = Router();

  router.post("/care-records/bulk", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(bulkCareRecordsSchema, req.body);
    const selectedAnimalIds = input.kind === "weight"
      ? (input.entries?.map((entry) => entry.animalId) ?? input.animalIds ?? [])
      : input.animalIds;
    const created = await prisma.$transaction(async (tx) => {
      // Lock the selected rows until commit so an archive/status change cannot
      // race the active-animal validation and leave records on an inactive animal.
      const owned = await tx.$queryRaw<Array<{ id: string; status: string; archived_at: Date | null; category: string }>>`
        SELECT id::text AS id, status, archived_at, category
        FROM animals
        WHERE user_id = ${auth.userId}::uuid AND id = ANY(${selectedAnimalIds}::uuid[])
        ORDER BY id
        FOR UPDATE
      `;
      if (owned.length !== selectedAnimalIds.length) {
        throw new AppError(404, "ANIMAL_NOT_FOUND", "One or more animals were not found");
      }
      if (owned.some((animal) => animal.status !== "active" || animal.archived_at !== null)) {
        throw new AppError(409, "ANIMAL_NOT_ACTIVE", "Bulk care records can only be added to active animals");
      }
      if (input.kind === "shed" && owned.some((animal) => animal.category !== "reptiles")) {
        throw new AppError(400, "SHED_REPTILE_ONLY", "Shedding records can only be added to reptiles");
      }

      if (input.kind === "weight") {
        const records = await tx.weightMeasurement.createManyAndReturn({
          data: input.entries
            ? input.entries.map((entry) => ({
                animalId: entry.animalId,
                measuredAt: new Date(input.measuredAt),
                weightG: entry.weightG,
                notes: input.notes ?? null,
              }))
            : (input.animalIds ?? []).map((animalId) => ({
                animalId,
                measuredAt: new Date(input.measuredAt),
                weightG: input.weightG!,
                notes: input.notes ?? null,
              })),
        });
        await tx.auditEvent.create({
          data: {
            userId: auth.userId,
            action: "weight.bulk_created",
            entityType: "weight",
            metadata: { count: records.length, animalIds: selectedAnimalIds },
          },
        });
        return { kind: input.kind, records, createdCount: records.length };
      }

      const records = await tx.shedRecord.createManyAndReturn({
        data: input.animalIds.map((animalId) => ({
          animalId,
          occurredAt: new Date(input.occurredAt),
          outcome: input.outcome,
          notes: input.notes ?? null,
        })),
      });
      await tx.auditEvent.create({
        data: {
          userId: auth.userId,
          action: "shed.bulk_created",
          entityType: "shed",
          metadata: { count: records.length, animalIds: input.animalIds },
        },
      });
      return { kind: input.kind, records, createdCount: records.length };
    });
    res.status(201).json(created);
  });

  router.get("/feeding-sessions", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const page = pageOptions(req.query);
    const where: Record<string, unknown> = { userId: auth.userId };
    const requestedAnimalId = typeof req.query.animalId === "string"
      ? parseUuid(req.query.animalId, "animalId")
      : null;
    const searchQuery = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 160) : "";
    const entryFilters: Array<Record<string, unknown>> = [{ animal: { is: { userId: auth.userId } } }];
    if (requestedAnimalId) {
      entryFilters.push({ animalId: requestedAnimalId });
    }
    if (typeof req.query.outcome === "string") {
      if (!["ate", "refused", "not_offered", "unknown"].includes(req.query.outcome)) {
        throw new AppError(400, "VALIDATION_ERROR", "Invalid feeding outcome filter");
      }
      entryFilters.push({ outcome: req.query.outcome });
    }
    if (entryFilters.length > 1) where.entries = { some: { AND: entryFilters } };
    else where.entries = { some: entryFilters[0] };
    if (searchQuery) {
      where.OR = [
        { notes: { contains: searchQuery, mode: "insensitive" } },
        { entries: { some: { AND: [
          { animal: { is: { userId: auth.userId } } },
          { OR: [
            { foodType: { contains: searchQuery, mode: "insensitive" } },
            { foodSize: { contains: searchQuery, mode: "insensitive" } },
            { notes: { contains: searchQuery, mode: "insensitive" } },
            { animal: { is: { name: { contains: searchQuery, mode: "insensitive" } } } },
            { animal: { is: { identifier: { contains: searchQuery, mode: "insensitive" } } } },
          ] },
        ] } } },
      ];
    }
    if (typeof req.query.from === "string" || typeof req.query.to === "string") {
      const from = typeof req.query.from === "string"
        ? parseDateBound(req.query.from, auth.timezone)
        : undefined;
      const to = typeof req.query.to === "string"
        ? parseDateBound(req.query.to, auth.timezone, true)
        : undefined;
      where.performedAt = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lt: to } : {}),
      };
    }
    const [total, sessions] = await Promise.all([
      prisma.feedingSession.count({ where: where as never }),
      prisma.feedingSession.findMany({
        where: where as never,
        orderBy: [{ performedAt: "desc" }, { id: "desc" }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
        include: {
          entries: {
            where: requestedAnimalId
              ? { animalId: requestedAnimalId, animal: { is: { userId: auth.userId } } }
              : { animal: { is: { userId: auth.userId } } },
            include: { animal: { select: { id: true, name: true, identifier: true, species: true, category: true, status: true } } },
          },
        },
      }),
    ]);
    res.status(200).json({
      sessions,
      pagination: { page: page.page, pageSize: page.pageSize, total, totalPages: Math.ceil(total / page.pageSize) },
    });
  });

  router.post("/feeding-sessions", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parseBody(feedingSessionSchema, req.body);
    const ids = input.entries.map((entry) => entry.animalId);
    const created = await prisma.$transaction(async (tx) => {
      const owned = await tx.animal.findMany({
        where: { userId: auth.userId, id: { in: ids } },
        select: { id: true, category: true, status: true, archivedAt: true },
      });
      if (owned.length !== ids.length) throw new AppError(404, "ANIMAL_NOT_FOUND", "One or more animals were not found");
      if (owned.some((animal) => animal.status !== "active" || animal.archivedAt !== null)) {
        throw new AppError(409, "ANIMAL_NOT_ACTIVE", "Feeding sessions can only contain active animals");
      }

      const categoriesByAnimalId = new Map(owned.map((animal) => [animal.id, animal.category]));
      const rawEntries = Array.isArray(req.body?.entries) ? req.body.entries as Array<Record<string, unknown>> : [];
      const preyOnlyFields = ["preyState", "inventoryItemId", "inventoryQuantity"] as const;
      const invalidPreyEntry = rawEntries.find((entry) => {
        const animalId = typeof entry?.animalId === "string" ? entry.animalId : "";
        return categoriesByAnimalId.get(animalId) !== "reptiles"
          && preyOnlyFields.some((field) => Object.prototype.hasOwnProperty.call(entry, field));
      });
      if (invalidPreyEntry) {
        throw new AppError(400, "CATEGORY_FIELD_NOT_ALLOWED", "Prey condition and prey inventory fields are only available for reptiles", {
          animalId: typeof invalidPreyEntry.animalId === "string" ? invalidPreyEntry.animalId : null,
          fields: preyOnlyFields,
        });
      }

      const session = await tx.feedingSession.create({
        data: { userId: auth.userId, performedAt: new Date(input.performedAt), notes: input.notes ?? null },
      });
      for (const entry of input.entries) {
        const createdEntry = await tx.feedingEntry.create({
          data: {
            sessionId: session.id,
            animalId: entry.animalId,
            outcome: entry.outcome,
            foodType: entry.foodType ?? null,
            foodSize: entry.foodSize ?? null,
            foodWeightG: entry.foodWeightG ?? null,
            preyState: entry.preyState,
            inventoryItemId: entry.inventoryItemId ?? null,
            inventoryQuantity: entry.inventoryQuantity ?? null,
            notes: entry.notes ?? null,
          },
        });
        if (entry.inventoryItemId && (entry.outcome === "ate" || entry.outcome === "refused")) {
          const locked = await tx.$queryRaw<Array<{ quantity_on_hand: string; is_active: boolean; category: string; name: string }>>`
            SELECT quantity_on_hand::text, is_active, category, name
            FROM inventory_items
            WHERE id = ${entry.inventoryItemId}::uuid AND user_id = ${auth.userId}::uuid
            FOR UPDATE
          `;
          const item = locked[0];
          if (!item) throw new AppError(404, "INVENTORY_ITEM_NOT_FOUND", "Food inventory item not found");
          if (!item.is_active || item.category !== "food") throw new AppError(409, "INVENTORY_ITEM_UNAVAILABLE", "Selected prey inventory item is not active food");
          const available = decimalToScaledInteger(item.quantity_on_hand, 3);
          const requested = decimalToScaledInteger(entry.inventoryQuantity!, 3);
          if (available === null || requested === null) throw new AppError(400, "QUANTITY_OUT_OF_RANGE", "Invalid inventory quantity");
          if (available < requested) throw new AppError(409, "INSUFFICIENT_STOCK", "Not enough prey in inventory", { available: available / 1000, requested: requested / 1000, item: item.name });
          // Consume dated lots first (FEFO: earliest expiry, then oldest purchase).
          // Legacy/opening stock without a lot remains consumable after tracked lots.
          const lots = await tx.$queryRaw<Array<{ id: string; quantity_remaining: string; unit_cost_cents: number | null }>>`
            SELECT id::text, quantity_remaining::text, unit_cost_cents
            FROM inventory_lots
            WHERE item_id = ${entry.inventoryItemId}::uuid AND quantity_remaining > 0
            ORDER BY expires_at ASC NULLS LAST, purchased_at ASC, id ASC
            FOR UPDATE
          `;
          let remaining = requested;
          const allocations: Array<{ lotId: string | null; quantityMilli: number; unitCostCents: number | null }> = [];
          for (const lot of lots) {
            if (remaining <= 0) break;
            const lotAvailable = decimalToScaledInteger(lot.quantity_remaining, 3);
            if (lotAvailable === null || lotAvailable <= 0) continue;
            const taken = Math.min(remaining, lotAvailable);
            await tx.inventoryLot.update({ where: { id: lot.id }, data: { quantityRemaining: { decrement: taken / 1000 } } });
            allocations.push({ lotId: lot.id, quantityMilli: taken, unitCostCents: lot.unit_cost_cents });
            remaining -= taken;
          }
          if (remaining > 0) {
            const costRows = await tx.$queryRaw<Array<{ unit_cost_cents: string | null }>>`
              SELECT CASE WHEN SUM(quantity) > 0
                THEN ROUND(SUM(quantity * unit_cost_cents) / SUM(quantity))::text
                ELSE NULL END AS unit_cost_cents
              FROM stock_movements
              WHERE item_id = ${entry.inventoryItemId}::uuid
                AND movement_type = 'in' AND unit_cost_cents IS NOT NULL AND lot_id IS NULL
            `;
            const unitCostCents = costRows[0]?.unit_cost_cents ? Number(costRows[0].unit_cost_cents) : null;
            allocations.push({ lotId: null, quantityMilli: remaining, unitCostCents });
          }
          for (const allocation of allocations) {
            const movement = await tx.stockMovement.create({
              data: {
                itemId: entry.inventoryItemId, lotId: allocation.lotId,
                movementType: "out", quantity: allocation.quantityMilli / 1000,
                unitCostCents: allocation.unitCostCents,
                occurredAt: new Date(input.performedAt),
                reference: "Feeding entry " + createdEntry.id,
                notes: allocation.lotId ? "Automatic FEFO lot deduction after prey was offered" : "Automatic deduction from untracked opening stock",
              },
            });
            if (allocation.unitCostCents !== null) {
              const amountCents = (BigInt(allocation.unitCostCents) * BigInt(allocation.quantityMilli) + 500n) / 1000n;
              if (amountCents > 0n) await tx.financeEntry.create({ data: {
                userId: auth.userId, animalId: entry.animalId, entryType: "expense",
                occurredOn: new Date(input.performedAt.slice(0, 10) + "T00:00:00.000Z"),
                amountCents, currency: "EUR", category: "Alimentazione",
                description: "Consumo alimento da inventario",
                sourceStockMovementId: movement.id,
              } });
            }
          }
          const balance = (available - requested) / 1000;
          await tx.inventoryItem.update({ where: { id: entry.inventoryItemId }, data: { quantityOnHand: balance } });
          await tx.feedingEntry.update({ where: { id: createdEntry.id }, data: { inventoryDeducted: true } });
        }
      }
      await tx.auditEvent.create({
        data: {
          userId: auth.userId,
          action: input.entries.length > 1 ? "feeding.bulk_created" : "feeding.created",
          entityType: "feeding_session",
          entityId: session.id,
          metadata: { entries: input.entries.length },
        },
      });
      return tx.feedingSession.findFirstOrThrow({
        where: { id: session.id, userId: auth.userId },
        include: {
          entries: {
            where: { animal: { is: { userId: auth.userId } } },
            include: { animal: { select: { id: true, name: true, identifier: true, species: true, category: true } } },
          },
        },
      });
    });
    res.status(201).json({ session: created, createdCount: created.entries.length });
  });

  router.get("/feeding-sessions/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const session = await prisma.feedingSession.findFirst({
      where: { id, userId: auth.userId },
      include: {
        entries: {
          where: { animal: { is: { userId: auth.userId } } },
          include: { animal: { select: { id: true, name: true, identifier: true, species: true, category: true } } },
        },
      },
    });
    if (!session) throw new AppError(404, "FEEDING_SESSION_NOT_FOUND", "Feeding session not found");
    res.status(200).json({ session });
  });

  router.patch("/feeding-entries/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const input = parseBody(patchFeedingEntrySchema, req.body);
    const { performedAt, ...entryFields } = input;
    if (input.inventoryItemId === null && input.inventoryQuantity === undefined) entryFields.inventoryQuantity = null;

    const entry = await prisma.$transaction(async (tx) => {
      const owned = await tx.feedingEntry.findFirst({
        where: { id, session: { is: { userId: auth.userId } }, animal: { is: { userId: auth.userId } } },
        include: {
          session: { select: { id: true, performedAt: true, notes: true } },
          animal: { select: { category: true } },
        },
      });
      if (!owned) throw new AppError(404, "FEEDING_ENTRY_NOT_FOUND", "Feeding entry not found");
      const preyOnlyFields = ["preyState", "inventoryItemId", "inventoryQuantity"] as const;
      if (owned.animal.category !== "reptiles" &&
        preyOnlyFields.some((field) => Object.prototype.hasOwnProperty.call(req.body ?? {}, field))) {
        throw new AppError(400, "CATEGORY_FIELD_NOT_ALLOWED", "Prey condition and prey inventory fields are only available for reptiles", {
          animalId: owned.animalId,
          fields: preyOnlyFields,
        });
      }

      const stockFieldsChanged = input.outcome !== undefined || input.inventoryItemId !== undefined || input.inventoryQuantity !== undefined;
      if (stockFieldsChanged && owned.inventoryDeducted && owned.inventoryItemId && owned.inventoryQuantity) {
        const locked = await tx.$queryRaw<Array<{ quantity_on_hand: string }>>`SELECT quantity_on_hand::text FROM inventory_items WHERE id = ${owned.inventoryItemId}::uuid AND user_id = ${auth.userId}::uuid FOR UPDATE`;
        if (!locked[0]) throw new AppError(404, "INVENTORY_ITEM_NOT_FOUND", "Linked prey inventory item not found");
        const current = decimalToScaledInteger(locked[0].quantity_on_hand, 3);
        const restore = decimalToScaledInteger(String(owned.inventoryQuantity), 3);
        if (current === null || restore === null) throw new AppError(400, "QUANTITY_OUT_OF_RANGE", "Invalid inventory quantity");
        const restored = current + restore;
        if (restored > 999_999_999_999) throw new AppError(400, "QUANTITY_OUT_OF_RANGE", "Restored inventory stock exceeds the supported precision");
        const originalMovements = await tx.stockMovement.findMany({
          where: { itemId: owned.inventoryItemId, reference: "Feeding entry " + id },
          select: { id: true, lotId: true, quantity: true },
        });
        for (const movement of originalMovements) {
          if (movement.lotId) {
            await tx.inventoryLot.update({
              where: { id: movement.lotId },
              data: { quantityRemaining: { increment: movement.quantity } },
            });
          }
        }
        if (originalMovements.length) await tx.financeEntry.deleteMany({ where: { userId: auth.userId, sourceStockMovementId: { in: originalMovements.map((movement) => movement.id) } } });
        await tx.stockMovement.create({ data: { itemId: owned.inventoryItemId, movementType: "in", quantity: Number(owned.inventoryQuantity), occurredAt: new Date(), reference: "Feeding entry reversal " + id, notes: "Automatic stock restoration after feeding edit" } });
        await tx.inventoryItem.update({ where: { id: owned.inventoryItemId }, data: { quantityOnHand: restored / 1000 } });
      }

      let dateChanged = false;
      if (performedAt) {
        const nextDate = new Date(performedAt);
        dateChanged = nextDate.getTime() !== owned.session.performedAt.getTime();
        if (dateChanged) {
          const sessionEntryCount = await tx.feedingEntry.count({ where: { sessionId: owned.sessionId } });
          if (sessionEntryCount > 1) {
            // Split this entry from a bulk session; other animals keep their date and session notes.
            const separatedSession = await tx.feedingSession.create({
              data: { userId: auth.userId, performedAt: nextDate, notes: owned.session.notes },
            });
            await tx.feedingEntry.update({
              where: { id },
              data: { ...entryFields, ...(stockFieldsChanged ? { inventoryDeducted: false } : {}), sessionId: separatedSession.id } as never,
            });
          } else {
            await tx.feedingSession.update({
              where: { id: owned.sessionId },
              data: { performedAt: nextDate },
            });
            if (Object.keys(entryFields).length > 0) {
              await tx.feedingEntry.update({ where: { id }, data: { ...entryFields, ...(stockFieldsChanged ? { inventoryDeducted: false } : {}) } as never });
            }
          }
        }
      }

      if (!dateChanged && Object.keys(entryFields).length > 0) {
        await tx.feedingEntry.update({ where: { id }, data: { ...entryFields, ...(stockFieldsChanged ? { inventoryDeducted: false } : {}) } as never });
      }

      if (stockFieldsChanged) {
        const nextOutcome = input.outcome ?? owned.outcome;
        const nextItemId = input.inventoryItemId !== undefined ? input.inventoryItemId : owned.inventoryItemId;
        const nextQuantity = input.inventoryItemId === null && input.inventoryQuantity === undefined
          ? null
          : input.inventoryQuantity !== undefined ? input.inventoryQuantity : (owned.inventoryQuantity === null ? null : Number(owned.inventoryQuantity));
        if (Boolean(nextItemId) !== Boolean(nextQuantity)) throw new AppError(400, "INVALID_INVENTORY_LINK", "Inventory item and quantity must be provided together");
        if ((nextOutcome === "ate" || nextOutcome === "refused") && nextItemId && nextQuantity) {
          const locked = await tx.$queryRaw<Array<{ quantity_on_hand: string; is_active: boolean; category: string; name: string }>>`SELECT quantity_on_hand::text, is_active, category, name FROM inventory_items WHERE id = ${nextItemId}::uuid AND user_id = ${auth.userId}::uuid FOR UPDATE`;
          const item = locked[0];
          if (!item) throw new AppError(404, "INVENTORY_ITEM_NOT_FOUND", "Food inventory item not found");
          if (!item.is_active || item.category !== "food") throw new AppError(409, "INVENTORY_ITEM_UNAVAILABLE", "Selected prey inventory item is not active food");
          const available = decimalToScaledInteger(item.quantity_on_hand, 3);
          const requested = decimalToScaledInteger(nextQuantity, 3);
          if (available === null || requested === null) throw new AppError(400, "QUANTITY_OUT_OF_RANGE", "Invalid inventory quantity");
          if (available < requested) throw new AppError(409, "INSUFFICIENT_STOCK", "Not enough prey in inventory", { available: available / 1000, requested: requested / 1000, item: item.name });
          const costRows = await tx.$queryRaw<Array<{ unit_cost_cents: string | null }>>`
            SELECT CASE WHEN SUM(quantity) > 0 THEN ROUND(SUM(quantity * unit_cost_cents) / SUM(quantity))::text ELSE NULL END AS unit_cost_cents
            FROM stock_movements
            WHERE item_id = ${nextItemId}::uuid AND movement_type = 'in' AND unit_cost_cents IS NOT NULL
          `;
          const unitCostCents = costRows[0]?.unit_cost_cents ? Number(costRows[0].unit_cost_cents) : null;
          const movement = await tx.stockMovement.create({ data: {
            itemId: nextItemId, movementType: "out", quantity: nextQuantity, unitCostCents,
            occurredAt: performedAt ? new Date(performedAt) : owned.session.performedAt,
            reference: "Feeding entry " + id, notes: "Automatic deduction after prey offer was edited"
          } });
          if (unitCostCents !== null) {
            const amountCents = (BigInt(unitCostCents) * BigInt(requested) + 500n) / 1000n;
            if (amountCents > 0n) await tx.financeEntry.create({ data: {
              userId: auth.userId, animalId: owned.animalId, entryType: "expense",
              occurredOn: new Date((performedAt ?? owned.session.performedAt.toISOString()).slice(0, 10) + "T00:00:00.000Z"),
              amountCents, currency: "EUR", category: "Alimentazione",
              description: "Consumo alimento da inventario", sourceStockMovementId: movement.id,
            } });
          }
          await tx.inventoryItem.update({ where: { id: nextItemId }, data: { quantityOnHand: (available - requested) / 1000 } });
          await tx.feedingEntry.update({ where: { id }, data: { inventoryDeducted: true } });
        }
      }

      await tx.auditEvent.create({
        data: {
          userId: auth.userId,
          action: "feeding.entry_updated",
          entityType: "feeding_entry",
          entityId: id,
          metadata: { dateChanged },
        },
      });

      return tx.feedingEntry.findFirstOrThrow({
        where: { id },
        include: { session: { select: { id: true, performedAt: true, notes: true } } },
      });
    });

    res.status(200).json({ entry });
  });

  router.delete("/feeding-entries/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    await prisma.$transaction(async (tx) => {
      const owned = await tx.feedingEntry.findFirst({
        where: { id, session: { is: { userId: auth.userId } }, animal: { is: { userId: auth.userId } } },
        include: { session: { select: { id: true, performedAt: true } } },
      });
      if (!owned) throw new AppError(404, "FEEDING_ENTRY_NOT_FOUND", "Feeding entry not found");
      if (owned.inventoryDeducted && owned.inventoryItemId && owned.inventoryQuantity) {
        const locked = await tx.$queryRaw<Array<{ quantity_on_hand: string }>>`SELECT quantity_on_hand::text FROM inventory_items WHERE id = ${owned.inventoryItemId}::uuid AND user_id = ${auth.userId}::uuid FOR UPDATE`;
        if (!locked[0]) throw new AppError(404, "INVENTORY_ITEM_NOT_FOUND", "Linked prey inventory item not found");
        const current = decimalToScaledInteger(locked[0].quantity_on_hand, 3);
        const restore = decimalToScaledInteger(String(owned.inventoryQuantity), 3);
        if (current === null || restore === null) throw new AppError(400, "QUANTITY_OUT_OF_RANGE", "Invalid inventory quantity");
        const restored = current + restore;
        if (restored > 999_999_999_999) throw new AppError(400, "QUANTITY_OUT_OF_RANGE", "Restored inventory stock exceeds the supported precision");
        const originalMovements = await tx.stockMovement.findMany({ where: { itemId: owned.inventoryItemId, reference: "Feeding entry " + id }, select: { id: true } });
        if (originalMovements.length) await tx.financeEntry.deleteMany({ where: { userId: auth.userId, sourceStockMovementId: { in: originalMovements.map((movement) => movement.id) } } });
        await tx.stockMovement.create({ data: { itemId: owned.inventoryItemId, movementType: "in", quantity: Number(owned.inventoryQuantity), occurredAt: new Date(), reference: "Feeding entry deletion " + id, notes: "Automatic stock restoration after deleting feeding entry" } });
        await tx.inventoryItem.update({ where: { id: owned.inventoryItemId }, data: { quantityOnHand: restored / 1000 } });
      }
      await tx.feedingEntry.delete({ where: { id } });
      const remaining = await tx.feedingEntry.count({ where: { sessionId: owned.sessionId } });
      if (remaining === 0) await tx.feedingSession.deleteMany({ where: { id: owned.sessionId, userId: auth.userId } });
    });
    res.status(204).send();
  });

  router.get("/animals/:animalId/feeding-summary", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    const animal = await getOwnedAnimal(auth.userId, animalId);
    const entries = await prisma.feedingEntry.findMany({
      where: { animalId, session: { is: { userId: auth.userId } } },
      orderBy: [{ session: { performedAt: "desc" } }, { createdAt: "desc" }, { id: "desc" }],
      select: { outcome: true, session: { select: { performedAt: true } } },
    });
    const metrics = calculateFeedingMetrics(
      entries.map((entry) => ({ outcome: entry.outcome, performedAt: entry.session.performedAt })),
      animal.feedingIntervalDays,
    );
    res.status(200).json(metrics);
  });
  router.get("/animals/:animalId/weights", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedAnimal(auth.userId, animalId);
    const page = pageOptions(req.query);
    const [total, weights] = await Promise.all([
      prisma.weightMeasurement.count({ where: { animalId } }),
      prisma.weightMeasurement.findMany({ where: { animalId }, orderBy: { measuredAt: "desc" }, skip: (page.page - 1) * page.pageSize, take: page.pageSize }),
    ]);
    res.status(200).json({ weights, pagination: { page: page.page, pageSize: page.pageSize, total, totalPages: Math.ceil(total / page.pageSize) } });
  });

  router.post("/animals/:animalId/weights", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedAnimal(auth.userId, animalId, true);
    const input = parseBody(weightSchema, req.body);
    const weight = await prisma.$transaction(async (tx) => {
      const created = await tx.weightMeasurement.create({ data: { animalId, measuredAt: new Date(input.measuredAt), weightG: input.weightG, notes: input.notes ?? null } });
      await tx.auditEvent.create({ data: { userId: auth.userId, action: "weight.created", entityType: "weight", entityId: created.id } });
      return created;
    });
    res.status(201).json({ weight });
  });
  router.patch("/weights/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const input = parseBody(patchWeightSchema, req.body);
    const existing = await prisma.weightMeasurement.findFirst({ where: { id, animal: { is: { userId: auth.userId } } } });
    if (!existing) throw new AppError(404, "WEIGHT_NOT_FOUND", "Weight record not found");
    const weight = await prisma.weightMeasurement.update({
      where: { id },
      data: { ...input, ...(input.measuredAt ? { measuredAt: new Date(input.measuredAt) } : {}) } as never,
    });
    res.status(200).json({ weight });
  });

  router.delete("/weights/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const existing = await prisma.weightMeasurement.findFirst({ where: { id, animal: { is: { userId: auth.userId } } }, select: { id: true } });
    if (!existing) throw new AppError(404, "WEIGHT_NOT_FOUND", "Weight record not found");
    await prisma.weightMeasurement.delete({ where: { id } });
    res.status(204).send();
  });

  router.get("/animals/:animalId/sheds", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedReptile(auth.userId, animalId);
    const page = pageOptions(req.query);
    const [total, sheds] = await Promise.all([
      prisma.shedRecord.count({ where: { animalId } }),
      prisma.shedRecord.findMany({
        where: { animalId },
        orderBy: { occurredAt: "desc" },
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
    ]);
    res.status(200).json({ sheds, pagination: { page: page.page, pageSize: page.pageSize, total, totalPages: Math.ceil(total / page.pageSize) } });
  });

  router.post("/animals/:animalId/sheds", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedReptile(auth.userId, animalId, true);
    const input = parseBody(shedSchema, req.body);
    const shed = await prisma.$transaction(async (tx) => {
      const created = await tx.shedRecord.create({ data: { animalId, occurredAt: new Date(input.occurredAt), outcome: input.outcome, notes: input.notes ?? null } });
      await tx.auditEvent.create({ data: { userId: auth.userId, action: "shed.created", entityType: "shed", entityId: created.id } });
      return created;
    });
    res.status(201).json({ shed });
  });

  router.patch("/sheds/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const input = parseBody(patchShedSchema, req.body);
    const existing = await prisma.shedRecord.findFirst({ where: { id, animal: { is: { userId: auth.userId, category: "reptiles" } } } });
    if (!existing) throw new AppError(404, "SHED_NOT_FOUND", "Shed record not found");
    const shed = await prisma.shedRecord.update({
      where: { id },
      data: { ...input, ...(input.occurredAt ? { occurredAt: new Date(input.occurredAt) } : {}) } as never,
    });
    res.status(200).json({ shed });
  });

  router.delete("/sheds/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const existing = await prisma.shedRecord.findFirst({ where: { id, animal: { is: { userId: auth.userId, category: "reptiles" } } }, select: { id: true } });
    if (!existing) throw new AppError(404, "SHED_NOT_FOUND", "Shed record not found");
    await prisma.shedRecord.delete({ where: { id } });
    res.status(204).send();
  });

  router.get("/animals/:animalId/notes", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedAnimal(auth.userId, animalId);
    const page = pageOptions(req.query);
    const includeArchived = req.query.includeArchived === "true";
    const where = { animalId, ...(includeArchived ? {} : { archivedAt: null }) };
    const [total, notes] = await Promise.all([
      prisma.animalNote.count({ where }),
      prisma.animalNote.findMany({
        where,
        orderBy: { occurredAt: "desc" },
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
    ]);
    res.status(200).json({ notes, pagination: { page: page.page, pageSize: page.pageSize, total, totalPages: Math.ceil(total / page.pageSize) } });
  });

  router.post("/animals/:animalId/notes", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedAnimal(auth.userId, animalId, true);
    const input = parseBody(noteSchema, req.body);
    const note = await prisma.animalNote.create({
      data: { animalId, occurredAt: new Date(input.occurredAt), title: input.title ?? null, category: input.category, body: input.body },
    });
    res.status(201).json({ note });
  });

  router.patch("/animal-notes/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const input = parseBody(patchNoteSchema, req.body);
    const existing = await prisma.animalNote.findFirst({ where: { id, archivedAt: null, animal: { is: { userId: auth.userId } } } });
    if (!existing) throw new AppError(404, "ANIMAL_NOTE_NOT_FOUND", "Animal note not found");
    const note = await prisma.animalNote.update({
      where: { id },
      data: { ...input, ...(input.occurredAt ? { occurredAt: new Date(input.occurredAt) } : {}) } as never,
    });
    res.status(200).json({ note });
  });

  router.delete("/animal-notes/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseUuid(req.params.id!);
    const existing = await prisma.animalNote.findFirst({ where: { id, animal: { is: { userId: auth.userId } } }, select: { id: true, archivedAt: true } });
    if (!existing) throw new AppError(404, "ANIMAL_NOTE_NOT_FOUND", "Animal note not found");
    if (existing.archivedAt === null) {
      await prisma.animalNote.update({ where: { id }, data: { archivedAt: new Date() } });
    }
    res.status(204).send();
  });

  router.get("/animals/:animalId/history", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseUuid(req.params.animalId!, "animalId");
    await getOwnedAnimal(auth.userId, animalId);
    // A global page is assembled from four independently ordered streams. Fetching
    // at least page * pageSize rows from each stream is sufficient to determine the
    // globally sorted page; a fixed 100-row cap silently made older pages empty.
    const page = parseBody(z.object({
      page: z.coerce.number().int().min(1).max(100).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
    }), req.query);
    const take = page.page * page.pageSize;
    const feedingWhere = { animalId, session: { is: { userId: auth.userId } } };
    const weightWhere = { animalId };
    const shedWhere = { animalId };
    const noteWhere = { animalId, archivedAt: null };
    const [feeding, weights, sheds, notes, feedingCount, weightCount, shedCount, noteCount] = await Promise.all([
      prisma.feedingEntry.findMany({
        where: feedingWhere,
        include: { session: { select: { id: true, performedAt: true, notes: true } } },
        orderBy: [{ session: { performedAt: "desc" } }, { id: "desc" }],
        take,
      }),
      prisma.weightMeasurement.findMany({ where: weightWhere, orderBy: [{ measuredAt: "desc" }, { id: "desc" }], take }),
      prisma.shedRecord.findMany({ where: shedWhere, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take }),
      prisma.animalNote.findMany({ where: noteWhere, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take }),
      prisma.feedingEntry.count({ where: feedingWhere }),
      prisma.weightMeasurement.count({ where: weightWhere }),
      prisma.shedRecord.count({ where: shedWhere }),
      prisma.animalNote.count({ where: noteWhere }),
    ]);
    const items = [
      ...feeding.map((record) => ({ type: "feeding" as const, occurredAt: record.session.performedAt, record })),
      ...weights.map((record) => ({ type: "weight" as const, occurredAt: record.measuredAt, record })),
      ...sheds.map((record) => ({ type: "shed" as const, occurredAt: record.occurredAt, record })),
      ...notes.map((record) => ({ type: "note" as const, occurredAt: record.occurredAt, record })),
    ].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
    const start = (page.page - 1) * page.pageSize;
    const total = feedingCount + weightCount + shedCount + noteCount;
    const fetched = feeding.length + weights.length + sheds.length + notes.length;
    res.status(200).json({
      items: items.slice(start, start + page.pageSize),
      pagination: {
        page: page.page,
        pageSize: page.pageSize,
        total,
        totalPages: Math.ceil(total / page.pageSize),
        truncated: total > fetched,
      },
    });
  });

  return router;
}
