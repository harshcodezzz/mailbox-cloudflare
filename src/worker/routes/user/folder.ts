import { Hono } from "hono";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import { createFolderRepo } from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { assertMailboxAccess } from "./helpers";

/**
 * User Folder CRUD Router.
 * Endpoint: /api/v1/user/folder/api
 *
 * GET /api?mailboxId=...(&folderId=...)
 * POST /api { action: "create" | "update" | "delete", mailboxId, ... }
 */
const userFolder = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userFolder.use("/api", requireAuth(), role["USER"]);

userFolder.get("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  if (!mailboxId) {
    return fail(c, "mailboxId is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const mailbox = await assertMailboxAccess(db, mailboxId, auth.userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const folderId = c.req.query("folderId");
  const folderRepo = createFolderRepo(db);

  if (folderId) {
    const folder = await folderRepo.findByIdAndMailbox(folderId, mailbox.id);
    if (!folder) {
      return fail(c, "Folder not found", 404);
    }
    return ok(c, { folder });
  }

  const folders = await folderRepo.findByMailboxId(mailbox.id);
  return ok(c, { folders });
});

userFolder.post("/api", async (c) => {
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
  const auth = c.get("auth");
  const mailbox = await assertMailboxAccess(db, body.mailboxId, auth.userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const folderRepo = createFolderRepo(db);

  switch (body.action) {
    case "create": {
      if (typeof body.name !== "string" || !body.name.trim()) {
        return fail(c, "name is required", 400);
      }

      const parentId =
        typeof body.parentId === "string" && body.parentId
          ? body.parentId
          : undefined;

      if (parentId) {
        const parent = await folderRepo.findByIdAndMailbox(
          parentId,
          mailbox.id,
        );
        if (!parent) {
          return fail(c, "Parent folder not found", 404);
        }
      }

      const folder = await folderRepo.create({
        mailbox: { connect: { id: mailbox.id } },
        name: body.name.trim(),
        type: "CUSTOM",
        ...(parentId
          ? {
              parent: {
                connect: {
                  id_mailboxId: { id: parentId, mailboxId: mailbox.id },
                },
              },
            }
          : {}),
      });

      return ok(c, { folder }, 201);
    }

    case "update": {
      if (typeof body.folderId !== "string" || !body.folderId) {
        return fail(c, "folderId is required", 400);
      }

      const existing = await folderRepo.findByIdAndMailbox(
        body.folderId,
        mailbox.id,
      );
      if (!existing) {
        return fail(c, "Folder not found", 404);
      }
      if (existing.type !== "CUSTOM") {
        return fail(c, "System folders cannot be modified", 400);
      }

      const folder = await folderRepo.update(existing.id, {
        ...(typeof body.name === "string" && body.name.trim()
          ? { name: body.name.trim() }
          : {}),
      });

      return ok(c, { folder });
    }

    case "delete": {
      if (typeof body.folderId !== "string" || !body.folderId) {
        return fail(c, "folderId is required", 400);
      }

      const existing = await folderRepo.findByIdAndMailbox(
        body.folderId,
        mailbox.id,
      );
      if (!existing) {
        return fail(c, "Folder not found", 404);
      }
      if (existing.type !== "CUSTOM") {
        return fail(c, "System folders cannot be deleted", 400);
      }

      await folderRepo.delete(existing.id);
      return ok(c, { deleted: true, folderId: existing.id });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userFolder;
