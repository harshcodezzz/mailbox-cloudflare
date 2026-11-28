import { Hono } from "hono";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import { createContactRepo } from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { parsePagination } from "./helpers";

/**
 * User Contact Router.
 * Endpoint: /api/v1/user/contact/api
 *
 * GET /api?favoritesOnly=true&skip=...&take=...
 * POST /api { action: "create" | "update" | "delete", ... }
 */
const userContact = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userContact.use("/api", requireAuth(), role["USER"]);

userContact.get("/api", async (c) => {
  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const { skip, take } = parsePagination(
    c.req.query("skip"),
    c.req.query("take"),
  );
  const favoritesOnly = c.req.query("favoritesOnly") === "true";

  const contacts = await createContactRepo(db).findByUserId(auth.userId, {
    skip,
    take,
    favoritesOnly,
  });

  return ok(c, { contacts, skip, take });
});

userContact.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.action !== "string") {
    return fail(c, "action is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const contactRepo = createContactRepo(db);

  switch (body.action) {
    case "create": {
      if (typeof body.address !== "string" || !body.address.trim()) {
        return fail(c, "address is required", 400);
      }

      const contact = await contactRepo.create({
        user: { connect: { id: auth.userId } },
        address: body.address.trim().toLowerCase(),
        name: typeof body.name === "string" ? body.name.trim() : undefined,
        company:
          typeof body.company === "string" ? body.company.trim() : undefined,
        phone: typeof body.phone === "string" ? body.phone.trim() : undefined,
        notes: typeof body.notes === "string" ? body.notes : undefined,
        isFavorite:
          typeof body.isFavorite === "boolean" ? body.isFavorite : false,
      });

      return ok(c, { contact }, 201);
    }

    case "update": {
      if (typeof body.contactId !== "string" || !body.contactId) {
        return fail(c, "contactId is required", 400);
      }

      const existing = await contactRepo.findById(body.contactId);
      if (!existing || existing.userId !== auth.userId) {
        return fail(c, "Contact not found", 404);
      }

      const contact = await contactRepo.update(existing.id, {
        ...(typeof body.address === "string" && body.address.trim()
          ? { address: body.address.trim().toLowerCase() }
          : {}),
        ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
        ...(typeof body.company === "string"
          ? { company: body.company.trim() }
          : {}),
        ...(typeof body.phone === "string" ? { phone: body.phone.trim() } : {}),
        ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
        ...(typeof body.isFavorite === "boolean"
          ? { isFavorite: body.isFavorite }
          : {}),
      });

      return ok(c, { contact });
    }

    case "delete": {
      if (typeof body.contactId !== "string" || !body.contactId) {
        return fail(c, "contactId is required", 400);
      }

      const existing = await contactRepo.findById(body.contactId);
      if (!existing || existing.userId !== auth.userId) {
        return fail(c, "Contact not found", 404);
      }

      await contactRepo.delete(existing.id);
      return ok(c, { deleted: true, contactId: existing.id });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userContact;
