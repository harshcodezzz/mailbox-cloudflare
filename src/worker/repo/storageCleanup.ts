import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export function createStorageCleanupRepo(db: DbClient) {
  return {
    findById(id: string) {
      return db.storageCleanup.findUnique({ where: { id } });
    },

    findByStorageKey(storageKey: string) {
      return db.storageCleanup.findUnique({ where: { storageKey } });
    },

    findDue(now = new Date(), limit = 50) {
      return db.storageCleanup.findMany({
        where: { nextAttemptAt: { lte: now } },
        take: limit,
        orderBy: { nextAttemptAt: "asc" },
      });
    },

    create(data: Prisma.StorageCleanupCreateInput) {
      return db.storageCleanup.create({ data });
    },

    update(id: string, data: Prisma.StorageCleanupUpdateInput) {
      return db.storageCleanup.update({ where: { id }, data });
    },

    delete(id: string) {
      return db.storageCleanup.delete({ where: { id } });
    },
  };
}

export type StorageCleanupRepo = ReturnType<typeof createStorageCleanupRepo>;
