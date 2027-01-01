import { prisma } from "../src/db/prisma.js";

function usage(): never {
  process.stderr.write(
    "Usage: pnpm --filter @vivarqo/api admin:set -- <email> <admin|user>\n" +
    "The account must already exist, be active and have a verified email.\n",
  );
  process.exit(2);
}

async function main(): Promise<void> {
  const [rawEmail, requestedRole, ...extra] = process.argv.slice(2);
  if (!rawEmail || !requestedRole || extra.length > 0) usage();

  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) usage();
  if (requestedRole !== "admin" && requestedRole !== "user") usage();

  const isPlatformAdmin = requestedRole === "admin";
  const updated = await prisma.$transaction(async (tx) => {
    // Serialize bootstrap and demotion so concurrent commands cannot remove
    // the final active platform administrator.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(18362712, 1)`;

    const account = await tx.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        displayName: true,
        accountStatus: true,
        emailVerifiedAt: true,
        deletedAt: true,
        isPlatformAdmin: true,
      },
    });
    if (!account || account.deletedAt !== null) {
      throw new Error("USER_NOT_FOUND: no active account matches that email");
    }
    if (account.accountStatus !== "active") {
      throw new Error("USER_NOT_ACTIVE: unblock the account before changing its platform role");
    }
    if (isPlatformAdmin && account.emailVerifiedAt === null) {
      throw new Error("EMAIL_NOT_VERIFIED: verify the account email before granting admin access");
    }

    if (!isPlatformAdmin && account.isPlatformAdmin) {
      const activeAdmins = await tx.user.count({
        where: { isPlatformAdmin: true, accountStatus: "active", deletedAt: null },
      });
      if (activeAdmins <= 1) {
        throw new Error("LAST_PLATFORM_ADMIN: promote another verified account before removing this role");
      }
    }

    const result = await tx.user.update({
      where: { id: account.id },
      data: { isPlatformAdmin },
      select: { id: true, email: true, displayName: true, isPlatformAdmin: true },
    });
    if (account.isPlatformAdmin !== isPlatformAdmin) {
      await tx.auditEvent.create({
        data: {
          action: isPlatformAdmin ? "platform_admin.role_granted" : "platform_admin.role_revoked",
          entityType: "user",
          entityId: account.id,
          metadata: { source: "operator_cli", isPlatformAdmin },
        },
      });
    }
    return result;
  });

  process.stdout.write(
    `Updated ${updated.email}: platform admin = ${updated.isPlatformAdmin ? "yes" : "no"}\n`,
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write((error instanceof Error ? error.message : "Admin role update failed") + "\n");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
