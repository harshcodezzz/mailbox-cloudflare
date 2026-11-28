import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createEmailLabelRepo(db: DbClient) {
  return {
    findById(emailId: string, labelId: string) {
      return db.emailLabel.findUnique({
        where: { emailId_labelId: { emailId, labelId } },
      });
    },

    findByEmailId(emailId: string) {
      return db.emailLabel.findMany({
        where: { emailId },
        include: { label: true },
      });
    },

    findByLabelId(labelId: string, mailboxId: string) {
      return db.emailLabel.findMany({
        where: { labelId, mailboxId },
      });
    },

    create(data: Prisma.EmailLabelCreateInput) {
      return db.emailLabel.create({ data });
    },

    delete(emailId: string, labelId: string) {
      return db.emailLabel.delete({
        where: { emailId_labelId: { emailId, labelId } },
      });
    },

    deleteByEmailId(emailId: string) {
      return db.emailLabel.deleteMany({ where: { emailId } });
    },
  };
}

export type EmailLabelRepo = ReturnType<typeof createEmailLabelRepo>;
