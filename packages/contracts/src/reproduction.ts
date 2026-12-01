import { z } from "zod";

export const statuses = ["planned", "active", "completed", "cancelled"] as const;
const eventTypes = ["pairing", "pairing_failed", "no_deposition", "observation", "ovulation", "gravid", "laying", "live_birth", "incubation_start", "hatch", "infertile_clutch", "embryonic_loss", "stillbirth", "post_hatch_loss", "loss", "other"] as const;
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const nullableUuid = z.string().uuid().nullable().optional();
export const eggStatuses = ["unknown", "fertile", "infertile", "damaged", "collapsed", "lost", "incubating", "hatched"] as const;
export const eggStatusSchema = z.enum(eggStatuses);

export const reproductionCycleStatusSchema = z.enum(statuses);
export const reproductiveEventTypeSchema = z.enum(eventTypes);
export const reproductionPageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(100),
});

export const createCycleSchema = z.object({
  name: z.string().trim().max(160).nullable().optional(),
  startedOn: dateOnly,
  endedOn: dateOnly.nullable().optional(),
  status: reproductionCycleStatusSchema.default("planned"),
  parentAAnimalId: nullableUuid,
  parentBAnimalId: nullableUuid,
  notes: z.string().trim().max(20_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.endedOn && value.endedOn < value.startedOn) {
    ctx.addIssue({ code: "custom", path: ["endedOn"], message: "End date cannot precede start date" });
  }
  if (value.parentAAnimalId && value.parentAAnimalId === value.parentBAnimalId) {
    ctx.addIssue({ code: "custom", path: ["parentBAnimalId"], message: "Parents must be different animals" });
  }
});

