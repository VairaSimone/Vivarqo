import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { requireSession, type AuthContext } from "../auth/session.js";

const TUTORIAL_VERSION = 1;
const milestonesByCategory = {
  reptiles: ["animal", "feeding", "weight", "shed", "reminder", "clutch", "egg"],
  fish: ["aquarium", "reading", "population"],
  birds: ["aviary", "bird", "assignment", "pair"],
  dogs_cats: ["animal", "care", "reproduction"],
} as const;
type AnimalCategory = keyof typeof milestonesByCategory;
type TutorialAction = "start" | "progress" | "interrupt" | "skip" | "complete";

const suggestions = ["animal-care", "clutch-eggs"] as const;
const animalCategories = ["reptiles", "fish", "birds", "dogs_cats"] as const;
const configurationSchema = z.object({
  categories: z.array(z.enum(animalCategories)).min(1).max(animalCategories.length)
    .refine((categories) => new Set(categories).size === categories.length, "Categories must be unique"),
}).strict();
const tutorialActionSchema = z.object({
  action: z.enum(["start", "progress", "interrupt", "skip", "complete"]),
  step: z.number().int().min(0).max(10).optional(),
}).strict();

type TutorialConfiguration = {
  tutorialStatus: string;
  tutorialStep: number;
  tutorialVersion: number;
  tutorialStartedAt: Date | null;
  tutorialCompletedAt: Date | null;
  tutorialSkippedAt: Date | null;
  tutorialInterruptedAt: Date | null;
};

function tutorialState(configuration: TutorialConfiguration | null) {
  return {
    status: configuration?.tutorialStatus ?? "not_started",
    step: configuration?.tutorialStep ?? 0,
    version: configuration?.tutorialVersion ?? TUTORIAL_VERSION,
    startedAt: configuration?.tutorialStartedAt ?? null,
    completedAt: configuration?.tutorialCompletedAt ?? null,
    skippedAt: configuration?.tutorialSkippedAt ?? null,
    interruptedAt: configuration?.tutorialInterruptedAt ?? null,
  };
}

