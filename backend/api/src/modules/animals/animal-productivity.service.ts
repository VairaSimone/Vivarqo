import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../errors/app-error.js";

type FieldValueInput = { fieldId: string; value: unknown };
type ReminderInput = { title: string; description?: string | null; category: string; intervalDays: number; nextDueAt?: string };
type ProductivityInput = {
  templateId?: string | null;
  customFieldValues?: FieldValueInput[];
  tagIds?: string[];
  initialReminders?: ReminderInput[];
  feedingIntervalDays?: number | null;
};

function isValidValue(type: string, value: unknown, options: unknown): boolean {
  if (value === null || value === undefined || value === "") return true;
  switch (type) {
    case "text": return typeof value === "string" && value.length <= 5000;
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "date": {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(value + "T00:00:00.000Z");
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    }
    case "boolean": return typeof value === "boolean";
    case "select": return typeof value === "string" && Array.isArray(options) && options.includes(value);
    case "multi_select": return Array.isArray(value) && value.every((item) => typeof item === "string" && Array.isArray(options) && options.includes(item));
    default: return false;
  }
}

export async function persistAnimalProductivityData(
  tx: Prisma.TransactionClient,
  userId: string,
  animalId: string,
  category: string,
  input: ProductivityInput,
): Promise<void> {
  const templateId = input.templateId ?? null;
  if (templateId) {
    const template = await tx.speciesTemplate.findFirst({ where: { id: templateId, userId, category } });
    if (!template) throw new AppError(400, "SPECIES_TEMPLATE_NOT_FOUND", "Species template does not belong to this account or category");
    await tx.animal.update({ where: { id: animalId }, data: { speciesTemplateId: templateId } });
  }

  const definitions = await tx.customFieldDefinition.findMany({
    where: { userId, category, OR: [{ speciesTemplateId: null }, ...(templateId ? [{ speciesTemplateId: templateId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
  });
  const definitionById = new Map(definitions.map((field) => [field.id, field]));
  const submitted = input.customFieldValues ?? [];
  if (new Set(submitted.map((item) => item.fieldId)).size !== submitted.length) {
    throw new AppError(400, "DUPLICATE_CUSTOM_FIELD", "A custom field can be submitted only once");
  }
  for (const field of definitions) {
    const item = submitted.find((candidate) => candidate.fieldId === field.id);
    if (field.isRequired && (!item || item.value === null || item.value === undefined || item.value === "")) {
      throw new AppError(400, "REQUIRED_CUSTOM_FIELD", "A required custom field is missing", { fieldId: field.id, label: field.label });
    }
  }
  for (const item of submitted) {
    const field = definitionById.get(item.fieldId);
    if (!field) throw new AppError(400, "CUSTOM_FIELD_NOT_AVAILABLE", "A custom field is not available for this account, category or selected template");
    if (!isValidValue(field.fieldType, item.value, field.options)) {
      throw new AppError(400, "INVALID_CUSTOM_FIELD_VALUE", "A custom field value has an invalid type or option", { fieldId: field.id, fieldType: field.fieldType });
    }
  }
  const meaningfulValues = submitted.filter((item) => item.value !== null && item.value !== undefined && item.value !== "");
  if (meaningfulValues.length) {
    await tx.animalCustomFieldValue.createMany({
      data: meaningfulValues.map((item) => ({ userId, animalId, fieldId: item.fieldId, value: item.value as Prisma.InputJsonValue })),
    });
  }

  const tagIds = [...new Set(input.tagIds ?? [])];
  if (tagIds.length) {
    const ownedTags = await tx.animalTag.findMany({ where: { id: { in: tagIds }, userId }, select: { id: true } });
    if (ownedTags.length !== tagIds.length) throw new AppError(400, "ANIMAL_TAG_NOT_FOUND", "One or more selected tags do not belong to this account");
    await tx.animalTagAssignment.createMany({ data: tagIds.map((tagId) => ({ userId, animalId, tagId })), skipDuplicates: true });
  }

  const reminders: ReminderInput[] = [...(input.initialReminders ?? [])];
  if (category === "reptiles" && input.feedingIntervalDays && !reminders.some((item) => item.category === "feeding")) {
    reminders.push({
      title: "Alimentazione",
      description: "Promemoria iniziale creato dalla frequenza di alimentazione impostata nella scheda.",
      category: "feeding",
      intervalDays: input.feedingIntervalDays,
    });
  }
  for (const reminder of reminders) {
    const existingRules = await tx.reminderRule.findMany({
      where: { userId, animalId, category: reminder.category, intervalDays: reminder.intervalDays, isEnabled: true },
      select: { title: true },
    });
    const normalizedTitle = reminder.title.trim().toLocaleLowerCase("it-IT");
    const duplicate = existingRules.some((rule) => rule.title.trim().toLocaleLowerCase("it-IT") === normalizedTitle);
    if (duplicate) continue;
    const dueAt = reminder.nextDueAt ? new Date(reminder.nextDueAt) : new Date(Date.now() + reminder.intervalDays * 86_400_000);
    const rule = await tx.reminderRule.create({
      data: { userId, animalId, title: reminder.title, description: reminder.description ?? null, category: reminder.category, intervalDays: reminder.intervalDays, nextDueAt: dueAt, isEnabled: true },
    });
    await tx.task.create({
      data: { userId, animalId, title: rule.title, description: rule.description, category: rule.category, dueAt: rule.nextDueAt, reminderRuleId: rule.id },
    });
  }
}
