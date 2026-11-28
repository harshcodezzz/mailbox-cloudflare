import { execFileSync } from "node:child_process";
import { pbkdf2Sync, randomBytes, randomInt, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const PASSWORD_LENGTH = 20;
const DATABASE_BINDING = "DB";
const PASSWORD_CHARSET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";

function generatePassword(length = PASSWORD_LENGTH): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    result += PASSWORD_CHARSET[randomInt(PASSWORD_CHARSET.length)];
  }
  return result;
}

function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const derived = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_BYTES, "sha256");
  return `pbkdf2:${PBKDF2_ITERATIONS}:${salt.toString("hex")}:${derived.toString("hex")}`;
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const { values } = parseArgs({
  options: {
    remote: { type: "boolean", default: false },
    "external-id": { type: "string", default: "superadmin" },
    role: { type: "string", default: "SUPER_ADMIN" },
    help: { type: "boolean", short: "h", default: false },
  },
  strict: true,
});

if (values.help) {
  console.log(
    [
      "Usage: node scripts/createAdmin.ts [options]",
      "",
      "Options:",
      "  --remote               Execute against remote production D1 (default: local)",
      "  --external-id <id>     External ID for the user (default: superadmin)",
      "  --role <role>          SUPER_ADMIN or ADMIN (default: SUPER_ADMIN)",
      "  -h, --help             Show this help message",
    ].join("\n"),
  );
  process.exit(0);
}

const role = values.role.toUpperCase();
if (role !== "SUPER_ADMIN" && role !== "ADMIN") {
  console.error(`Invalid role "${values.role}". Use SUPER_ADMIN or ADMIN.`);
  process.exit(1);
}

const externalId = values["external-id"].trim();
if (!externalId) {
  console.error("--external-id cannot be empty.");
  process.exit(1);
}

const id = randomUUID();
const mailboxId = randomUUID();
const primaryAddressId = randomUUID();
const postmasterAddressId = randomUUID();
const inboxFolderId = randomUUID();
const sentFolderId = randomUUID();
const password = generatePassword();
const passwordHash = hashPassword(password);
const targetFlag = values.remote ? "--remote" : "--local";
const primaryLocalPart = "superadmin";
const postmasterLocalPart = "postmaster";

execFileSync(
  "node",
  ["scripts/bootstrapD1.ts", ...(values.remote ? ["--remote"] : [])],
  { stdio: "inherit" },
);

const sql = [
  `INSERT INTO "User" ("id", "externalId", "passwordHash", "isActive", "role", "sessionVersion", "needsOnboarding", "createdAt", "updatedAt") VALUES (${sqlLiteral(id)}, ${sqlLiteral(externalId)}, ${sqlLiteral(passwordHash)}, 1, ${sqlLiteral(role)}, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
  `INSERT INTO "Mailbox" ("id", "userId", "displayName", "isActive", "storageUsed", "storageLimit", "createdAt", "updatedAt") VALUES (${sqlLiteral(mailboxId)}, ${sqlLiteral(id)}, ${sqlLiteral("Superadmin")}, 1, 0, 1073741824, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
  `INSERT INTO "MailAddress" ("id", "mailboxId", "localPart", "isPrimary", "isActive", "canSend", "createdAt", "updatedAt") VALUES (${sqlLiteral(primaryAddressId)}, ${sqlLiteral(mailboxId)}, ${sqlLiteral(primaryLocalPart)}, 1, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
  `INSERT INTO "MailAddress" ("id", "mailboxId", "localPart", "isPrimary", "isActive", "canSend", "createdAt", "updatedAt") VALUES (${sqlLiteral(postmasterAddressId)}, ${sqlLiteral(mailboxId)}, ${sqlLiteral(postmasterLocalPart)}, 0, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
  `INSERT INTO "Folder" ("id", "mailboxId", "name", "type", "createdAt", "updatedAt") VALUES (${sqlLiteral(inboxFolderId)}, ${sqlLiteral(mailboxId)}, 'Inbox', 'INBOX', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
  `INSERT INTO "Folder" ("id", "mailboxId", "name", "type", "createdAt", "updatedAt") VALUES (${sqlLiteral(sentFolderId)}, ${sqlLiteral(mailboxId)}, 'Sent', 'SENT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
].join(" ");

execFileSync(
  "npx",
  ["wrangler", "d1", "execute", DATABASE_BINDING, targetFlag, "--command", sql],
  { stdio: "inherit" },
);

console.log("");
console.log(`Created ${role} user (${values.remote ? "remote" : "local"}):`);
console.log(`  ID:          ${id}`);
console.log(`  External ID: ${externalId}`);
console.log(`  Password:    ${password}`);
console.log(`  Mailbox ID:  ${mailboxId}`);
console.log(`  Primary:     ${primaryLocalPart}`);
console.log(`  Alias:       ${postmasterLocalPart}`);
