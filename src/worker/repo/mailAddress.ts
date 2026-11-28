import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createMailAddressRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.mailAddress.findUnique({ where: { id } });
    },

    findByLocalPart(localPart: string) {
      return db.mailAddress.findUnique({ where: { localPart } });
    },

    findByMailboxId(mailboxId: string) {
      return db.mailAddress.findMany({
        where: { mailboxId },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });
    },

    findPrimaryByMailboxId(mailboxId: string) {
      return db.mailAddress.findFirst({
        where: { mailboxId, isPrimary: true, isActive: true },
      });
    },

    create(data: Prisma.MailAddressCreateInput) {
      return db.mailAddress.create({ data });
    },

    update(id: string, data: Prisma.MailAddressUpdateInput) {
      return db.mailAddress.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.mailAddress.delete({ where: { id } });
    },
  };
}

export type MailAddressRepo = ReturnType<typeof createMailAddressRepo>;
