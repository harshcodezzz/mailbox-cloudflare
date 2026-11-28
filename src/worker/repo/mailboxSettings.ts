import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createMailboxSettingsRepo(db: DbClient) {
  return {
    findByMailboxId(mailboxId: string) {
      return db.mailboxSettings.findUnique({ where: { mailboxId } });
    },

    create(data: Prisma.MailboxSettingsCreateInput) {
      return db.mailboxSettings.create({ data });
    },

    update(mailboxId: string, data: Prisma.MailboxSettingsUpdateInput) {
      return db.mailboxSettings.update({ where: { mailboxId }, data });
    },

    upsert(
      mailboxId: string,
      create: Prisma.MailboxSettingsCreateInput,
      update: Prisma.MailboxSettingsUpdateInput,
    ) {
      return db.mailboxSettings.upsert({
        where: { mailboxId },
        create,
        update,
      });
    },

    delete(mailboxId: string) {
      return db.mailboxSettings.delete({ where: { mailboxId } });
    },
  };
}

export type MailboxSettingsRepo = ReturnType<typeof createMailboxSettingsRepo>;
