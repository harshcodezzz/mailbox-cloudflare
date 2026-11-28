import { PrismaD1 } from "@prisma/adapter-d1";
import { PrismaClient } from "../../generated/prisma/client";

export function createPrismaClient(db: D1Database) {
  const adapter = new PrismaD1(db);
  (adapter as unknown as { alreadyWarned?: Set<string> }).alreadyWarned?.add(
    "D1 Transaction",
  );
  return new PrismaClient({ adapter });
}
