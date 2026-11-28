import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createBlockedSenderRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.blockedSender.findUnique({ where: { id } });
    },

    findByMailboxAndPattern(mailboxId: string, pattern: string) {
      return db.blockedSender.findUnique({
        where: { mailboxId_pattern: { mailboxId, pattern } },
      });
    },

    findByMailboxId(mailboxId: string) {
      return db.blockedSender.findMany({
        where: { mailboxId },
        orderBy: { createdAt: "desc" },
      });
    },

    create(data: Prisma.BlockedSenderCreateInput) {
      return db.blockedSender.create({ data });
    },

    delete(id: string) {
      return db.blockedSender.delete({ where: { id } });
    },
  };
}

export type BlockedSenderRepo = ReturnType<typeof createBlockedSenderRepo>;
