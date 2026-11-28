import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createEmailRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.email.findUnique({ where: { id } });
    },

    findByIdAndMailbox(id: string, mailboxId: string) {
      return db.email.findUnique({
        where: { id_mailboxId: { id, mailboxId } },
      });
    },

    findByIdWithDetails(id: string, mailboxId: string) {
      return db.email.findUnique({
        where: { id_mailboxId: { id, mailboxId } },
        include: {
          recipients: true,
          attachments: true,
          labels: { include: { label: true } },
        },
      });
    },

    findByFolder(
      mailboxId: string,
      folderId: string,
      options?: PaginationOptions & { unreadOnly?: boolean },
    ) {
      return db.email.findMany({
        where: {
          mailboxId,
          folderId,
          deletedAt: null,
          ...(options?.unreadOnly ? { isRead: false } : {}),
        },
        skip: options?.skip,
        take: options?.take,
        orderBy: { sortAt: "desc" },
      });
    },

    findByThread(mailboxId: string, threadId: string) {
      return db.email.findMany({
        where: { mailboxId, threadId, deletedAt: null },
        orderBy: { sortAt: "asc" },
      });
    },

    findByMessageId(mailboxId: string, messageId: string) {
      return db.email.findFirst({
        where: { mailboxId, messageId },
      });
    },

    create(data: Prisma.EmailCreateInput) {
      return db.email.create({ data });
    },

    update(id: string, data: Prisma.EmailUpdateInput) {
      return db.email.update({ where: { id }, data });
    },

    softDelete(id: string) {
      return db.email.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
    },

    delete(id: string) {
      return db.email.delete({ where: { id } });
    },
  };
}

export type EmailRepo = ReturnType<typeof createEmailRepo>;
