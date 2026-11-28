import type { DeliveryStatus, Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createOutboundRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.outbound.findUnique({ where: { id } });
    },

    findByEmailId(emailId: string) {
      return db.outbound.findUnique({ where: { emailId } });
    },

    findByIdempotencyKey(idempotencyKey: string) {
      return db.outbound.findUnique({ where: { idempotencyKey } });
    },

    findByProviderMessageId(provider: string, providerMessageId: string) {
      return db.outbound.findFirst({
        where: { provider, providerMessageId },
      });
    },

    findDueForDelivery(
      status: DeliveryStatus = "QUEUED",
      now = new Date(),
      limit = 50,
    ) {
      return db.outbound.findMany({
        where: {
          status,
          AND: [
            { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
            { OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] },
          ],
        },
        take: limit,
        orderBy: { nextAttemptAt: "asc" },
      });
    },

    create(data: Prisma.OutboundCreateInput) {
      return db.outbound.create({ data });
    },

    update(id: string, data: Prisma.OutboundUpdateInput) {
      return db.outbound.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.outbound.delete({ where: { id } });
    },
  };
}

export type OutboundRepo = ReturnType<typeof createOutboundRepo>;
