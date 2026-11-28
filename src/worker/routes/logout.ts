import { Hono } from "hono";
import { createPrismaClient } from "../db";
import { requireAuth } from "../middleware/auth";
import { createAuditLogRepo } from "../repo";
import {
  clearSessionCookie,
  extractToken,
  getClientIp,
  type AuthVariables,
} from "../utils/auth";
import { ok } from "../utils/response";
import { revokeSession } from "../utils/session";

/**
 * Logout Router.
 * Endpoint: POST /api/v1/logout/api
 */
const logout = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

logout.post("/api", requireAuth(), async (c) => {
  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const extracted = extractToken(c);

  if (extracted) {
    await revokeSession(db, c.env.KV, extracted.token);
  }
  clearSessionCookie(c);

  await createAuditLogRepo(db).create({
    userId: auth.userId,
    action: "auth.logout",
    resourceType: "Session",
    resourceId: auth.sessionId,
    ipAddress: getClientIp(c),
    userAgent: c.req.header("User-Agent"),
  });

  return ok(c, { loggedOut: true });
});

export default logout;
