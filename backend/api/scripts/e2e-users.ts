import argon2 from "argon2";
import { env } from "../src/config/env.js";
import { prisma } from "../src/db/prisma.js";
import { CURRENT_TERMS_VERSION } from "../src/modules/auth/auth.schemas.js";

const databaseName = new URL(env.DATABASE_URL).pathname.replace(/^\//, "");
if (env.NODE_ENV !== "test" || !/(test|e2e)/i.test(databaseName)) {
  throw new Error("E2E fixtures are restricted to NODE_ENV=test and a test/e2e database");
}

const password = "Vivarqo-E2E-Only-2026!";
const accounts = [
  { email: "e2e-owner@vivarqo.test", displayName: "E2E Owner" },
  { email: "e2e-other@vivarqo.test", displayName: "E2E Other" },
];

async function cleanAccounts() {
  const users = await prisma.user.findMany({
    where: { email: { in: accounts.map((account) => account.email) } },
    select: { id: true },
  });
  const userIds = users.map((user) => user.id);
  if (userIds.length === 0) return;

  const ownedAnimals = { userId: { in: userIds } };
  const ownedCycles = { userId: { in: userIds } };
  const ownedClutches = { cycle: { is: ownedCycles } };

  await prisma.$transaction(async (tx) => {
    // Remove references to animals/documents before deleting their owners.
    await tx.financeEntry.deleteMany({ where: { userId: { in: userIds } } });
    await tx.document.deleteMany({ where: { userId: { in: userIds } } });
    await tx.publicShare.deleteMany({ where: { userId: { in: userIds } } });

    // Feeding entries cascade from their sessions; other care records restrict animal deletion.
    await tx.feedingSession.deleteMany({ where: { userId: { in: userIds } } });
    await tx.weightMeasurement.deleteMany({ where: { animal: { is: ownedAnimals } } });
    await tx.shedRecord.deleteMany({ where: { animal: { is: ownedAnimals } } });
    await tx.animalNote.deleteMany({ where: { animal: { is: ownedAnimals } } });
    await tx.animalGeneticTrait.deleteMany({
      where: {
        OR: [
          { animal: { is: ownedAnimals } },
          { sourceAnimal: { is: ownedAnimals } },
        ],
      },
    });
    await tx.task.deleteMany({ where: { userId: { in: userIds } } });
    await tx.reminderRule.deleteMany({ where: { userId: { in: userIds } } });

    // Bird pairs, companion reproduction and health records use restrictive references to animals/cycles.
    await tx.birdBreedingPair.deleteMany({ where: { userId: { in: userIds } } });
    await tx.companionReproduction.deleteMany({ where: { userId: { in: userIds } } });
    await tx.healthRecord.deleteMany({ where: { animal: { is: ownedAnimals } } });

    // Reproduction records have restrictive parent/child relations.
    await tx.reproductiveEvent.deleteMany({
      where: {
        OR: [
          { cycle: { is: ownedCycles } },
          { animal: { is: ownedAnimals } },
        ],
      },
    });
    await tx.egg.deleteMany({ where: { clutch: { is: ownedClutches } } });
    await tx.incubationLog.deleteMany({ where: { clutch: { is: ownedClutches } } });

    // The origin relations use RESTRICT: clear them before removing their batches.
    await tx.animal.updateMany({
      where: ownedAnimals,
      data: { originClutchId: null, originOffspringBatchId: null },
    });
    await tx.offspringBatch.deleteMany({ where: { cycle: { is: ownedCycles } } });
    await tx.clutch.deleteMany({ where: ownedClutches });
    await tx.reproductionCycle.deleteMany({ where: ownedCycles });

    // Inventory movements restrict deleting their item.
    await tx.stockMovement.deleteMany({ where: { item: { is: { userId: { in: userIds } } } } });
    await tx.inventoryLot.deleteMany({ where: { item: { is: { userId: { in: userIds } } } } });
    await tx.inventoryItem.deleteMany({ where: { userId: { in: userIds } } });

    // Transfer history is intentionally RESTRICT-linked to animals. Remove only
    // fixture-owned transfer rows before deleting the corresponding test animals.
    await tx.animalTransfer.deleteMany({ where: { userId: { in: userIds } } });
    await tx.animal.deleteMany({ where: ownedAnimals });
    await tx.animalLocationMove.deleteMany({ where: { userId: { in: userIds } } });
    // Location parents are RESTRICT-linked; remove nested fixture locations from leaves upward.
    while (true) {
      const leaves = await tx.animalLocation.findMany({
        where: { userId: { in: userIds }, children: { none: {} } },
        select: { id: true },
      });
      if (leaves.length === 0) {
        const remaining = await tx.animalLocation.count({ where: { userId: { in: userIds } } });
        if (remaining > 0) throw new Error("E2E fixture location tree contains a cycle or an unremovable parent reference");
        break;
      }
      await tx.animalLocation.deleteMany({ where: { id: { in: leaves.map((leaf) => leaf.id) } } });
    }
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
}

try {
  await cleanAccounts();

  if (process.argv.includes("--cleanup")) {
    process.stdout.write("E2E accounts and dependent records cleaned.\\n");
  } else {
    const passwordHash = await argon2.hash(password);
    const termsAcceptedAt = new Date();
    await prisma.user.createMany({
      data: accounts.map((account) => ({
        ...account,
        passwordHash,
        locale: "it",
        timezone: "Europe/Rome",
        emailVerifiedAt: new Date(),
        termsAcceptedAt,
        termsVersion: CURRENT_TERMS_VERSION,
        accountStatus: "active",
      })),
    });

    // A successful login must land on /today, not /setup. The application
    // treats a missing AccountConfiguration as an incomplete onboarding flow.
    const users = await prisma.user.findMany({
      where: { email: { in: accounts.map((account) => account.email) } },
      select: { id: true },
    });
    // E2E identities represent already-onboarded users. Seed both the current
    // account snapshot and its durable acceptance evidence so the application Terms
    // re-acceptance gate remains enabled during browser tests.
    await prisma.termsAcceptance.createMany({
      data: users.map((user) => ({
        userId: user.id,
        termsVersion: CURRENT_TERMS_VERSION,
        source: "registration",
        acceptedAt: termsAcceptedAt,
      })),
    });
    await prisma.accountConfiguration.createMany({
      data: users.map((user) => ({
        userId: user.id,
        animalCategories: ["reptiles"],
      })),
    });

    process.stdout.write("Two isolated E2E accounts seeded.\\n");
  }
} finally {
  await prisma.$disconnect();
}
