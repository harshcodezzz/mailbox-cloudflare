import type { Prisma, RecipientType } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createRecipientRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.recipient.findUnique({ where: { id } });
    },

    findByEmailId(emailId: string, type?: RecipientType) {
      return db.recipient.findMany({
        where: { emailId, ...(type ? { type } : {}) },
        orderBy: { createdAt: "asc" },
      });
    },

    create(data: Prisma.RecipientCreateInput) {
      return db.recipient.create({ data });
    },

    createMany(data: Prisma.RecipientCreateManyInput[]) {
      return db.recipient.createMany({ data });
    },

    deleteByEmailId(emailId: string) {
      return db.recipient.deleteMany({ where: { emailId } });
    },
  };
}

export type RecipientRepo = ReturnType<typeof createRecipientRepo>;
