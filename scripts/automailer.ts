import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { WORKER_CONFIG } from "../src/worker/config.ts";

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function resolveConfigPath(expr: string): string | null {
  const match = expr.trim().match(/^WORKER_CONFIG\.([a-zA-Z0-9_.]+)$/);
  if (!match) return null;

  let current: unknown = WORKER_CONFIG;
  for (const key of match[1].split(".")) {
    if (current && typeof current === "object" && key in current) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return null;
    }
  }
  return typeof current === "string" ? current : null;
}

function extractAutoLocalParts(autoDir: string): string[] {
  const files = readdirSync(autoDir).filter(
    (f) => f.endsWith(".ts") && f !== "index.ts" && f !== "types.ts",
  );

  const localParts = new Set<string>();
  const callPattern = /defineAutoHandler\s*\(\s*([^,]+?)\s*,/g;

  for (const file of files) {
    const content = readFileSync(join(autoDir, file), "utf8");
    for (const match of content.matchAll(callPattern)) {
      const arg = match[1].trim();
      let rawEmail: string | null = null;

      if (
        (arg.startsWith('"') && arg.endsWith('"')) ||
        (arg.startsWith("'") && arg.endsWith("'"))
      ) {
        rawEmail = arg.slice(1, -1);
      } else if (arg.startsWith("`") && arg.endsWith("`")) {
        rawEmail = arg.slice(1, -1).replace(/\$\{([^}]+)\}/g, (_, expr) => {
          return resolveConfigPath(expr) ?? "";
        });
      } else {
        rawEmail = resolveConfigPath(arg);
      }

      if (!rawEmail) continue;
      const localPart = rawEmail.split("@")[0].trim().toLowerCase();
      if (localPart) {
        localParts.add(localPart);
      }
    }
  }

  return Array.from(localParts).sort();
}

const { values } = parseArgs({
  options: {
    remote: { type: "boolean", default: false },
    "external-id": { type: "string" },
    "dry-run": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
  strict: true,
});

if (values.help) {
  console.log(
    [
      "Usage: node scripts/automailer.ts [options]",
      "",
      "Reads all auto handlers in src/worker/auto/ and adds their aliases",
      "to the superadmin mailbox.",
      "",
      "Options:",
      "  --remote               Execute against remote production D1 (default: local)",
      "  --external-id <id>     Target a specific user externalId (default: first SUPER_ADMIN)",
      "  --dry-run              Print discovered aliases and SQL without executing",
      "  -h, --help             Show this help message",
    ].join("\n"),
  );
  process.exit(0);
}

const autoDir = resolve(process.cwd(), "src/worker/auto");
const localParts = extractAutoLocalParts(autoDir);

if (localParts.length === 0) {
  console.log("No auto handlers found in src/worker/auto.");
  process.exit(0);
}

const userFilter = values["external-id"]?.trim()
  ? `u."externalId" = ${sqlLiteral(values["external-id"].trim())}`
  : `u."role" = 'SUPER_ADMIN'`;

const statements = localParts.map((localPart) => {
  const addressId = randomUUID();
  return [
    `INSERT INTO "MailAddress" ("id", "mailboxId", "localPart", "isPrimary", "isActive", "canSend", "createdAt", "updatedAt")`,
    `SELECT ${sqlLiteral(addressId)}, m."id", ${sqlLiteral(localPart)}, 0, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP`,
    `FROM "Mailbox" m`,
    `JOIN "User" u ON u."id" = m."userId"`,
    `WHERE ${userFilter}`,
    `ORDER BY m."createdAt" ASC`,
    `LIMIT 1`,
    `ON CONFLICT("localPart") DO NOTHING;`,
  ].join(" ");
});

const sql = statements.join(" ");

console.log(`Discovered auto aliases: ${localParts.join(", ")}`);

if (values["dry-run"]) {
  console.log("");
  console.log("Dry run SQL:");
  console.log(sql);
  process.exit(0);
}

const targetFlag = values.remote ? "--remote" : "--local";

execFileSync(
  "npx",
  ["wrangler", "d1", "execute", "DB", targetFlag, "--command", sql],
  { stdio: "inherit" },
);

console.log(
  `Synced ${localParts.length} auto alias(es) to ${values.remote ? "remote" : "local"} D1.`,
);
