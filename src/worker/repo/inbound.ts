import type { InboundStatus, Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createInboundRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.inbound.findUnique({ where: { id } });
    },

    findByIdempotencyKey(idempotencyKey: string) {
      return db.inbound.findUnique({ where: { idempotencyKey } });
    },

    findByRawKey(rawKey: string) {
      return db.inbound.findUnique({ where: { rawKey } });
    },

    findByMailboxId(mailboxId: string, options?: PaginationOptions) {
      return db.inbound.findMany({
        where: { mailboxId },
        skip: options?.skip,
        take: options?.take,
        orderBy: { createdAt: "desc" },
      });
    },

    findDueForProcessing(
      status: InboundStatus = "PENDING",
      now = new Date(),
      limit = 50,
    ) {
      return db.inbound.findMany({
        where: {
          status,
          OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
        },
        take: limit,
        orderBy: { nextAttemptAt: "asc" },
      });
    },

    create(data: Prisma.InboundCreateInput) {
      return db.inbound.create({ data });
    },

    update(id: string, data: Prisma.InboundUpdateInput) {
      return db.inbound.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.inbound.delete({ where: { id } });
    },
  };
}

export type InboundRepo = ReturnType<typeof createInboundRepo>;
