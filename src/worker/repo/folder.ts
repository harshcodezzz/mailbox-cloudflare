import type { FolderType, Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createFolderRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.folder.findUnique({ where: { id } });
    },

    findByIdAndMailbox(id: string, mailboxId: string) {
      return db.folder.findUnique({
        where: { id_mailboxId: { id, mailboxId } },
      });
    },

    findByMailboxId(mailboxId: string) {
      return db.folder.findMany({
        where: { mailboxId },
        orderBy: [{ type: "asc" }, { name: "asc" }],
      });
    },

    findByType(mailboxId: string, type: FolderType) {
      return db.folder.findFirst({
        where: { mailboxId, type },
      });
    },

    create(data: Prisma.FolderCreateInput) {
      return db.folder.create({ data });
    },

    update(id: string, data: Prisma.FolderUpdateInput) {
      return db.folder.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.folder.delete({ where: { id } });
    },
  };
}

export type FolderRepo = ReturnType<typeof createFolderRepo>;
