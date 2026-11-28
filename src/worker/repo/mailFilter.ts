import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createMailFilterRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.mailFilter.findUnique({ where: { id } });
    },

    findByMailboxId(mailboxId: string, activeOnly = false) {
      return db.mailFilter.findMany({
        where: {
          mailboxId,
          ...(activeOnly ? { isActive: true } : {}),
        },
        orderBy: { priority: "asc" },
      });
    },

    create(data: Prisma.MailFilterCreateInput) {
      return db.mailFilter.create({ data });
    },

    update(id: string, data: Prisma.MailFilterUpdateInput) {
      return db.mailFilter.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.mailFilter.delete({ where: { id } });
    },
  };
}

export type MailFilterRepo = ReturnType<typeof createMailFilterRepo>;
