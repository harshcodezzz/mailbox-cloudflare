import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createAttachmentRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.attachment.findUnique({ where: { id } });
    },

    findByStorageKey(storageKey: string) {
      return db.attachment.findUnique({ where: { storageKey } });
    },

    findByEmailId(emailId: string) {
      return db.attachment.findMany({
        where: { emailId },
        orderBy: { createdAt: "asc" },
      });
    },

    findInlineByContentId(emailId: string, contentId: string) {
      return db.attachment.findFirst({
        where: { emailId, contentId },
      });
    },

    create(data: Prisma.AttachmentCreateInput) {
      return db.attachment.create({ data });
    },

    createMany(data: Prisma.AttachmentCreateManyInput[]) {
      return db.attachment.createMany({ data });
    },

    delete(id: string) {
      return db.attachment.delete({ where: { id } });
    },
  };
}

export type AttachmentRepo = ReturnType<typeof createAttachmentRepo>;
