import { WORKER_CONFIG } from "../../config";
import type { DbClient } from "../../repo";

const { defaultLimit: DEFAULT_LIMIT, maxLimit: MAX_LIMIT } =
  WORKER_CONFIG.pagination;

export function parsePagination(
  skipParam: string | undefined,
  takeParam: string | undefined,
) {
  const skip = Math.max(0, Number.parseInt(skipParam ?? "0", 10) || 0);
  const rawTake = Number.parseInt(takeParam ?? String(DEFAULT_LIMIT), 10);
  const take = Math.min(
    MAX_LIMIT,
    Math.max(1, Number.isFinite(rawTake) ? rawTake : DEFAULT_LIMIT),
  );
  return { skip, take };
}

export async function assertMailboxAccess(
  db: DbClient,
  mailboxId: string,
  userId: string,
) {
  if (!mailboxId || !userId) {
    return null;
  }

  return db.mailbox.findFirst({
    where: {
      id: mailboxId,
      userId,
      isActive: true,
    },
    select: {
      id: true,
      userId: true,
      displayName: true,
      signature: true,
      storageUsed: true,
      storageLimit: true,
    },
  });
}