export const patchCycleSchema = z.object({
  name: z.string().trim().max(160).nullable().optional(),
  startedOn: dateOnly.optional(),
  endedOn: dateOnly.nullable().optional(),
  status: reproductionCycleStatusSchema.optional(),
  parentAAnimalId: nullableUuid,
  parentBAnimalId: nullableUuid,
  notes: z.string().trim().max(20_000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const createEventSchema = z.object({
  eventType: reproductiveEventTypeSchema,
  occurredAt: z.string().datetime({ offset: true }),
  animalId: nullableUuid,
  details: z.string().trim().max(20_000).nullable().optional(),
  temperatureC: z.coerce.number().min(-100).max(100).nullable().optional(),
  humidityPct: z.coerce.number().min(0).max(100).nullable().optional(),
}).strict();

export const patchEventSchema = z.object({
  eventType: reproductiveEventTypeSchema.optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  animalId: nullableUuid,
  details: z.string().trim().max(20_000).nullable().optional(),
  temperatureC: z.coerce.number().min(-100).max(100).nullable().optional(),
  humidityPct: z.coerce.number().min(0).max(100).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const createClutchSchema = z.object({
  cycleId: z.string().uuid(),
  sourceEventId: nullableUuid,
  laidOn: dateOnly,
  eggCount: z.coerce.number().int().min(0).max(10_000),
  status: z.string().trim().min(1).max(20).default("active"),
  incubatorLabel: z.string().trim().max(120).nullable().optional(),
  incubatorId: nullableUuid,
  incubationStartedAt: z.string().datetime({ offset: true }).nullable().optional(),
  targetTemperatureMinC: z.coerce.number().min(-20).max(60).nullable().optional(),
  targetTemperatureMaxC: z.coerce.number().min(-20).max(60).nullable().optional(),
  targetHumidityMinPct: z.coerce.number().min(0).max(100).nullable().optional(),
  targetHumidityMaxPct: z.coerce.number().min(0).max(100).nullable().optional(),
  checkIntervalHours: z.coerce.number().int().min(1).max(720).nullable().optional(),
  notes: z.string().trim().max(20_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.targetTemperatureMinC != null && value.targetTemperatureMaxC != null && value.targetTemperatureMinC > value.targetTemperatureMaxC) ctx.addIssue({ code: "custom", path: ["targetTemperatureMaxC"], message: "Maximum temperature must be at least the minimum" });
  if (value.targetHumidityMinPct != null && value.targetHumidityMaxPct != null && value.targetHumidityMinPct > value.targetHumidityMaxPct) ctx.addIssue({ code: "custom", path: ["targetHumidityMaxPct"], message: "Maximum humidity must be at least the minimum" });
});

export const patchClutchSchema = z.object({
  sourceEventId: nullableUuid,
  laidOn: dateOnly.optional(),
  eggCount: z.coerce.number().int().min(0).max(10_000).optional(),
  status: z.string().trim().min(1).max(20).optional(),
  incubatorLabel: z.string().trim().max(120).nullable().optional(),
  incubatorId: nullableUuid,
  incubationStartedAt: z.string().datetime({ offset: true }).nullable().optional(),
  targetTemperatureMinC: z.coerce.number().min(-20).max(60).nullable().optional(),
  targetTemperatureMaxC: z.coerce.number().min(-20).max(60).nullable().optional(),
  targetHumidityMinPct: z.coerce.number().min(0).max(100).nullable().optional(),
  targetHumidityMaxPct: z.coerce.number().min(0).max(100).nullable().optional(),
  checkIntervalHours: z.coerce.number().int().min(1).max(720).nullable().optional(),
  notes: z.string().trim().max(20_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.targetTemperatureMinC != null && value.targetTemperatureMaxC != null && value.targetTemperatureMinC > value.targetTemperatureMaxC) ctx.addIssue({ code: "custom", path: ["targetTemperatureMaxC"], message: "Maximum temperature must be at least the minimum" });
  if (value.targetHumidityMinPct != null && value.targetHumidityMaxPct != null && value.targetHumidityMinPct > value.targetHumidityMaxPct) ctx.addIssue({ code: "custom", path: ["targetHumidityMaxPct"], message: "Maximum humidity must be at least the minimum" });
}).refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const eggSchema = z.object({
  code: z.string().trim().max(80).nullable().optional(),
  status: eggStatusSchema.default("unknown"),
  laidAt: z.string().datetime({ offset: true }).nullable().optional(),
  expectedHatchAt: dateOnly.nullable().optional(),
  hatchedAt: dateOnly.nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.status === "hatched" && !value.hatchedAt) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "A hatch date is required for a hatched egg" });
  }
  if (value.status !== "hatched" && value.hatchedAt) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "A hatch date is only valid for a hatched egg" });
  }
  const laidDate = value.laidAt?.slice(0, 10);
  if (laidDate && value.expectedHatchAt && value.expectedHatchAt < laidDate) {
    ctx.addIssue({ code: "custom", path: ["expectedHatchAt"], message: "Expected hatch date cannot precede laying" });
  }
  if (laidDate && value.hatchedAt && value.hatchedAt < laidDate) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "Hatch date cannot precede laying" });
  }
});

