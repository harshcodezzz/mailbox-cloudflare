import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createLabelRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.label.findUnique({ where: { id } });
    },

    findByIdAndMailbox(id: string, mailboxId: string) {
      return db.label.findUnique({
        where: { id_mailboxId: { id, mailboxId } },
      });
    },

    findByMailboxAndName(mailboxId: string, name: string) {
      return db.label.findUnique({
        where: { mailboxId_name: { mailboxId, name } },
      });
    },

    findByMailboxId(mailboxId: string) {
      return db.label.findMany({
        where: { mailboxId },
        orderBy: { name: "asc" },
      });
    },

    create(data: Prisma.LabelCreateInput) {
      return db.label.create({ data });
    },

    update(id: string, data: Prisma.LabelUpdateInput) {
      return db.label.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.label.delete({ where: { id } });
    },
  };
}

export type LabelRepo = ReturnType<typeof createLabelRepo>;
