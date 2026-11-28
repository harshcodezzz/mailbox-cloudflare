import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createAuditLogRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.auditLog.findUnique({ where: { id } });
    },

    findByUserId(userId: string, options?: PaginationOptions) {
      return db.auditLog.findMany({
        where: { userId },
        skip: options?.skip,
        take: options?.take,
        orderBy: { createdAt: "desc" },
      });
    },

    findByMailboxId(mailboxId: string, options?: PaginationOptions) {
      return db.auditLog.findMany({
        where: { mailboxId },
        skip: options?.skip,
        take: options?.take,
        orderBy: { createdAt: "desc" },
      });
    },

    create(data: Prisma.AuditLogCreateInput) {
      return db.auditLog.create({ data });
    },

    deleteOlderThan(cutoff: Date) {
      return db.auditLog.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
    },
  };
}

export type AuditLogRepo = ReturnType<typeof createAuditLogRepo>;
