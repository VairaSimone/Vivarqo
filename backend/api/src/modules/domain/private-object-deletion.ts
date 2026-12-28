import type { Prisma } from "../../generated/prisma/client.js";

type PrivateObjectDeletionClient = Pick<Prisma.TransactionClient, "privateObjectDeletionJob">;

/**
 * Adds object keys to the transactional outbox. Call this inside the same
 * database transaction that removes or replaces the row referencing the key.
 * Deletion itself is performed by a worker only after the transaction commits.
 */
export async function enqueuePrivateObjectDeletions(
  client: PrivateObjectDeletionClient,
  storageKeys: readonly (string | null | undefined)[],
): Promise<number> {
  const uniqueKeys = [...new Set(storageKeys.filter((key): key is string => Boolean(key)))];
  if (uniqueKeys.length === 0) return 0;

  const result = await client.privateObjectDeletionJob.createMany({
    data: uniqueKeys.map((storageKey) => ({ storageKey })),
    skipDuplicates: true,
  });
  return result.count;
}
