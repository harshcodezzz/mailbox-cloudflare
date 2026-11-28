import { Hono } from "hono";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import { createMailboxRepo } from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { logAdminAction, parsePagination, serializeMailbox } from "./helpers";

/**
 * Admin Mailbox Router.
 * Endpoint: /api/v1/admin/mailbox/api
 *
 * GET /api?userId=...&skip=...&take=...
 * POST /api { action: "create-mailbox" | "update-mailbox" | "delete-mailbox", ... }
 */
const adminMailbox = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

adminMailbox.use("/api", requireAuth(), role["ADMIN"]);

adminMailbox.get("/api", async (c) => {
  const db = createPrismaClient(c.env.DB);
  const userId = c.req.query("userId");
  const { skip, take } = parsePagination(
    c.req.query("skip"),
    c.req.query("take"),
  );

  const mailboxes = await db.mailbox.findMany({
    where: userId ? { userId } : undefined,
    include: { addresses: true },
    skip,
    take,
    orderBy: { createdAt: "desc" },
  });

  return ok(c, { mailboxes: mailboxes.map(serializeMailbox), skip, take });
});

adminMailbox.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.action !== "string") {
    return fail(c, "action is required", 400);
  }

  const db = createPrismaClient(c.env.DB);

  switch (body.action) {
    case "create-mailbox": {
      if (typeof body.userId !== "string" || !body.userId) {
        return fail(c, "userId is required", 400);
      }

      const mailbox = await createMailboxRepo(db).create({
        user: { connect: { id: body.userId } },
        displayName:
          typeof body.displayName === "string" ? body.displayName : undefined,
        signature:
          typeof body.signature === "string" ? body.signature : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : true,
        ...(typeof body.storageLimit === "number" ||
        typeof body.storageLimit === "string"
          ? { storageLimit: BigInt(body.storageLimit) }
          : {}),
      });

      await logAdminAction(
        db,
        c,
        "admin.mailbox.create",
        "Mailbox",
        mailbox.id,
        mailbox.id,
      );
      return ok(c, { mailbox: serializeMailbox(mailbox) }, 201);
    }

    case "update-mailbox": {
      if (typeof body.mailboxId !== "string" || !body.mailboxId) {
        return fail(c, "mailboxId is required", 400);
      }

      const mailbox = await createMailboxRepo(db).update(body.mailboxId, {
        ...(typeof body.displayName === "string"
          ? { displayName: body.displayName }
          : {}),
        ...(typeof body.signature === "string"
          ? { signature: body.signature }
          : {}),
        ...(typeof body.isActive === "boolean"
          ? { isActive: body.isActive }
          : {}),
        ...(typeof body.storageLimit === "number" ||
        typeof body.storageLimit === "string"
          ? { storageLimit: BigInt(body.storageLimit) }
          : {}),
      });

      await logAdminAction(
        db,
        c,
        "admin.mailbox.update",
        "Mailbox",
        mailbox.id,
        mailbox.id,
      );
      return ok(c, { mailbox: serializeMailbox(mailbox) });
    }

    case "delete-mailbox": {
      if (typeof body.mailboxId !== "string" || !body.mailboxId) {
        return fail(c, "mailboxId is required", 400);
      }

      await createMailboxRepo(db).delete(body.mailboxId);
      await logAdminAction(
        db,
        c,
        "admin.mailbox.delete",
        "Mailbox",
        body.mailboxId,
        body.mailboxId,
      );
      return ok(c, { deleted: true, mailboxId: body.mailboxId });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default adminMailbox;
