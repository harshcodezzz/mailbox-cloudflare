import type { MiddlewareHandler } from "hono";
import type { Role } from "../../generated/prisma/client";
import { createPrismaClient } from "../db";
import {
  extractToken,
  getClientIp,
  verifyCsrfOrigin,
  type AuthVariables,
} from "../utils/auth";
import {
  checkLoginRateLimit,
  type RateLimitOptions,
} from "../utils/auth-ratelimit";
import { fail } from "../utils/response";
import { isValidSessionToken, validateSession } from "../utils/session";

export function requireAuth(): MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> {
  return async (c, next) => {
    const extracted = extractToken(c);
    if (!extracted || !isValidSessionToken(extracted.token)) {
      return fail(c, "Unauthorized", 401);
    }

    if (extracted.method === "cookie" && !verifyCsrfOrigin(c)) {
      return fail(c, "CSRF validation failed", 403);
    }

    const db = createPrismaClient(c.env.DB);
    const validated = await validateSession(db, c.env.KV, extracted.token);

    if (!validated) {
      return fail(c, "Unauthorized", 401);
    }

    c.set("auth", {
      ...validated,
      authMethod: extracted.method,
    });

    await next();
  };
}

export function requireRole(
  ...allowedRoles: Role[]
): MiddlewareHandler<{ Variables: AuthVariables }> {
  const allowed = new Set<Role>(allowedRoles);
  return async (c, next) => {
    const auth = c.get("auth");
    if (!auth || !allowed.has(auth.role)) {
      return fail(c, "Forbidden", 403);
    }
    await next();
  };
}

export function loginRateLimit(
  options?: RateLimitOptions,
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const ip = getClientIp(c);
    let accountIdentifier: string | undefined;

    try {
      const body = await c.req.raw.clone().json<{
        id?: unknown;
        externalId?: unknown;
      }>();
      if (typeof body.id === "string" && body.id) {
        accountIdentifier = body.id;
      } else if (typeof body.externalId === "string" && body.externalId) {
        accountIdentifier = body.externalId;
      }
    } catch {
      // Non-JSON body; still rate limit by IP.
    }

    const result = await checkLoginRateLimit(
      c.env.KV,
      ip,
      accountIdentifier,
      options,
    );
    if (!result.allowed) {
      c.header("Retry-After", String(result.retryAfterSeconds));
      return fail(c, "Too many login attempts", 429);
    }

    await next();
  };
}
