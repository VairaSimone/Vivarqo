import type { Prisma } from "../../generated/prisma/client.js";
import { z } from "zod";

export const broadcastChannelSchema = z.enum(["email", "push", "both"]);

export const broadcastFiltersSchema = z.object({
  locale: z.enum(["all", "it", "en"]).default("all"),
  subscription: z.enum(["all", "free", "paid"]).default("all"),
  hasAnimals: z.enum(["all", "yes", "no"]).default("all"),
  emailVerification: z.enum(["all", "verified", "unverified"]).default("all"),
  registeredAfter: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  registeredBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  includePlatformAdmins: z.boolean().default(false),
}).strict().superRefine((value, context) => {
  if (value.registeredAfter && value.registeredBefore && value.registeredAfter > value.registeredBefore) {
    context.addIssue({
      code: "custom",
      path: ["registeredBefore"],
      message: "Registration end date must not precede the start date",
    });
  }
  for (const [field, valueText] of [["registeredAfter", value.registeredAfter], ["registeredBefore", value.registeredBefore]] as const) {
    if (valueText && Number.isNaN(Date.parse(valueText + "T00:00:00.000Z"))) {
      context.addIssue({ code: "custom", path: [field], message: "Invalid calendar date" });
    }
  }
});

export const broadcastPreviewSchema = z.object({
  channel: broadcastChannelSchema,
  filters: broadcastFiltersSchema,
}).strict();

const localizedMessageSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(900),
}).strict();

export const createBroadcastSchema = broadcastPreviewSchema.extend({
  italian: localizedMessageSchema,
  english: localizedMessageSchema,
}).strict();

export type BroadcastChannel = z.infer<typeof broadcastChannelSchema>;
export type BroadcastFilters = z.infer<typeof broadcastFiltersSchema>;
export type CreateBroadcastInput = z.infer<typeof createBroadcastSchema>;

const PREMIUM_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const;

export const broadcastEmailEligibility: Prisma.UserWhereInput = {
  emailVerifiedAt: { not: null },
  notificationPreferences: { is: { serviceEmailEnabled: true } },
};

export const broadcastPushEligibility: Prisma.UserWhereInput = {
  notificationPreferences: { is: { pushEnabled: true } },
  pushSubscriptions: { some: {} },
};

export function buildBroadcastBaseWhere(filters: BroadcastFilters): Prisma.UserWhereInput {
  const conditions: Prisma.UserWhereInput[] = [
    { deletedAt: null, accountStatus: "active" },
  ];

  if (!filters.includePlatformAdmins) conditions.push({ isPlatformAdmin: false });
  if (filters.locale !== "all") conditions.push({ locale: filters.locale });
  if (filters.emailVerification === "verified") conditions.push({ emailVerifiedAt: { not: null } });
  if (filters.emailVerification === "unverified") conditions.push({ emailVerifiedAt: null });
  if (filters.hasAnimals === "yes") conditions.push({ animals: { some: {} } });
  if (filters.hasAnimals === "no") conditions.push({ animals: { none: {} } });

  if (filters.subscription === "paid") {
    conditions.push({ subscription: { is: { status: { in: [...PREMIUM_SUBSCRIPTION_STATUSES] } } } });
  } else if (filters.subscription === "free") {
    conditions.push({
      OR: [
        { subscription: { is: null } },
        { subscription: { is: { status: { notIn: [...PREMIUM_SUBSCRIPTION_STATUSES] } } } },
      ],
    });
  }

  if (filters.registeredAfter || filters.registeredBefore) {
    conditions.push({
      createdAt: {
        ...(filters.registeredAfter ? { gte: new Date(filters.registeredAfter + "T00:00:00.000Z") } : {}),
        ...(filters.registeredBefore ? { lt: new Date(new Date(filters.registeredBefore + "T00:00:00.000Z").getTime() + 24 * 60 * 60 * 1000) } : {}),
      },
    });
  }

  return { AND: conditions };
}

export function buildBroadcastRecipientWhere(
  filters: BroadcastFilters,
  channel: BroadcastChannel,
  afterUserId?: string | null,
): Prisma.UserWhereInput {
  const eligible = channel === "email"
    ? broadcastEmailEligibility
    : channel === "push"
      ? broadcastPushEligibility
      : { OR: [broadcastEmailEligibility, broadcastPushEligibility] };

  return {
    AND: [
      buildBroadcastBaseWhere(filters),
      eligible,
      ...(afterUserId ? [{ id: { gt: afterUserId } }] : []),
    ],
  };
}
