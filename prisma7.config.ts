import { defineConfig } from "prisma/config";
import { listLocalDatabases } from "@prisma/adapter-d1";

const localDb = listLocalDatabases()
  .filter((dbPath) => !dbPath.endsWith("metadata.sqlite"))
  .pop();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"] ?? (localDb ? `file:${localDb}` : "file:./dev.db"),
  },
});
