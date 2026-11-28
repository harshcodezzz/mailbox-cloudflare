import type { Prisma } from "../../generated/prisma/client";
import type { DbClient } from "./types";

export interface PublicSession {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export function createSessionRepo(db: DbClient) {
  return {
    findByIdAndUserId(id: string, userId: string) {
      return db.session.findFirst({
        where: { id, userId },
        select: {
          id: true,
          userId: true,
          tokenHash: true,
          expiresAt: true,
        },
      });
    },

    findActiveByTokenHash(tokenHash: string, now = new Date()) {
      return db.session.findFirst({
        where: {
          tokenHash,
          expiresAt: { gt: now },
        },
        select: {
          id: true,
          userId: true,
          sessionVersion: true,
          expiresAt: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              externalId: true,
              isActive: true,
              role: true,
              sessionVersion: true,
            },
          },
        },
      });
    },

    findActiveByUserIdInternal(userId: string, now = new Date()) {
      return db.session.findMany({
        where: {
          userId,
          expiresAt: { gt: now },
        },
        select: {
          id: true,
          tokenHash: true,
          expiresAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
    },

    listPublicByUserId(userId: string, now = new Date()): Promise<PublicSession[]> {
      return db.session.findMany({
        where: {
          userId,
          expiresAt: { gt: now },
        },
        select: {
          id: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          expiresAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
    },

    create(
      data: Prisma.XOR<
        Prisma.SessionCreateInput,
        Prisma.SessionUncheckedCreateInput
      >,
    ) {
      return db.session.create({
        data,
        select: {
          id: true,
          userId: true,
          sessionVersion: true,
          expiresAt: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
        },
      });
    },

    deleteById(id: string) {
      return db.session.deleteMany({ where: { id } });
    },

    deleteByTokenHash(tokenHash: string) {
      return db.session.deleteMany({ where: { tokenHash } });
    },

    deleteByIds(ids: string[]) {
      if (ids.length === 0) {
        return Promise.resolve({ count: 0 });
      }
      return db.session.deleteMany({
        where: { id: { in: ids } },
      });
    },

    deleteExpired(now = new Date()) {
      return db.session.deleteMany({
        where: { expiresAt: { lte: now } },
      });
    },
  };
}

export type SessionRepo = ReturnType<typeof createSessionRepo>;
