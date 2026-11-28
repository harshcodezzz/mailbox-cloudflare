import type { Context } from "hono";
import { WORKER_CONFIG } from "../../config";
import type { DbClient } from "../../repo";
import { createAuditLogRepo } from "../../repo";
import { getClientIp, type AuthVariables } from "../../utils/auth";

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

export function serializeMailbox<
  T extends { storageUsed: bigint; storageLimit: bigint },
>(mailbox: T) {
  return {
    ...mailbox,
    storageUsed: mailbox.storageUsed.toString(),
    storageLimit: mailbox.storageLimit.toString(),
  };
}

export function logAdminAction(
  db: DbClient,
  c: Context<{ Bindings: Env; Variables: AuthVariables }>,
  action: string,
  resourceType: string,
  resourceId?: string,
  mailboxId?: string,
) {
  const auth = c.get("auth");
  return createAuditLogRepo(db).create({
    userId: auth.userId,
    mailboxId,
    action,
    resourceType,
    resourceId,
    ipAddress: getClientIp(c),
    userAgent: c.req.header("User-Agent"),
  });
}
