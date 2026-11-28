import { defineConfig } from "prisma/config";
import { listLocalDatabases } from "@prisma/adapter-d1";

function resolveDatabaseUrl(): string {
  const configuredUrl = process.env["DATABASE_URL"];
  if (configuredUrl !== undefined) return configuredUrl;

  try {
    const localDb = listLocalDatabases()
      .filter((dbPath) => !dbPath.endsWith("metadata.sqlite"))
      .pop();
    if (localDb) return `file:${localDb}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  return "file:./dev.db";
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: resolveDatabaseUrl(),
  },
});