export function createOnboardingRouter() {
  const router = Router();

  router.get("/configuration", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const configuration = await prisma.accountConfiguration.findUnique({
      where: { userId: auth.userId },
      select: { animalCategories: true, configuredAt: true },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      categories: configuration?.animalCategories ?? [],
      configuredAt: configuration?.configuredAt ?? null,
    });
  });

  router.post("/configuration", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const parsed = configurationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Select at least one valid animal category", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })),
      });
    }
    const configuration = await prisma.accountConfiguration.upsert({
      where: { userId: auth.userId },
      create: {
        userId: auth.userId,
        animalCategories: parsed.data.categories,
      },
      update: {
        animalCategories: parsed.data.categories,
      },
      select: { animalCategories: true, configuredAt: true },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      categories: configuration.animalCategories,
      configuredAt: configuration.configuredAt,
    });
  });

  // Tutorial state belongs to the account configuration, not to the current
  // browser. A user can therefore resume the same step from another device.
  router.get("/tutorial", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const configuration = await prisma.accountConfiguration.findUnique({
      where: { userId: auth.userId },
      select: {
        tutorialStatus: true,
        tutorialStep: true,
        tutorialVersion: true,
        tutorialStartedAt: true,
        tutorialCompletedAt: true,
        tutorialSkippedAt: true,
        tutorialInterruptedAt: true,
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json(tutorialState(configuration));
  });

  router.post("/tutorial", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const parsed = tutorialActionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid tutorial action", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })),
      });
    }

    const configuration = await prisma.accountConfiguration.findUnique({
      where: { userId: auth.userId },
      select: {
        animalCategories: true,
        tutorialStatus: true,
        tutorialStep: true,
        tutorialVersion: true,
        tutorialStartedAt: true,
        tutorialCompletedAt: true,
        tutorialSkippedAt: true,
        tutorialInterruptedAt: true,
      },
    });
    if (!configuration || configuration.animalCategories.length === 0) {
      throw new AppError(409, "ONBOARDING_CONFIGURATION_REQUIRED", "Complete the initial workspace configuration first");
    }

    const now = new Date();
    const { action, step } = parsed.data;
    const nextStep = step ?? configuration.tutorialStep;
    let data: {
      tutorialStatus: string;
      tutorialStep: number;
      tutorialVersion: number;
      tutorialStartedAt?: Date;
      tutorialCompletedAt: Date | null;
      tutorialSkippedAt: Date | null;
      tutorialInterruptedAt: Date | null;
    };

    if (action === "start") {
      // Explicitly opening a finished or skipped tour starts a fresh review.
      // Interrupted/in-progress tours resume at the last persisted step.
      const restart = configuration.tutorialVersion !== TUTORIAL_VERSION
        || configuration.tutorialStatus === "not_started"
        || configuration.tutorialStatus === "completed"
        || configuration.tutorialStatus === "skipped";
      data = {
        tutorialStatus: "in_progress",
        tutorialStep: restart ? 0 : configuration.tutorialStep,
        tutorialVersion: TUTORIAL_VERSION,
        tutorialStartedAt: restart ? now : (configuration.tutorialStartedAt ?? now),
        tutorialCompletedAt: null,
        tutorialSkippedAt: null,
        tutorialInterruptedAt: null,
      };
    } else if (action === "progress") {
      data = {
        tutorialStatus: "in_progress",
        tutorialStep: nextStep,
        tutorialVersion: TUTORIAL_VERSION,
        tutorialStartedAt: configuration.tutorialStartedAt ?? now,
        tutorialCompletedAt: null,
        tutorialSkippedAt: null,
        tutorialInterruptedAt: null,
      };
    } else if (action === "interrupt") {
      data = {
        tutorialStatus: "interrupted",
        tutorialStep: nextStep,
        tutorialVersion: TUTORIAL_VERSION,
        tutorialStartedAt: configuration.tutorialStartedAt ?? now,
        tutorialCompletedAt: null,
        tutorialSkippedAt: null,
        tutorialInterruptedAt: now,
      };
    } else if (action === "skip") {
      data = {
        tutorialStatus: "skipped",
        tutorialStep: nextStep,
        tutorialVersion: TUTORIAL_VERSION,
        tutorialStartedAt: configuration.tutorialStartedAt ?? now,
        tutorialCompletedAt: null,
        tutorialSkippedAt: now,
        tutorialInterruptedAt: null,
      };
    } else {
      data = {
        tutorialStatus: "completed",
        tutorialStep: nextStep,
        tutorialVersion: TUTORIAL_VERSION,
        tutorialStartedAt: configuration.tutorialStartedAt ?? now,
        tutorialCompletedAt: now,
        tutorialSkippedAt: null,
        tutorialInterruptedAt: null,
      };
    }

    const updated = await prisma.accountConfiguration.update({
      where: { userId: auth.userId },
      data,
      select: {
        tutorialStatus: true,
        tutorialStep: true,
        tutorialVersion: true,
        tutorialStartedAt: true,
        tutorialCompletedAt: true,
        tutorialSkippedAt: true,
        tutorialInterruptedAt: true,
      },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json(tutorialState(updated));
  });

  router.get("/progress", requireSession, async (_req, res) => {
    const auth = res.locals.auth as AuthContext;
    const userId = auth.userId;
    const [
      configuration,
      reptileAnimals, reptileFeedings, reptileWeights, reptileSheds, reminders, clutches, eggs,
      aquariums, aquariumReadings, aquariumPopulations,
      aviaries, birdAnimals, aviaryAssignments, birdPairs,
      companionAnimals, companionCare, companionReproductions,
      events,
    ] = await Promise.all([
      prisma.accountConfiguration.findUnique({
        where: { userId },
        select: { animalCategories: true },
      }),
      prisma.animal.count({ where: { userId, category: "reptiles" } }),
      prisma.feedingEntry.count({
        where: {
          session: { is: { userId } },
          animal: { is: { userId, category: "reptiles" } },
        },
      }),
      prisma.weightMeasurement.count({ where: { animal: { is: { userId, category: "reptiles" } } } }),
      prisma.shedRecord.count({ where: { animal: { is: { userId, category: "reptiles" } } } }),
      prisma.reminderRule.count({ where: { userId } }),
      prisma.clutch.count({
        where: {
          cycle: {
            is: {
              userId,
              OR: [{ parentA: { is: { category: "reptiles" } } }, { parentB: { is: { category: "reptiles" } } }],
            },
          },
        },
      }),
      prisma.egg.count({
        where: {
          clutch: {
            is: {
              cycle: {
                is: {
                  userId,
                  OR: [{ parentA: { is: { category: "reptiles" } } }, { parentB: { is: { category: "reptiles" } } }],
                },
              },
            },
          },
        },
      }),
      prisma.aquarium.count({ where: { userId } }),
      prisma.aquariumWaterReading.count({ where: { aquarium: { is: { userId } } } }),
      prisma.aquariumPopulation.count({ where: { aquarium: { is: { userId } } } }),
      prisma.aviary.count({ where: { userId } }),
      prisma.animal.count({ where: { userId, category: "birds" } }),
      prisma.aviaryBird.count({ where: { animal: { is: { userId, category: "birds" } } } }),
      prisma.birdBreedingPair.count({ where: { userId } }),
      prisma.animal.count({ where: { userId, category: "dogs_cats" } }),
      prisma.companionCareRecord.count({
        where: { userId, deletedAt: null, animal: { is: { userId, category: "dogs_cats" } } },
      }),
      prisma.companionReproduction.count({ where: { userId } }),
      prisma.auditEvent.findMany({
        where: { userId, action: { in: ["onboarding.milestone_completed", "onboarding.suggestion_dismissed"] } },
        select: { action: true, entityType: true },
      }),
    ]);

    const current: Record<AnimalCategory, Record<string, boolean>> = {
      reptiles: {
        animal: reptileAnimals > 0,
        feeding: reptileFeedings > 0,
        weight: reptileWeights > 0,
        shed: reptileSheds > 0,
        reminder: reminders > 0,
        clutch: clutches > 0,
        egg: eggs > 0,
      },
      fish: {
        aquarium: aquariums > 0,
        reading: aquariumReadings > 0,
        population: aquariumPopulations > 0,
      },
      birds: {
        aviary: aviaries > 0,
        bird: birdAnimals > 0,
        assignment: aviaryAssignments > 0,
        pair: birdPairs > 0,
      },
      dogs_cats: {
        animal: companionAnimals > 0,
        care: companionCare > 0,
        reproduction: companionReproductions > 0,
      },
    };

    const historical = new Set<string>();
    const dismissed = new Set<string>();
    for (const event of events) {
      if (event.action === "onboarding.suggestion_dismissed") {
        if (event.entityType) dismissed.add(event.entityType);
        continue;
      }
      if (event.action !== "onboarding.milestone_completed" || !event.entityType) continue;
      historical.add(event.entityType.includes(":") ? event.entityType : "reptiles:" + event.entityType);
    }

    // Save observed milestones. Completed steps remain completed even if a user
    // later archives or removes the record that originally fulfilled the step.
    const newlyCompleted: Array<{ userId: string; action: string; entityType: string; metadata: { source: string } }> = [];
    for (const [category, milestones] of Object.entries(milestonesByCategory) as Array<[AnimalCategory, readonly string[]]>) {
      for (const key of milestones) {
        const milestoneId = category + ":" + key;
        if (current[category][key] && !historical.has(milestoneId)) {
          newlyCompleted.push({
            userId,
            action: "onboarding.milestone_completed",
            entityType: milestoneId,
            metadata: { source: "observed_account_data" },
          });
          historical.add(milestoneId);
        }
      }
    }
    if (newlyCompleted.length) {
      await prisma.auditEvent.createMany({ data: newlyCompleted, skipDuplicates: true });
    }

    const completed = Object.fromEntries(
      (Object.entries(milestonesByCategory) as Array<[AnimalCategory, readonly string[]]>).map(([category, milestones]) => [
        category,
        Object.fromEntries(milestones.map((key) => [
          key,
          historical.has(category + ":" + key) || current[category][key],
        ])),
      ]),
    );

    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({
      categories: configuration?.animalCategories ?? [],
      completed,
      dismissedSuggestions: suggestions.filter((key) => dismissed.has(key)),
    });
  });

  router.post("/suggestions/:key/dismiss", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    const key = z.enum(suggestions).safeParse(req.params.key);
    if (!key.success) throw new AppError(400, "VALIDATION_ERROR", "Unknown onboarding suggestion");
    const exists = await prisma.auditEvent.findFirst({
      where: { userId: auth.userId, action: "onboarding.suggestion_dismissed", entityType: key.data },
      select: { id: true },
    });
    if (!exists) {
      await prisma.auditEvent.create({
        data: { userId: auth.userId, action: "onboarding.suggestion_dismissed", entityType: key.data },
      });
    }
    res.status(204).send();
  });

  return router;
}
