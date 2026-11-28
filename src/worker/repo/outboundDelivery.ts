import type { DeliveryStatus, Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createOutboundDeliveryRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.outboundDelivery.findUnique({ where: { id } });
    },

    findByOutboundAndRecipient(outboundId: string, recipient: string) {
      return db.outboundDelivery.findUnique({
        where: { outboundId_recipient: { outboundId, recipient } },
      });
    },

    findByOutboundId(outboundId: string, status?: DeliveryStatus) {
      return db.outboundDelivery.findMany({
        where: { outboundId, ...(status ? { status } : {}) },
        orderBy: { createdAt: "asc" },
      });
    },

    create(data: Prisma.OutboundDeliveryCreateInput) {
      return db.outboundDelivery.create({ data });
    },

    createMany(data: Prisma.OutboundDeliveryCreateManyInput[]) {
      return db.outboundDelivery.createMany({ data });
    },

    update(id: string, data: Prisma.OutboundDeliveryUpdateInput) {
      return db.outboundDelivery.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.outboundDelivery.delete({ where: { id } });
    },
  };
}

export type OutboundDeliveryRepo = ReturnType<typeof createOutboundDeliveryRepo>;
