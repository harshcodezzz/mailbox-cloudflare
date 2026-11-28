import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createMailboxRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.mailbox.findUnique({ where: { id } });
    },

    findByIdWithRelations(id: string) {
      return db.mailbox.findUnique({
        where: { id },
        include: {
          addresses: true,
          settings: true,
        },
      });
    },

    findByUserId(userId: string, options?: PaginationOptions) {
      return db.mailbox.findMany({
        where: { userId },
        skip: options?.skip,
        take: options?.take,
        orderBy: { createdAt: "asc" },
      });
    },

    create(data: Prisma.MailboxCreateInput) {
      return db.mailbox.create({ data });
    },

    update(id: string, data: Prisma.MailboxUpdateInput) {
      return db.mailbox.update({ where: { id }, data });
    },

    incrementStorageUsed(id: string, bytes: bigint | number) {
      return db.mailbox.update({
        where: { id },
        data: { storageUsed: { increment: bytes } },
      });
    },

    decrementStorageUsed(id: string, bytes: bigint | number) {
      return db.mailbox.update({
        where: { id },
        data: { storageUsed: { decrement: bytes } },
      });
    },

    delete(id: string) {
      return db.mailbox.delete({ where: { id } });
    },
  };
}

export type MailboxRepo = ReturnType<typeof createMailboxRepo>;
