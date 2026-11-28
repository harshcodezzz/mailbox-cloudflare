import type { Prisma } from "../../generated/prisma/client";
import type { DbClient, PaginationOptions } from "./types";

export function createUserRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.user.findUnique({ where: { id } });
    },

    findByExternalId(externalId: string) {
      return db.user.findUnique({ where: { externalId } });
    },

    findAuthStateById(id: string) {
      return db.user.findUnique({
        where: { id },
        select: {
          id: true,
          externalId: true,
          isActive: true,
          role: true,
          sessionVersion: true,
        },
      });
    },

    incrementSessionVersion(id: string) {
      return db.user.update({
        where: { id },
        data: { sessionVersion: { increment: 1 } },
        select: { id: true, sessionVersion: true },
      });
    },

    updatePasswordAndBumpSessionVersion(id: string, passwordHash: string) {
      return db.user.update({
        where: { id },
        data: {
          passwordHash,
          sessionVersion: { increment: 1 },
        },
        select: { id: true, sessionVersion: true },
      });
    },

    deactivateAndBumpSessionVersion(id: string) {
      return db.user.update({
        where: { id },
        data: {
          isActive: false,
          sessionVersion: { increment: 1 },
        },
        select: { id: true, isActive: true, sessionVersion: true },
      });
    },

    findMany(
      where?: Prisma.UserWhereInput,
      options?: PaginationOptions & {
        orderBy?: Prisma.UserOrderByWithRelationInput;
      },
    ) {
      return db.user.findMany({
        where,
        skip: options?.skip,
        take: options?.take,
        orderBy: options?.orderBy ?? { createdAt: "desc" },
      });
    },

    create(data: Prisma.UserCreateInput) {
      return db.user.create({ data });
    },

    update(id: string, data: Prisma.UserUpdateInput) {
      return db.user.update({ where: { id }, data });
    },

    async upsertByExternalId(
      externalId: string,
      create: Prisma.XOR<
        Prisma.UserCreateInput,
        Prisma.UserUncheckedCreateInput
      >,
      update: Prisma.XOR<
        Prisma.UserUpdateInput,
        Prisma.UserUncheckedUpdateInput
      >,
    ) {
      const existing = await db.user.findUnique({
        where: { externalId },
      });
      if (existing) {
        return db.user.update({
          where: { externalId },
          data: update,
        });
      }
      return db.user.create({ data: create });
    },

    delete(id: string) {
      return db.user.delete({ where: { id } });
    },
  };
}

export type UserRepo = ReturnType<typeof createUserRepo>;
