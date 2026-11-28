import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const DATABASE_BINDING = "DB";

const { values } = parseArgs({
  options: {
    remote: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
  strict: true,
});

if (values.help) {
  console.log("Usage: node scripts/bootstrapD1.ts [--remote]");
  process.exit(0);
}

const targetFlag = values.remote ? "--remote" : "--local";

function runWrangler(args: string[]) {
  execFileSync("npx", ["wrangler", "d1", "execute", DATABASE_BINDING, targetFlag, ...args], {
    stdio: "inherit",
  });
}

try {
  runWrangler(["--command", 'SELECT 1 FROM "User" LIMIT 1;']);
  console.log(`D1 schema already exists (${values.remote ? "remote" : "local"}).`);
} catch {
  console.log("Bootstrapping the D1 schema from prisma/schema.prisma...");
  const schemaSql = execFileSync(
    "npx",
    [
      "prisma",
      "migrate",
      "diff",
      "--from-empty",
      "--to-schema",
      "prisma/schema.prisma",
      "--script",
    ],
    { encoding: "utf8" },
  );

  const tempDir = mkdtempSync(join(tmpdir(), "bootstrap-d1-"));
  const sqlFile = join(tempDir, "schema.sql");
  try {
    writeFileSync(sqlFile, schemaSql, "utf8");
    runWrangler(["--yes", "--file", sqlFile]);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  console.log(`D1 schema bootstrapped (${values.remote ? "remote" : "local"}).`);
}
