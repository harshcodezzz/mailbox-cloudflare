import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createDeliveryEventRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.deliveryEvent.findUnique({ where: { id } });
    },

    findByEventKey(eventKey: string) {
      return db.deliveryEvent.findUnique({ where: { eventKey } });
    },

    findByOutboundId(outboundId: string, options?: PaginationOptions) {
      return db.deliveryEvent.findMany({
        where: { outboundId },
        skip: options?.skip,
        take: options?.take,
        orderBy: { occurredAt: "desc" },
      });
    },

    create(data: Prisma.DeliveryEventCreateInput) {
      return db.deliveryEvent.create({ data });
    },

    async upsertByEventKey(
      eventKey: string,
      create: Prisma.XOR<
        Prisma.DeliveryEventCreateInput,
        Prisma.DeliveryEventUncheckedCreateInput
      >,
      update: Prisma.XOR<
        Prisma.DeliveryEventUpdateInput,
        Prisma.DeliveryEventUncheckedUpdateInput
      > = {},
    ) {
      const existing = await db.deliveryEvent.findUnique({
        where: { eventKey },
      });
      if (existing) {
        return db.deliveryEvent.update({
          where: { eventKey },
          data: update,
        });
      }
      return db.deliveryEvent.create({ data: create });
    },
  };
}

export type DeliveryEventRepo = ReturnType<typeof createDeliveryEventRepo>;
