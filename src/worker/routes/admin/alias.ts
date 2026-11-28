import { Hono } from "hono";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import { createMailAddressRepo } from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { logAdminAction, parsePagination } from "./helpers";

/**
 * Admin Alias (MailAddress) Router.
 * Endpoint: /api/v1/admin/alias/api
 *
 * GET /api?mailboxId=...&skip=...&take=...
 * POST /api { action: "create-alias" | "update-alias" | "delete-alias", ... }
 */
const adminAlias = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

adminAlias.use("/api", requireAuth(), role["ADMIN"]);

adminAlias.get("/api", async (c) => {
  const db = createPrismaClient(c.env.DB);
  const mailboxId = c.req.query("mailboxId");
  const { skip, take } = parsePagination(
    c.req.query("skip"),
    c.req.query("take"),
  );

  const aliases = await db.mailAddress.findMany({
    where: mailboxId ? { mailboxId } : undefined,
    skip,
    take,
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });

  return ok(c, { aliases, skip, take });
});

adminAlias.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.action !== "string") {
    return fail(c, "action is required", 400);
  }

  const db = createPrismaClient(c.env.DB);

  switch (body.action) {
    case "create-alias": {
      if (
        typeof body.mailboxId !== "string" ||
        !body.mailboxId ||
        typeof body.localPart !== "string" ||
        !body.localPart.trim()
      ) {
        return fail(c, "mailboxId and localPart are required", 400);
      }

      const alias = await createMailAddressRepo(db).create({
        mailbox: { connect: { id: body.mailboxId } },
        localPart: body.localPart.trim().toLowerCase(),
        isPrimary: typeof body.isPrimary === "boolean" ? body.isPrimary : false,
        isActive: typeof body.isActive === "boolean" ? body.isActive : true,
        canSend: typeof body.canSend === "boolean" ? body.canSend : false,
      });

      await logAdminAction(
        db,
        c,
        "admin.alias.create",
        "MailAddress",
        alias.id,
        alias.mailboxId,
      );
      return ok(c, { alias }, 201);
    }

    case "update-alias": {
      if (typeof body.aliasId !== "string" || !body.aliasId) {
        return fail(c, "aliasId is required", 400);
      }

      const alias = await createMailAddressRepo(db).update(body.aliasId, {
        ...(typeof body.localPart === "string"
          ? { localPart: body.localPart.trim().toLowerCase() }
          : {}),
        ...(typeof body.isPrimary === "boolean"
          ? { isPrimary: body.isPrimary }
          : {}),
        ...(typeof body.isActive === "boolean"
          ? { isActive: body.isActive }
          : {}),
        ...(typeof body.canSend === "boolean"
          ? { canSend: body.canSend }
          : {}),
      });

      await logAdminAction(
        db,
        c,
        "admin.alias.update",
        "MailAddress",
        alias.id,
        alias.mailboxId,
      );
      return ok(c, { alias });
    }

    case "delete-alias": {
      if (typeof body.aliasId !== "string" || !body.aliasId) {
        return fail(c, "aliasId is required", 400);
      }

      const deleted = await createMailAddressRepo(db).delete(body.aliasId);
      await logAdminAction(
        db,
        c,
        "admin.alias.delete",
        "MailAddress",
        deleted.id,
        deleted.mailboxId,
      );
      return ok(c, { deleted: true, aliasId: deleted.id });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default adminAlias;
