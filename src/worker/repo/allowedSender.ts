import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createAllowedSenderRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.allowedSender.findUnique({ where: { id } });
    },

    findByMailboxAndPattern(mailboxId: string, pattern: string) {
      return db.allowedSender.findUnique({
        where: { mailboxId_pattern: { mailboxId, pattern } },
      });
    },

    findByMailboxId(mailboxId: string) {
      return db.allowedSender.findMany({
        where: { mailboxId },
        orderBy: { createdAt: "desc" },
      });
    },

    create(data: Prisma.AllowedSenderCreateInput) {
      return db.allowedSender.create({ data });
    },

    delete(id: string) {
      return db.allowedSender.delete({ where: { id } });
    },
  };
}

export type AllowedSenderRepo = ReturnType<typeof createAllowedSenderRepo>;
