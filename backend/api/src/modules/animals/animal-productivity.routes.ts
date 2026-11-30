import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { requireSession, type AuthContext } from "../auth/session.js";
import { persistAnimalProductivityData } from "./animal-productivity.service.js";

const categorySchema = z.enum(["reptiles", "fish", "birds", "dogs_cats"]);
const fieldTypeSchema = z.enum(["text", "number", "date", "select", "multi_select", "boolean"]);
const parse = <T extends z.ZodType>(schema: T, body: unknown): z.output<T> => {
  const result = schema.safeParse(body);
  if (!result.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", {
    issues: result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })),
  });
  return result.data;
};
const parseId = (value: string | string[] | undefined) => {
  if (typeof value !== "string") throw new AppError(400, "INVALID_ID", "Invalid identifier");
  const result = z.string().uuid().safeParse(value);
  if (!result.success) throw new AppError(400, "INVALID_ID", "Invalid identifier");
  return result.data;
};
const templateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: categorySchema,
  species: z.string().trim().min(1).max(160),
  speciesId: z.string().uuid().nullable().optional(),
  defaults: z.record(z.string(), z.unknown()).default({}),
}).strict();
const fieldSchemaBase = z.object({
  category: categorySchema,
  speciesTemplateId: z.string().uuid().nullable().optional(),
  key: z.string().trim().min(1).max(60).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
  label: z.string().trim().min(1).max(120),
  fieldType: fieldTypeSchema,
  options: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
  unit: z.string().trim().max(24).nullable().optional(),
  isSearchable: z.boolean().default(true),
  isRequired: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(10000).default(0),
}).strict();
const fieldSchema = fieldSchemaBase.superRefine((value, ctx) => {
  if ((value.fieldType === "select" || value.fieldType === "multi_select") && (!value.options?.length || new Set(value.options).size !== value.options.length)) {
    ctx.addIssue({ code: "custom", path: ["options"], message: "Select fields require unique options" });
  }
});
const fieldPatchSchema = fieldSchemaBase.partial().superRefine((value, ctx) => {
  if (value.options !== undefined && (!value.options.length || new Set(value.options).size !== value.options.length)) {
    ctx.addIssue({ code: "custom", path: ["options"], message: "Select options must be non-empty and unique" });
  }
});
const tagSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#64748b"),
}).strict();
const bulkAssignmentSchema = z.object({
  animalIds: z.array(z.string().uuid()).min(1).max(500),
  tagIds: z.array(z.string().uuid()).max(50),
}).strict();
const animalTagsSchema = z.object({
  tagIds: z.array(z.string().uuid()).max(50),
}).strict();
const animalCustomFieldsSchema = z.object({
  values: z.array(z.object({ fieldId: z.string().uuid(), value: z.unknown() }).strict()).max(100),
}).strict();
const slug = (value: string) => value.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("it-IT")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export function createAnimalProductivityRouter() {
  const router = Router();

  router.get("/templates", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const categoryResult = req.query.category === undefined ? undefined : categorySchema.safeParse(req.query.category);
    if (categoryResult && !categoryResult.success) throw new AppError(400, "VALIDATION_ERROR", "Invalid category");
    const templates = await prisma.speciesTemplate.findMany({
      where: { userId: auth.userId, ...(categoryResult ? { category: categoryResult.data } : {}) },
      orderBy: [{ category: "asc" }, { species: "asc" }, { name: "asc" }],
    });
    res.status(200).json({ templates });
  });
  router.post("/templates", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(templateSchema, req.body);
    if (input.speciesId) {
      const species = await prisma.speciesCatalog.findFirst({ where: { id: input.speciesId, category: input.category }, select: { id: true } });
      if (!species) throw new AppError(400, "SPECIES_NOT_FOUND", "Species does not belong to this category");
    }
    const template = await prisma.speciesTemplate.create({ data: { ...input, userId: auth.userId, defaults: input.defaults as never } });
    res.status(201).json({ template });
  });
  router.patch("/templates/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseId(req.params.id!);
    const input = parse(templateSchema.partial(), req.body);
    if (Object.keys(input).length === 0) throw new AppError(400, "VALIDATION_ERROR", "At least one field is required");
    const existing = await prisma.speciesTemplate.findFirst({ where: { id, userId: auth.userId }, select: { category: true, speciesId: true } });
    if (!existing) throw new AppError(404, "SPECIES_TEMPLATE_NOT_FOUND", "Species template not found");
    const nextCategory = input.category ?? existing.category;
    const nextSpeciesId = input.speciesId === undefined ? existing.speciesId : input.speciesId;
    if (nextSpeciesId) {
      const species = await prisma.speciesCatalog.findFirst({ where: { id: nextSpeciesId, category: nextCategory }, select: { id: true } });
      if (!species) throw new AppError(400, "SPECIES_NOT_FOUND", "Species does not belong to this category");
    }
    const { defaults, ...templateFields } = input;
    const templateData = {
      ...templateFields,
      ...(defaults !== undefined ? { defaults: defaults as never } : {}),
    };
    const result = await prisma.speciesTemplate.updateMany({
      where: { id, userId: auth.userId },
      data: templateData,
    });
    if (!result.count) throw new AppError(404, "SPECIES_TEMPLATE_NOT_FOUND", "Species template not found");
    const template = await prisma.speciesTemplate.findFirst({ where: { id, userId: auth.userId } });
    res.status(200).json({ template });
  });
  router.delete("/templates/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const result = await prisma.speciesTemplate.deleteMany({ where: { id: parseId(req.params.id!), userId: auth.userId } });
    if (!result.count) throw new AppError(404, "SPECIES_TEMPLATE_NOT_FOUND", "Species template not found");
    res.status(204).end();
  });

  router.get("/custom-fields", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const categoryResult = req.query.category === undefined ? undefined : categorySchema.safeParse(req.query.category);
    if (categoryResult && !categoryResult.success) throw new AppError(400, "VALIDATION_ERROR", "Invalid category");
    const fields = await prisma.customFieldDefinition.findMany({
      where: { userId: auth.userId, ...(categoryResult ? { category: categoryResult.data } : {}) },
      orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { label: "asc" }],
    });
    res.status(200).json({ fields });
  });
  router.post("/custom-fields", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(fieldSchema, req.body);
    if (input.speciesTemplateId) {
      const template = await prisma.speciesTemplate.findFirst({ where: { id: input.speciesTemplateId, userId: auth.userId, category: input.category }, select: { id: true } });
      if (!template) throw new AppError(400, "SPECIES_TEMPLATE_NOT_FOUND", "Template is not available in this category");
    }
    const field = await prisma.customFieldDefinition.create({ data: { ...input, userId: auth.userId, options: input.options ? input.options as never : undefined } });
    res.status(201).json({ field });
  });
  router.patch("/custom-fields/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseId(req.params.id!);
    const input = parse(fieldPatchSchema, req.body);
    if (Object.keys(input).length === 0) throw new AppError(400, "VALIDATION_ERROR", "At least one field is required");
    const existing = await prisma.customFieldDefinition.findFirst({
      where: { id, userId: auth.userId },
      select: { category: true, speciesTemplateId: true, fieldType: true, options: true },
    });
    if (!existing) throw new AppError(404, "CUSTOM_FIELD_NOT_FOUND", "Custom field not found");
    const nextCategory = input.category ?? existing.category;
    const nextTemplateId = input.speciesTemplateId === undefined ? existing.speciesTemplateId : input.speciesTemplateId;
    if (nextTemplateId) {
      const template = await prisma.speciesTemplate.findFirst({ where: { id: nextTemplateId, userId: auth.userId, category: nextCategory }, select: { id: true } });
      if (!template) throw new AppError(400, "SPECIES_TEMPLATE_NOT_FOUND", "Template is not available in this category");
    }
    const nextType = input.fieldType ?? existing.fieldType;
    const nextOptions = input.options === undefined ? existing.options : input.options;
    if ((nextType === "select" || nextType === "multi_select")
      && (!Array.isArray(nextOptions) || nextOptions.length === 0 || new Set(nextOptions).size !== nextOptions.length)) {
      throw new AppError(400, "INVALID_CUSTOM_FIELD_OPTIONS", "Select fields require at least one unique option");
    }
    const changesScopeOrType = (input.category !== undefined && input.category !== existing.category)
      || (input.speciesTemplateId !== undefined && input.speciesTemplateId !== existing.speciesTemplateId)
      || (input.fieldType !== undefined && input.fieldType !== existing.fieldType)
      || (input.options !== undefined && input.options !== null);
    if (changesScopeOrType) {
      const valueCount = await prisma.animalCustomFieldValue.count({ where: { fieldId: id, userId: auth.userId } });
      if (valueCount > 0) throw new AppError(409, "CUSTOM_FIELD_IN_USE", "Delete or migrate existing values before changing this field's type, options or scope");
    }
    const result = await prisma.customFieldDefinition.updateMany({
      where: { id, userId: auth.userId },
      data: { ...input, ...(input.options ? { options: input.options as never } : {}) },
    });
    if (!result.count) throw new AppError(404, "CUSTOM_FIELD_NOT_FOUND", "Custom field not found");
    const field = await prisma.customFieldDefinition.findFirst({ where: { id, userId: auth.userId } });
    res.status(200).json({ field });
  });
  router.delete("/custom-fields/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const result = await prisma.customFieldDefinition.deleteMany({ where: { id: parseId(req.params.id!), userId: auth.userId } });
    if (!result.count) throw new AppError(404, "CUSTOM_FIELD_NOT_FOUND", "Custom field not found");
    res.status(204).end();
  });

  router.get("/tags", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const tags = await prisma.animalTag.findMany({ where: { userId: auth.userId }, orderBy: { name: "asc" }, include: { _count: { select: { assignments: true } } } });
    res.status(200).json({ tags });
  });
  router.post("/tags", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(tagSchema, req.body);
    const tagSlug = slug(input.name);
    if (!tagSlug) throw new AppError(400, "INVALID_TAG_NAME", "Tag name must contain letters or numbers");
    if (await prisma.animalTag.findFirst({ where: { userId: auth.userId, slug: tagSlug }, select: { id: true } })) {
      throw new AppError(409, "ANIMAL_TAG_EXISTS", "An equivalent tag already exists");
    }
    const tag = await prisma.animalTag.create({ data: { userId: auth.userId, name: input.name, slug: tagSlug, color: input.color } });
    res.status(201).json({ tag });
  });
  router.patch("/tags/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const id = parseId(req.params.id!);
    const input = parse(tagSchema.partial(), req.body);
    if (Object.keys(input).length === 0) throw new AppError(400, "VALIDATION_ERROR", "At least one field is required");
    const tagSlug = input.name === undefined ? undefined : slug(input.name);
    if (tagSlug !== undefined && !tagSlug) throw new AppError(400, "INVALID_TAG_NAME", "Tag name must contain letters or numbers");
    if (tagSlug) {
      const duplicate = await prisma.animalTag.findFirst({ where: { userId: auth.userId, slug: tagSlug, NOT: { id } }, select: { id: true } });
      if (duplicate) throw new AppError(409, "ANIMAL_TAG_EXISTS", "An equivalent tag already exists");
    }
    const result = await prisma.animalTag.updateMany({ where: { id, userId: auth.userId }, data: { ...input, ...(tagSlug ? { slug: tagSlug } : {}) } });
    if (!result.count) throw new AppError(404, "ANIMAL_TAG_NOT_FOUND", "Tag not found");
    const tag = await prisma.animalTag.findFirst({ where: { id, userId: auth.userId } });
    res.status(200).json({ tag });
  });
  router.delete("/tags/:id", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const result = await prisma.animalTag.deleteMany({ where: { id: parseId(req.params.id!), userId: auth.userId } });
    if (!result.count) throw new AppError(404, "ANIMAL_TAG_NOT_FOUND", "Tag not found");
    res.status(204).end();
  });
  router.put("/animals/:animalId/tags", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseId(req.params.animalId!);
    const input = parse(animalTagsSchema, req.body);
    const animal = await prisma.animal.findFirst({ where: { id: animalId, userId: auth.userId }, select: { id: true } });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    const ids = [...new Set(input.tagIds)];
    const tags = ids.length ? await prisma.animalTag.findMany({ where: { id: { in: ids }, userId: auth.userId }, select: { id: true } }) : [];
    if (tags.length !== ids.length) throw new AppError(400, "ANIMAL_TAG_NOT_FOUND", "One or more tags are not available");
    await prisma.$transaction(async (tx) => {
      await tx.animalTagAssignment.deleteMany({ where: { animalId, userId: auth.userId } });
      if (ids.length) await tx.animalTagAssignment.createMany({ data: ids.map((tagId) => ({ userId: auth.userId, animalId, tagId })) });
    });
    res.status(200).json({ tagIds: ids });
  });
  router.put("/animals/:animalId/custom-fields", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const animalId = parseId(req.params.animalId!);
    const input = parse(animalCustomFieldsSchema, req.body);
    const animal = await prisma.animal.findFirst({ where: { id: animalId, userId: auth.userId }, select: { id: true, category: true, speciesTemplateId: true } });
    if (!animal) throw new AppError(404, "ANIMAL_NOT_FOUND", "Animal not found");
    await prisma.$transaction(async (tx) => {
      await tx.animalCustomFieldValue.deleteMany({ where: { animalId, userId: auth.userId } });
      await persistAnimalProductivityData(tx, auth.userId, animalId, animal.category, { templateId: animal.speciesTemplateId, customFieldValues: input.values });
    });
    res.status(200).json({ saved: input.values.length });
  });
  router.put("/tags/assign", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const input = parse(bulkAssignmentSchema, req.body);
    const [animals, tags] = await Promise.all([
      prisma.animal.findMany({ where: { id: { in: input.animalIds }, userId: auth.userId }, select: { id: true } }),
      prisma.animalTag.findMany({ where: { id: { in: input.tagIds }, userId: auth.userId }, select: { id: true } }),
    ]);
    if (animals.length !== new Set(input.animalIds).size || tags.length !== new Set(input.tagIds).size) throw new AppError(400, "ANIMAL_TAG_ASSIGNMENT_INVALID", "Selected animals or tags are not available");
    await prisma.$transaction(async (tx) => {
      for (const animal of animals) {
        if (input.tagIds.length) await tx.animalTagAssignment.createMany({
          data: input.tagIds.map((tagId) => ({ userId: auth.userId, animalId: animal.id, tagId })), skipDuplicates: true,
        });
      }
    });
    res.status(200).json({ assignedAnimals: animals.length, assignedTags: tags.length });
  });

  return router;
}
