import { Hono } from "hono";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import {
  createEmailLabelRepo,
  createEmailRepo,
  createLabelRepo,
} from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { assertMailboxAccess } from "./helpers";

/**
 * User Label Router.
 * Endpoint: /api/v1/user/label/api
 *
 * GET /api?mailboxId=...
 * POST /api { action: "create" | "update" | "delete" | "assign" | "unassign", mailboxId, ... }
 */
const userLabel = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userLabel.use("/api", requireAuth(), role["USER"]);

userLabel.get("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  if (!mailboxId) {
    return fail(c, "mailboxId is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const mailbox = await assertMailboxAccess(db, mailboxId, c.get("auth").userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const labels = await createLabelRepo(db).findByMailboxId(mailbox.id);
  return ok(c, { labels });
});

userLabel.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (
    !body ||
    typeof body.action !== "string" ||
    typeof body.mailboxId !== "string" ||
    !body.mailboxId
  ) {
    return fail(c, "action and mailboxId are required", 400);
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

  const labelRepo = createLabelRepo(db);
  const emailLabelRepo = createEmailLabelRepo(db);

  switch (body.action) {
    case "create": {
      if (typeof body.name !== "string" || !body.name.trim()) {
        return fail(c, "name is required", 400);
      }

      const label = await labelRepo.create({
        mailbox: { connect: { id: mailbox.id } },
        name: body.name.trim(),
        color: typeof body.color === "string" ? body.color : undefined,
      });
      return ok(c, { label }, 201);
    }

    case "update": {
      if (typeof body.labelId !== "string" || !body.labelId) {
        return fail(c, "labelId is required", 400);
      }

      const existing = await labelRepo.findByIdAndMailbox(
        body.labelId,
        mailbox.id,
      );
      if (!existing) return fail(c, "Label not found", 404);

      const label = await labelRepo.update(existing.id, {
        ...(typeof body.name === "string" && body.name.trim()
          ? { name: body.name.trim() }
          : {}),
        ...(typeof body.color === "string" ? { color: body.color } : {}),
      });
      return ok(c, { label });
    }

    case "delete": {
      if (typeof body.labelId !== "string" || !body.labelId) {
        return fail(c, "labelId is required", 400);
      }

      const existing = await labelRepo.findByIdAndMailbox(
        body.labelId,
        mailbox.id,
      );
      if (!existing) return fail(c, "Label not found", 404);

      await labelRepo.delete(existing.id);
      return ok(c, { deleted: true, labelId: existing.id });
    }

    case "assign": {
      if (
        typeof body.emailId !== "string" ||
        !body.emailId ||
        typeof body.labelId !== "string" ||
        !body.labelId
      ) {
        return fail(c, "emailId and labelId are required", 400);
      }

      const [email, label] = await Promise.all([
        createEmailRepo(db).findByIdAndMailbox(body.emailId, mailbox.id),
        labelRepo.findByIdAndMailbox(body.labelId, mailbox.id),
      ]);
      if (!email) return fail(c, "Email not found", 404);
      if (!label) return fail(c, "Label not found", 404);

      const assigned = await emailLabelRepo.create({
        email: {
          connect: { id_mailboxId: { id: email.id, mailboxId: mailbox.id } },
        },
        label: {
          connect: { id_mailboxId: { id: label.id, mailboxId: mailbox.id } },
        },
      });
      return ok(c, { emailLabel: assigned }, 201);
    }

    case "unassign": {
      if (
        typeof body.emailId !== "string" ||
        !body.emailId ||
        typeof body.labelId !== "string" ||
        !body.labelId
      ) {
        return fail(c, "emailId and labelId are required", 400);
      }

      await emailLabelRepo.delete(body.emailId, body.labelId);
      return ok(c, { unassigned: true });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userLabel;
