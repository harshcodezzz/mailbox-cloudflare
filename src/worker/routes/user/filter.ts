import { Hono } from "hono";
import type { Prisma } from "../../../generated/prisma/client";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import {
  createAllowedSenderRepo,
  createBlockedSenderRepo,
  createMailFilterRepo,
} from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { assertMailboxAccess } from "./helpers";

/**
 * User Mail Filter, Blocked Sender & Allowed Sender Router.
 * Endpoint: /api/v1/user/filter/api
 *
 * GET /api?mailboxId=...
 * POST /api { action: "create-filter" | "update-filter" | "delete-filter" | "block-sender" | "unblock-sender" | "allow-sender" | "unallow-sender", mailboxId, ... }
 */
const userFilter = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userFilter.use("/api", requireAuth(), role["USER"]);

userFilter.get("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  if (!mailboxId) {
    return fail(c, "mailboxId is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const mailbox = await assertMailboxAccess(db, mailboxId, c.get("auth").userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const [filters, blockedSenders, allowedSenders] = await Promise.all([
    createMailFilterRepo(db).findByMailboxId(mailbox.id),
    createBlockedSenderRepo(db).findByMailboxId(mailbox.id),
    createAllowedSenderRepo(db).findByMailboxId(mailbox.id),
  ]);

  return ok(c, { filters, blockedSenders, allowedSenders });
});

userFilter.post("/api", async (c) => {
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

  const filterRepo = createMailFilterRepo(db);
  const blockedRepo = createBlockedSenderRepo(db);
  const allowedRepo = createAllowedSenderRepo(db);

  switch (body.action) {
    case "create-filter": {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.conditions === undefined ||
        body.actions === undefined
      ) {
        return fail(c, "name, conditions, and actions are required", 400);
      }

      const filter = await filterRepo.create({
        mailbox: { connect: { id: mailbox.id } },
        name: body.name.trim(),
        priority: typeof body.priority === "number" ? body.priority : 0,
        isActive: typeof body.isActive === "boolean" ? body.isActive : true,
        conditions: body.conditions as Prisma.InputJsonValue,
        actions: body.actions as Prisma.InputJsonValue,
        stopProcessing:
          typeof body.stopProcessing === "boolean"
            ? body.stopProcessing
            : false,
      });
      return ok(c, { filter }, 201);
    }

    case "update-filter": {
      if (typeof body.filterId !== "string" || !body.filterId) {
        return fail(c, "filterId is required", 400);
      }

      const existing = await filterRepo.findById(body.filterId);
      if (!existing || existing.mailboxId !== mailbox.id) {
        return fail(c, "Filter not found", 404);
      }

      const filter = await filterRepo.update(existing.id, {
        ...(typeof body.name === "string" && body.name.trim()
          ? { name: body.name.trim() }
          : {}),
        ...(typeof body.priority === "number"
          ? { priority: body.priority }
          : {}),
        ...(typeof body.isActive === "boolean"
          ? { isActive: body.isActive }
          : {}),
        ...(body.conditions !== undefined
          ? { conditions: body.conditions as Prisma.InputJsonValue }
          : {}),
        ...(body.actions !== undefined
          ? { actions: body.actions as Prisma.InputJsonValue }
          : {}),
        ...(typeof body.stopProcessing === "boolean"
          ? { stopProcessing: body.stopProcessing }
          : {}),
      });
      return ok(c, { filter });
    }

    case "delete-filter": {
      if (typeof body.filterId !== "string" || !body.filterId) {
        return fail(c, "filterId is required", 400);
      }

      const existing = await filterRepo.findById(body.filterId);
      if (!existing || existing.mailboxId !== mailbox.id) {
        return fail(c, "Filter not found", 404);
      }

      await filterRepo.delete(existing.id);
      return ok(c, { deleted: true, filterId: existing.id });
    }

    case "block-sender": {
      if (typeof body.pattern !== "string" || !body.pattern.trim()) {
        return fail(c, "pattern is required", 400);
      }

      const blocked = await blockedRepo.create({
        mailbox: { connect: { id: mailbox.id } },
        pattern: body.pattern.trim().toLowerCase(),
      });
      return ok(c, { blockedSender: blocked }, 201);
    }

    case "unblock-sender": {
      if (typeof body.id !== "string" || !body.id) {
        return fail(c, "id is required", 400);
      }

      const existing = await blockedRepo.findById(body.id);
      if (!existing || existing.mailboxId !== mailbox.id) {
        return fail(c, "Blocked sender not found", 404);
      }

      await blockedRepo.delete(existing.id);
      return ok(c, { deleted: true, id: existing.id });
    }

    case "allow-sender": {
      if (typeof body.pattern !== "string" || !body.pattern.trim()) {
        return fail(c, "pattern is required", 400);
      }

      const allowed = await allowedRepo.create({
        mailbox: { connect: { id: mailbox.id } },
        pattern: body.pattern.trim().toLowerCase(),
      });
      return ok(c, { allowedSender: allowed }, 201);
    }

    case "unallow-sender": {
      if (typeof body.id !== "string" || !body.id) {
        return fail(c, "id is required", 400);
      }

      const existing = await allowedRepo.findById(body.id);
      if (!existing || existing.mailboxId !== mailbox.id) {
        return fail(c, "Allowed sender not found", 404);
      }

      await allowedRepo.delete(existing.id);
      return ok(c, { deleted: true, id: existing.id });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userFilter;
