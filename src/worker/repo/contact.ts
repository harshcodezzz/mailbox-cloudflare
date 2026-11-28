import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createContactRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.contact.findUnique({ where: { id } });
    },

    findByUserAndAddress(userId: string, address: string) {
      return db.contact.findUnique({
        where: { userId_address: { userId, address } },
      });
    },

    findByUserId(
      userId: string,
      options?: PaginationOptions & { favoritesOnly?: boolean },
    ) {
      return db.contact.findMany({
        where: {
          userId,
          ...(options?.favoritesOnly ? { isFavorite: true } : {}),
        },
        skip: options?.skip,
        take: options?.take,
        orderBy: [{ isFavorite: "desc" }, { name: "asc" }],
      });
    },

    create(
      data: Prisma.XOR<
        Prisma.ContactCreateInput,
        Prisma.ContactUncheckedCreateInput
      >,
    ) {
      return db.contact.create({ data });
    },

    update(id: string, data: Prisma.ContactUpdateInput) {
      return db.contact.update({ where: { id }, data });
    },

    async upsertByUserAndAddress(
      userId: string,
      address: string,
      create: Prisma.XOR<
        Prisma.ContactCreateInput,
        Prisma.ContactUncheckedCreateInput
      >,
      update: Prisma.XOR<
        Prisma.ContactUpdateInput,
        Prisma.ContactUncheckedUpdateInput
      >,
    ) {
      const existing = await db.contact.findUnique({
        where: { userId_address: { userId, address } },
      });
      if (existing) {
        return db.contact.update({
          where: { userId_address: { userId, address } },
          data: update,
        });
      }
      return db.contact.create({ data: create });
    },

    delete(id: string) {
      return db.contact.delete({ where: { id } });
    },
  };
}

export type ContactRepo = ReturnType<typeof createContactRepo>;
