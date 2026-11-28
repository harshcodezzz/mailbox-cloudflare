import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { WORKER_CONFIG } from "../config";
import type { ValidatedSession } from "./session";

export const SESSION_COOKIE_NAME = WORKER_CONFIG.session.cookieName;

const STATE_CHANGING_METHODS = WORKER_CONFIG.auth.stateChangingMethods;

export type AuthMethod = "cookie" | "bearer";

export interface AuthContext extends ValidatedSession {
  authMethod: AuthMethod;
}

export interface AuthVariables {
  auth: AuthContext;
}

export function setSessionCookie(
  c: Context,
  token: string,
  expiresAt: Date,
): void {
  const maxAge = Math.max(
    0,
    Math.floor((expiresAt.getTime() - Date.now()) / 1000),
  );

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    expires: expiresAt,
    maxAge,
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
  });
}

export function extractToken(
  c: Context,
): { token: string; method: AuthMethod } | null {
  const authHeader = c.req.header("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) {
      return { token: bearerToken, method: "bearer" };
    }
  }

  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, method: "cookie" };
  }

  return null;
}

export function verifyCsrfOrigin(c: Context): boolean {
  if (!STATE_CHANGING_METHODS.has(c.req.method.toUpperCase())) {
    return true;
  }

  const expectedOrigin = new URL(c.req.url).origin;
  const originHeader = c.req.header("Origin");

  if (originHeader) {
    return originHeader === expectedOrigin;
  }

  const refererHeader = c.req.header("Referer");
  if (refererHeader) {
    try {
      return new URL(refererHeader).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  return false;
}

export function getClientIp(c: Context): string {
  const cfIp = c.req.header("CF-Connecting-IP");
  if (cfIp) return cfIp.trim();

  const forwarded = c.req.header("X-Forwarded-For");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  return "unknown";
}