export const patchEggSchema = z.object({
  incubatorId: nullableUuid,
  incubatorPosition: z.string().trim().max(80).nullable().optional(),
  code: z.string().trim().max(80).nullable().optional(),
  status: eggStatusSchema.optional(),
  laidAt: z.string().datetime({ offset: true }).nullable().optional(),
  expectedHatchAt: dateOnly.nullable().optional(),
  hatchedAt: dateOnly.nullable().optional(),
  offspringAnimalId: nullableUuid,
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.status === "hatched" && value.hatchedAt === null) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "A hatch date is required when setting hatched status" });
  }
  if (value.status !== undefined && value.status !== "hatched" && value.hatchedAt) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "A hatch date is only valid for a hatched egg" });
  }
  if (value.status === "hatched" && value.hatchedAt === null) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "A hatch date is required for a hatched egg" });
  }
  if (value.status !== undefined && value.status !== "hatched" && value.offspringAnimalId) {
    ctx.addIssue({ code: "custom", path: ["offspringAnimalId"], message: "A linked hatchling requires hatched status" });
  }
  const laidDate = value.laidAt?.slice(0, 10);
  if (laidDate && value.expectedHatchAt && value.expectedHatchAt < laidDate) {
    ctx.addIssue({ code: "custom", path: ["expectedHatchAt"], message: "Expected hatch date cannot precede laying" });
  }
  if (laidDate && value.hatchedAt && value.hatchedAt < laidDate) {
    ctx.addIssue({ code: "custom", path: ["hatchedAt"], message: "Hatch date cannot precede laying" });
  }
}).refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const eggMeasurementSchema = z.object({
  measuredAt: z.string().datetime({ offset: true }),
  weightG: z.coerce.number().positive().max(100_000),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict();

export const incubatorSchema = z.object({
  name: z.string().trim().min(1).max(120),
  identifier: z.string().trim().max(80).nullable().optional(),
  capacity: z.coerce.number().int().positive().max(100_000).nullable().optional(),
  maintenanceIntervalDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
  nextMaintenanceAt: z.string().datetime({ offset: true }).nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict();

export const patchIncubatorSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  identifier: z.string().trim().max(80).nullable().optional(),
  capacity: z.coerce.number().int().positive().max(100_000).nullable().optional(),
  maintenanceIntervalDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
  nextMaintenanceAt: z.string().datetime({ offset: true }).nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const patchEggMeasurementSchema = z.object({
  measuredAt: z.string().datetime({ offset: true }).optional(),
  weightG: z.coerce.number().positive().max(100_000).optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const incubatorMaintenanceSchema = z.object({
  occurredAt: z.string().datetime({ offset: true }),
  eventType: z.enum(["cleaning", "calibration", "repair", "inspection", "other"]),
  notes: z.string().trim().max(10_000).nullable().optional(),
  maintenanceIntervalDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
  nextMaintenanceAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export const speciesBreedingProfileSchema = z.object({
  species: z.string().trim().min(1).max(160),
  femaleMinAgeMonths: z.coerce.number().int().min(0).max(1200).nullable().optional(),
  maleMinAgeMonths: z.coerce.number().int().min(0).max(1200).nullable().optional(),
  femaleMinWeightG: z.coerce.number().positive().max(10_000_000).nullable().optional(),
  maleMinWeightG: z.coerce.number().positive().max(10_000_000).nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict();

export const hatchlingCareSchema = z.object({
  firstFeedingAt: z.string().datetime({ offset: true }).nullable().optional(),
  firstFeedingAccepted: z.boolean().nullable().optional(),
  firstShedAt: z.string().datetime({ offset: true }).nullable().optional(),
  readyForRehomingAt: z.string().datetime({ offset: true }).nullable().optional(),
  availabilityStatus: z.enum(["not_available", "available", "reserved", "transferred"]).optional(),
  healthStatus: z.enum(["unknown", "healthy", "monitoring", "treatment"]).optional(),
  healthNotes: z.string().trim().max(10_000).nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict();

export const incubationSchema = z.object({
  recordedAt: z.string().datetime({ offset: true }),
  temperatureC: z.coerce.number().min(-100).max(100).nullable().optional(),
  humidityPct: z.coerce.number().min(0).max(100).nullable().optional(),
  eventType: z.string().trim().min(1).max(24),
  notes: z.string().trim().max(10_000).nullable().optional(),
}).strict();

export const offspringSchema = z.object({
  cycleId: z.string().uuid(),
  clutchId: z.string().uuid().nullable().optional(),
  bornOn: dateOnly,
  count: z.coerce.number().int().min(0).max(10_000),
  notes: z.string().trim().max(20_000).nullable().optional(),
}).strict();

export const patchOffspringSchema = z.object({
  clutchId: nullableUuid,
  bornOn: dateOnly.optional(),
  count: z.coerce.number().int().min(0).max(10_000).optional(),
  notes: z.string().trim().max(20_000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const newAnimalSchema = z.object({
  name: z.string().trim().min(1).max(120),
  identifier: z.string().trim().max(120).nullable().optional(),
  species: z.string().trim().min(1).max(160),
  sex: z.enum(["male", "female", "unknown"]).default("unknown"),
  morph: z.string().trim().max(200).nullable().optional(),
  birthDate: dateOnly.nullable().optional(),
  geneticsNotes: z.string().trim().max(10_000).nullable().optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
  locationLabel: z.string().trim().max(160).nullable().optional(),
  originDescription: z.string().trim().max(5_000).nullable().optional(),
  acquiredDate: dateOnly.nullable().optional(),
  birthDateEstimated: z.boolean().optional(),
  motherAnimalId: nullableUuid,
  fatherAnimalId: nullableUuid,
  eggId: nullableUuid,
  initialWeightG: z.coerce.number().positive().max(100_000).nullable().optional(),
}).strict();

export type ReproductionCycleStatus = z.infer<typeof reproductionCycleStatusSchema>;
export type ReproductiveEventType = z.infer<typeof reproductiveEventTypeSchema>;
export type CreateReproductionCycleInput = z.input<typeof createCycleSchema>;
export type PatchReproductionCycleInput = z.input<typeof patchCycleSchema>;
export type CreateReproductiveEventInput = z.input<typeof createEventSchema>;
export type PatchReproductiveEventInput = z.input<typeof patchEventSchema>;
export type CreateClutchInput = z.input<typeof createClutchSchema>;
export type PatchClutchInput = z.input<typeof patchClutchSchema>;
export type EggInput = z.input<typeof eggSchema>;
export type IncubationLogInput = z.input<typeof incubationSchema>;
export type OffspringBatchInput = z.input<typeof offspringSchema>;

export interface AnimalSummaryDto {
  id: string;
  name: string;
  identifier?: string | null;
  species?: string;
  category?: "reptiles" | "fish" | "birds" | "dogs_cats";
}

export interface ReproductiveEventDto {
  id: string;
  eventType: ReproductiveEventType;
  occurredAt: string;
  animalId: string | null;
  details: string | null;
  temperatureC: number | null;
  humidityPct: number | null;
  animal?: Pick<AnimalSummaryDto, "id" | "name"> | null;
}

export interface EggHistoryDto {
  id: string;
  status: typeof eggStatuses[number];
  occurredAt: string;
  notes: string | null;
}
export interface EggMeasurementDto { id: string; eggId: string; measuredAt: string; weightG: number; notes: string | null; }
export interface IncubatorDto { id: string; name: string; identifier: string | null; capacity: number | null; maintenanceIntervalDays?: number | null; nextMaintenanceAt?: string | null; notes: string | null; isActive: boolean; }
export interface IncubatorMaintenanceDto { id: string; incubatorId: string; occurredAt: string; eventType: string; notes: string | null; }
export interface HatchlingCareDto { id: string; animalId: string; firstFeedingAt: string | null; firstFeedingAccepted: boolean | null; firstShedAt: string | null; readyForRehomingAt: string | null; availabilityStatus: "not_available" | "available" | "reserved" | "transferred"; healthStatus: "unknown" | "healthy" | "monitoring" | "treatment"; healthNotes: string | null; notes: string | null; }

export interface EggDto {
  id: string;
  clutchId: string;
  code: string | null;
  status: typeof eggStatuses[number];
  hatchedAt?: string | null;
  laidAt?: string | null;
  expectedHatchAt?: string | null;
  measurements?: EggMeasurementDto[];
  photoUrl?: string | null;
  offspringAnimalId?: string | null;
  offspringAnimal?: AnimalSummaryDto | null;
  history?: EggHistoryDto[];
  notes: string | null;
  incubatorId?: string | null;
  incubatorPosition?: string | null;
  currentIncubator?: { id: string; name: string; identifier: string | null } | null;
}

export interface IncubationLogDto {
  id: string;
  clutchId: string;
  recordedAt: string;
  temperatureC: number | null;
  humidityPct: number | null;
  eventType: string;
  notes: string | null;
}

export interface ClutchDto {
  id: string;
  cycleId: string;
  sourceEventId?: string | null;
  laidOn: string;
  eggCount: number;
  status: string;
  incubatorLabel: string | null;
  incubatorId?: string | null;
  incubationStartedAt: string | null;
  targetTemperatureMinC?: number | null;
  targetTemperatureMaxC?: number | null;
  targetHumidityMinPct?: number | null;
  targetHumidityMaxPct?: number | null;
  checkIntervalHours?: number | null;
  notes: string | null;
  _count?: { eggs: number; incubationLogs: number };
}

export interface OffspringBatchDto {
  id: string;
  cycleId: string;
  clutchId: string | null;
  bornOn: string;
  count: number;
  notes: string | null;
  cycle?: Pick<ReproductionCycleSummaryDto, "id" | "name">;
  clutch?: Pick<ClutchDto, "id" | "laidOn" | "eggCount"> | null;
  _count?: { originAnimals: number };
}

export interface ReproductionCycleSummaryDto {
  id: string;
  name: string | null;
  startedOn: string;
  endedOn: string | null;
  status: ReproductionCycleStatus;
  parentAAnimalId: string | null;
  parentBAnimalId: string | null;
  notes: string | null;
  parentA?: AnimalSummaryDto | null;
  parentB?: AnimalSummaryDto | null;
  _count?: { events: number; clutches: number; offspringBatches: number };
}

export interface ReproductionCycleDto extends ReproductionCycleSummaryDto {
  events: ReproductiveEventDto[];
  clutches: ClutchDto[];
  offspringBatches: OffspringBatchDto[];
}

export interface ClutchDetailDto extends ClutchDto {
  cycle: Pick<ReproductionCycleSummaryDto, "id" | "name" | "status">;
  incubator?: Pick<IncubatorDto, "id" | "name" | "identifier" | "isActive" | "maintenanceIntervalDays" | "nextMaintenanceAt"> | null;
  sourceEvent?: Pick<ReproductiveEventDto, "id" | "eventType" | "occurredAt"> | null;
  eggs: EggDto[];
  offspringBatches?: Array<OffspringBatchDto & {
    originAnimals?: Array<Pick<AnimalSummaryDto, "id" | "name" | "identifier" | "species">>;
  }>;
  incubationLogs: IncubationLogDto[];
  monitoring?: { temperatureOutOfRange: number; humidityOutOfRange: number; lastCheckAt: string | null; nextCheckDueAt: string | null; averageTemperatureC: number | null; averageHumidityPct: number | null };
  eggSummary?: { registered: number; declared: number; unregisteredDeclared: number; byStatus: Record<string, number>; hatchRatePct: number | null; averageIncubationDays: number | null };
  history?: Array<{ id: string; action: string; occurredAt: string; details: unknown; notes: string | null }>;
}

export interface ReproductionRecordDto {
  id: string;
  name?: string | null;
  startedOn?: string;
  endedOn?: string | null;
  status?: string;
  parentAAnimalId?: string | null;
  parentBAnimalId?: string | null;
  laidOn?: string;
  eggCount?: number;
  incubatorLabel?: string | null;
  incubationStartedAt?: string | null;
  occurredAt?: string;
  eventType?: string;
  animalId?: string | null;
  details?: string | null;
  temperatureC?: number | null;
  humidityPct?: number | null;
  recordedAt?: string;
  clutchId?: string | null;
  code?: string | null;
  notes?: string | null;
  bornOn?: string;
  count?: number;
  parentA?: AnimalSummaryDto | null;
  parentB?: AnimalSummaryDto | null;
  animal?: Pick<AnimalSummaryDto, "id" | "name"> | null;
  cycle?: Pick<ReproductionCycleSummaryDto, "id" | "name" | "status">;
  _count?: { events?: number; clutches?: number; offspringBatches?: number; eggs?: number; incubationLogs?: number };
  events?: ReproductiveEventDto[];
  clutches?: ClutchDto[];
  offspringBatches?: OffspringBatchDto[];
  eggs?: EggDto[];
  incubationLogs?: IncubationLogDto[];
}
