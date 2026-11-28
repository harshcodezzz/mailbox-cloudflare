import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createThreadRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.thread.findUnique({ where: { id } });
    },

    findByIdAndMailbox(id: string, mailboxId: string) {
      return db.thread.findUnique({
        where: { id_mailboxId: { id, mailboxId } },
      });
    },

    findByMailboxId(mailboxId: string, options?: PaginationOptions) {
      return db.thread.findMany({
        where: { mailboxId },
        skip: options?.skip,
        take: options?.take,
        orderBy: { lastMessageAt: "desc" },
      });
    },

    create(data: Prisma.ThreadCreateInput) {
      return db.thread.create({ data });
    },

    update(id: string, data: Prisma.ThreadUpdateInput) {
      return db.thread.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.thread.delete({ where: { id } });
    },
  };
}

export type ThreadRepo = ReturnType<typeof createThreadRepo>;
