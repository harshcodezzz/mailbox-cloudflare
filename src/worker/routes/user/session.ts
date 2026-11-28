import { Hono } from "hono";
import { WORKER_CONFIG } from "../../config";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import { createUserRepo } from "../../repo";
import {
  clearSessionCookie,
  extractToken,
  getClientIp,
  setSessionCookie,
  type AuthVariables,
} from "../../utils/auth";
import { hashPassword, verifyPassword } from "../../utils/password";
import { fail, ok } from "../../utils/response";
import {
  changePassword,
  createSession,
  deleteAllExcept,
  getAllSession,
  revokeAllSessions,
  revokeSession,
  revokeSessionById,
} from "../../utils/session";
import {
  buildOtpAuthUri,
  generateTotpSecret,
  verifyTotpCode,
} from "../../utils/totp";

/**
 * User Session & Account Security Router.
 * Endpoint: /api/v1/user/session/api
 *
 * GET /api — List active sessions, mailboxes, and onboarding/recovery state
 * POST /api { action: "logout" | "revoke" | "revoke-other" | "change-password" | "init-totp" | "complete-onboarding", ... }
 */
const userSession = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userSession.use("/api", requireAuth(), role["USER"]);

userSession.get("/api", async (c) => {
  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const [sessions, mailboxes, userRecord] = await Promise.all([
    getAllSession(db, auth.userId),
    db.mailbox.findMany({
      where: { userId: auth.userId, isActive: true },
      select: {
        id: true,
        displayName: true,
        addresses: {
          where: { isActive: true },
          select: {
            id: true,
            localPart: true,
            isPrimary: true,
            canSend: true,
          },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.user.findUnique({
      where: { id: auth.userId },
      select: {
        needsOnboarding: true,
        recoveryEmail: true,
        recoveryTotpSecret: true,
      },
    }),
  ]);

  const needsOnboarding =
    auth.role === "USER" ? Boolean(userRecord?.needsOnboarding) : false;

  return ok(c, {
    brandName: c.env.BRAND_NAME || "Mailbox",
    mailDomain: c.env.MAIL_DOMAIN,
    currentSessionId: auth.sessionId,
    user: {
      id: auth.userId,
      externalId: auth.externalId,
      role: auth.role,
      needsOnboarding,
      recoveryEmail: userRecord?.recoveryEmail ?? null,
      hasRecoveryEmail: Boolean(userRecord?.recoveryEmail),
      hasTotp: Boolean(userRecord?.recoveryTotpSecret),
    },
    mailboxes,
    sessions,
  });
});

userSession.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.action !== "string") {
    return fail(c, "action is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");

  switch (body.action) {
    case "logout": {
      const extracted = extractToken(c);
      if (extracted) {
        await revokeSession(db, c.env.KV, extracted.token);
      }
      clearSessionCookie(c);
      return ok(c, { loggedOut: true });
    }

    case "revoke": {
      if (typeof body.sessionId !== "string" || !body.sessionId) {
        return fail(c, "sessionId is required", 400);
      }

      const revoked = await revokeSessionById(
        db,
        c.env.KV,
        body.sessionId,
        auth.userId,
      );
      if (!revoked) {
        return fail(c, "Session not found", 404);
      }

      if (body.sessionId === auth.sessionId) {
        clearSessionCookie(c);
      }

      return ok(c, { revoked: true, sessionId: body.sessionId });
    }

    case "revoke-other": {
      const result = await deleteAllExcept(
        db,
        c.env.KV,
        auth.userId,
        auth.sessionId,
      );
      return ok(c, result);
    }

    case "change-password": {
      if (
        typeof body.currentPassword !== "string" ||
        !body.currentPassword ||
        typeof body.newPassword !== "string" ||
        body.newPassword.length < WORKER_CONFIG.password.minLength
      ) {
        return fail(
          c,
          `currentPassword and newPassword (min ${WORKER_CONFIG.password.minLength} chars) are required`,
          400,
        );
      }

      const user = await createUserRepo(db).findById(auth.userId);
      if (!user || !user.passwordHash) {
        return fail(c, "Unauthorized", 401);
      }

      const valid = await verifyPassword(
        body.currentPassword,
        user.passwordHash,
      );
      if (!valid) {
        return fail(c, "Current password is incorrect", 401);
      }

      const result = await changePassword(
        db,
        c.env.KV,
        auth.userId,
        body.newPassword,
      );
      clearSessionCookie(c);

      return ok(c, { changed: true, ...result });
    }

    case "init-totp": {
      const secret = generateTotpSecret();
      const otpauthUri = buildOtpAuthUri({
        secret,
        accountName: auth.externalId,
        issuer: c.env.BRAND_NAME || "Mailbox",
      });
      return ok(c, { secret, otpauthUri });
    }

    case "complete-onboarding": {
      if (
        typeof body.newPassword !== "string" ||
        body.newPassword.length < WORKER_CONFIG.password.minLength ||
        typeof body.recoveryEmail !== "string" ||
        !body.recoveryEmail.includes("@") ||
        typeof body.totpSecret !== "string" ||
        !body.totpSecret ||
        typeof body.totpCode !== "string"
      ) {
        return fail(
          c,
          `newPassword (min ${WORKER_CONFIG.password.minLength} chars), valid recoveryEmail, totpSecret, and 6-digit totpCode are required`,
          400,
        );
      }

      const totpValid = await verifyTotpCode(body.totpSecret, body.totpCode);
      if (!totpValid) {
        return fail(c, "Invalid authenticator code", 400);
      }

      const newHash = await hashPassword(body.newPassword);
      const updatedUser = await db.user.update({
        where: { id: auth.userId },
        data: {
          passwordHash: newHash,
          recoveryEmail: body.recoveryEmail.trim().toLowerCase(),
          recoveryTotpSecret: body.totpSecret.trim().toUpperCase(),
          needsOnboarding: false,
          sessionVersion: { increment: 1 },
        },
        select: {
          id: true,
          externalId: true,
          sessionVersion: true,
        },
      });

      await revokeAllSessions(db, c.env.KV, auth.userId, {
        skipVersionBump: true,
      });

      const { token, session } = await createSession(db, c.env.KV, updatedUser, {
        ipAddress: getClientIp(c),
        userAgent: c.req.header("User-Agent"),
      });
      setSessionCookie(c, token, session.expiresAt);

      return ok(c, { completed: true });
    }

    case "update-recovery": {
      if (typeof body.currentPassword !== "string" || !body.currentPassword) {
        return fail(c, "currentPassword is required", 400);
      }

      const user = await createUserRepo(db).findById(auth.userId);
      if (!user || !user.passwordHash) {
        return fail(c, "Unauthorized", 401);
      }

      const valid = await verifyPassword(
        body.currentPassword,
        user.passwordHash,
      );
      if (!valid) {
        return fail(c, "Current password is incorrect", 401);
      }

      const updates: {
        recoveryEmail?: string;
        recoveryTotpSecret?: string;
      } = {};

      if (typeof body.recoveryEmail === "string" && body.recoveryEmail.trim()) {
        if (!body.recoveryEmail.includes("@")) {
          return fail(c, "Valid recoveryEmail is required", 400);
        }
        updates.recoveryEmail = body.recoveryEmail.trim().toLowerCase();
      }

      if (typeof body.totpSecret === "string" && body.totpSecret) {
        if (typeof body.totpCode !== "string") {
          return fail(c, "6-digit totpCode is required", 400);
        }
        const totpValid = await verifyTotpCode(body.totpSecret, body.totpCode);
        if (!totpValid) {
          return fail(c, "Invalid authenticator code", 400);
        }
        updates.recoveryTotpSecret = body.totpSecret.trim().toUpperCase();
      }

      if (Object.keys(updates).length === 0) {
        return fail(
          c,
          "Provide recoveryEmail or totpSecret with totpCode",
          400,
        );
      }

      const updated = await db.user.update({
        where: { id: auth.userId },
        data: updates,
        select: {
          recoveryEmail: true,
          recoveryTotpSecret: true,
        },
      });

      return ok(c, {
        updated: true,
        recoveryEmail: updated.recoveryEmail,
        hasTotp: Boolean(updated.recoveryTotpSecret),
      });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userSession;
