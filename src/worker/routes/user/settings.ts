import { Hono } from "hono";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import { createMailboxSettingsRepo } from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { assertMailboxAccess } from "./helpers";

/**
 * User Mailbox Settings Router.
 * Endpoint: /api/v1/user/settings/api
 *
 * GET /api?mailboxId=...
 * POST /api { mailboxId, ...settingsFields }
 */
const userSettings = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userSettings.use("/api", requireAuth(), role["USER"]);

userSettings.get("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  if (!mailboxId) {
    return fail(c, "mailboxId is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const mailbox = await assertMailboxAccess(db, mailboxId, c.get("auth").userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const settings = await createMailboxSettingsRepo(db).findByMailboxId(
    mailbox.id,
  );
  return ok(c, { settings });
});

userSettings.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.mailboxId !== "string" || !body.mailboxId) {
    return fail(c, "mailboxId is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const mailbox = await assertMailboxAccess(
    db,
    body.mailboxId,
    c.get("auth").userId,
  );
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const fields = {
    ...(typeof body.autoReplyEnabled === "boolean"
      ? { autoReplyEnabled: body.autoReplyEnabled }
      : {}),
    ...(typeof body.autoReplySubject === "string"
      ? { autoReplySubject: body.autoReplySubject }
      : {}),
    ...(typeof body.autoReplyBody === "string"
      ? { autoReplyBody: body.autoReplyBody }
      : {}),
    ...(typeof body.autoReplyStart === "string"
      ? { autoReplyStart: new Date(body.autoReplyStart) }
      : {}),
    ...(typeof body.autoReplyEnd === "string"
      ? { autoReplyEnd: new Date(body.autoReplyEnd) }
      : {}),
    ...(typeof body.forwardingEnabled === "boolean"
      ? { forwardingEnabled: body.forwardingEnabled }
      : {}),
    ...(typeof body.forwardingAddress === "string"
      ? { forwardingAddress: body.forwardingAddress }
      : {}),
    ...(typeof body.keepForwardedCopy === "boolean"
      ? { keepForwardedCopy: body.keepForwardedCopy }
      : {}),
    ...(typeof body.loadRemoteImages === "boolean"
      ? { loadRemoteImages: body.loadRemoteImages }
      : {}),
    ...(typeof body.sendReadReceipts === "boolean"
      ? { sendReadReceipts: body.sendReadReceipts }
      : {}),
    ...(typeof body.conversationView === "boolean"
      ? { conversationView: body.conversationView }
      : {}),
    ...(typeof body.emailsPerPage === "number"
      ? { emailsPerPage: body.emailsPerPage }
      : {}),
    ...(typeof body.trashRetentionDays === "number"
      ? { trashRetentionDays: body.trashRetentionDays }
      : {}),
    ...(typeof body.spamRetentionDays === "number"
      ? { spamRetentionDays: body.spamRetentionDays }
      : {}),
  };

  const settings = await createMailboxSettingsRepo(db).upsert(
    mailbox.id,
    {
      mailbox: { connect: { id: mailbox.id } },
      ...fields,
    },
    fields,
  );

  return ok(c, { settings });
});

export default userSettings;
