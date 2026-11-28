import { Hono } from "hono";
import { createPrismaClient } from "../db";
import { loginRateLimit } from "../middleware/auth";
import { createAuditLogRepo, createUserRepo } from "../repo";
import { getClientIp, setSessionCookie } from "../utils/auth";
import { fail, ok } from "../utils/response";
import { createSession, verifyUserCredentials } from "../utils/session";
import { verifyTotpCode } from "../utils/totp";
import { verifyTurnstileToken } from "../utils/turnstile";

const MFA_KEY_PREFIX = "mfa:";
const MFA_TTL_SECONDS = 300;

interface PendingMfaChallenge {
  userId: string;
  ttlSeconds?: number;
}

/**
 * Auth Router (Login with optional TOTP verification).
 * Endpoint: POST /api/v1/auth/api
 */
const auth = new Hono<{ Bindings: Env }>();

auth.post("/api", loginRateLimit(), async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) {
    return fail(c, "Invalid request body", 400);
  }

  const ipAddress = getClientIp(c);
  const userAgent = c.req.header("User-Agent");
  const db = createPrismaClient(c.env.DB);

  if (typeof body.mfaToken === "string" && body.mfaToken) {
    const totpCode = typeof body.totpCode === "string" ? body.totpCode : "";
    if (!totpCode.trim()) {
      return fail(c, "totpCode is required", 400);
    }

    const challengeKey = `${MFA_KEY_PREFIX}${body.mfaToken}`;
    const challenge = await c.env.KV.get<PendingMfaChallenge>(
      challengeKey,
      "json",
    );
    if (!challenge) {
      return fail(
        c,
        "Login verification expired. Please sign in again.",
        401,
      );
    }

    const user = await createUserRepo(db).findById(challenge.userId);
    if (!user || !user.isActive || !user.recoveryTotpSecret) {
      await c.env.KV.delete(challengeKey);
      return fail(c, "Invalid credentials", 401);
    }

    const totpValid = await verifyTotpCode(user.recoveryTotpSecret, totpCode);
    if (!totpValid) {
      return fail(c, "Invalid authenticator code", 401);
    }

    await c.env.KV.delete(challengeKey);

    let created;
    try {
      created = await createSession(
        db,
        c.env.KV,
        {
          id: user.id,
          externalId: user.externalId,
          sessionVersion: user.sessionVersion,
        },
        { ttlSeconds: challenge.ttlSeconds, ipAddress, userAgent },
      );
    } catch (err) {
      if (err instanceof RangeError) {
        return fail(c, err.message, 400);
      }
      throw err;
    }

    setSessionCookie(c, created.token, created.session.expiresAt);

    await createAuditLogRepo(db).create({
      userId: user.id,
      action: "auth.login",
      resourceType: "Session",
      resourceId: created.session.id,
      ipAddress,
      userAgent,
    });

    return ok(c, {
      token: created.token,
      session: {
        id: created.session.id,
        expiresAt: created.session.expiresAt,
      },
      user: {
        id: user.id,
        externalId: user.externalId,
        role: user.role,
      },
    });
  }

  if (typeof body.password !== "string" || !body.password) {
    return fail(c, "password and id or externalId are required", 400);
  }

  if (c.env.TURNSTILE_SECRET) {
    const turnstileToken =
      typeof body.turnstileToken === "string"
        ? body.turnstileToken
        : typeof body["cf-turnstile-response"] === "string"
          ? body["cf-turnstile-response"]
          : "";

    const captchaOk = await verifyTurnstileToken({
      secret: c.env.TURNSTILE_SECRET,
      token: turnstileToken,
      remoteIp: ipAddress,
      expectedAction: "login",
    });

    if (!captchaOk) {
      return fail(c, "CAPTCHA verification failed", 403);
    }
  }

  const id = typeof body.id === "string" && body.id ? body.id : undefined;
  const externalId =
    typeof body.externalId === "string" && body.externalId
      ? body.externalId
      : undefined;

  if (!id && !externalId) {
    return fail(c, "id or externalId is required", 400);
  }

  const ttlSeconds =
    typeof body.ttlSeconds === "number" ? body.ttlSeconds : undefined;

  const verified = await verifyUserCredentials(db, {
    id,
    externalId,
    password: body.password,
  });

  if (!verified) {
    return fail(c, "Invalid credentials", 401);
  }

  if (verified.recoveryTotpSecret) {
    const totpCode = typeof body.totpCode === "string" ? body.totpCode : "";
    if (!totpCode.trim()) {
      const mfaToken = crypto.randomUUID();
      await c.env.KV.put(
        `${MFA_KEY_PREFIX}${mfaToken}`,
        JSON.stringify({ userId: verified.id, ttlSeconds }),
        { expirationTtl: MFA_TTL_SECONDS },
      );
      return ok(c, { requiresTotp: true, mfaToken });
    }

    const totpValid = await verifyTotpCode(
      verified.recoveryTotpSecret,
      totpCode,
    );
    if (!totpValid) {
      return fail(c, "Invalid authenticator code", 401);
    }
  }

  let created;
  try {
    created = await createSession(
      db,
      c.env.KV,
      {
        id: verified.id,
        externalId: verified.externalId,
        sessionVersion: verified.sessionVersion,
      },
      { ttlSeconds, ipAddress, userAgent },
    );
  } catch (err) {
    if (err instanceof RangeError) {
      return fail(c, err.message, 400);
    }
    throw err;
  }

  setSessionCookie(c, created.token, created.session.expiresAt);

  await createAuditLogRepo(db).create({
    userId: verified.id,
    action: "auth.login",
    resourceType: "Session",
    resourceId: created.session.id,
    ipAddress,
    userAgent,
  });

  return ok(c, {
    token: created.token,
    session: {
      id: created.session.id,
      expiresAt: created.session.expiresAt,
    },
    user: {
      id: verified.id,
      externalId: verified.externalId,
      role: verified.role,
    },
  });
});

export default auth;
