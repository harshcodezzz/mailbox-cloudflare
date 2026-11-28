import { EmailMessage } from "cloudflare:email";
import { Hono } from "hono";
import { WORKER_CONFIG } from "../config";
import { createPrismaClient } from "../db";
import { loginRateLimit } from "../middleware/auth";
import { createAuditLogRepo, createUserRepo } from "../repo";
import { getClientIp } from "../utils/auth";
import { fail, ok } from "../utils/response";
import { changePassword } from "../utils/session";

const OTP_KEY_PREFIX = "recover-otp:";
const OTP_TTL_SECONDS = 600;
const MAX_OTP_ATTEMPTS = 5;

interface StoredRecoveryOtp {
  otpHash: string;
  attempts: number;
}

function generateSixDigitOtp(): string {
  const bytes = crypto.getRandomValues(new Uint32Array(1));
  return String(bytes[0] % 1_000_000).padStart(6, "0");
}

async function hashOtp(userId: string, otp: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${userId}:${otp.trim()}`),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function buildRecoveryOtpMime(params: {
  fromEmail: string;
  toEmail: string;
  otp: string;
  domain: string;
  brandName: string;
}): string {
  const date = new Date().toUTCString();
  const messageId = `<recover-${crypto.randomUUID()}@${params.domain}>`;
  return [
    `From: ${params.brandName} <${params.fromEmail}>`,
    `To: ${params.toEmail}`,
    `Subject: Your password reset verification code`,
    `Date: ${date}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=UTF-8`,
    ``,
    `Your password reset verification code is: ${params.otp}`,
    ``,
    `This code expires in 10 minutes. If you did not request a password reset, you can ignore this email.`,
  ].join("\r\n");
}

/**
 * Account Recovery Router (Email OTP to Recovery Email).
 * Endpoint: POST /api/v1/recover/api
 *
 * Actions:
 * - "send-otp": sends a 6-digit OTP to user's recoveryEmail
 * - "reset" (default): requires emailOtp + recoveryEmail + newPassword
 */
const recover = new Hono<{ Bindings: Env }>();

recover.post("/api", loginRateLimit(), async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.recoveryEmail !== "string" || !body.recoveryEmail.trim()) {
    return fail(c, "recoveryEmail is required", 400);
  }

  const id = typeof body.id === "string" && body.id ? body.id : undefined;
  const externalId =
    typeof body.externalId === "string" && body.externalId
      ? body.externalId
      : undefined;

  if (!id && !externalId) {
    return fail(c, "id or externalId is required", 400);
  }

  const action = typeof body.action === "string" ? body.action : "reset";
  const db = createPrismaClient(c.env.DB);
  const userRepo = createUserRepo(db);
  const user = id
    ? await userRepo.findById(id)
    : await userRepo.findByExternalId(externalId!);

  if (
    !user ||
    !user.isActive ||
    !user.recoveryEmail ||
    user.recoveryEmail.toLowerCase() !== body.recoveryEmail.trim().toLowerCase()
  ) {
    return fail(c, "Recovery verification failed", 401);
  }

  const otpKey = `${OTP_KEY_PREFIX}${user.id}`;

  if (action === "send-otp") {
    const otp = generateSixDigitOtp();
    const otpHash = await hashOtp(user.id, otp);

    await c.env.KV.put(
      otpKey,
      JSON.stringify({ otpHash, attempts: 0 } satisfies StoredRecoveryOtp),
      { expirationTtl: OTP_TTL_SECONDS },
    );

    const fromEmail = `noreply@${c.env.MAIL_DOMAIN}`;
    const rawMime = buildRecoveryOtpMime({
      fromEmail,
      toEmail: user.recoveryEmail,
      otp,
      domain: c.env.MAIL_DOMAIN,
      brandName: c.env.BRAND_NAME || "Mailbox",
    });

    try {
      await c.env.EMAIL.send(
        new EmailMessage(fromEmail, user.recoveryEmail, rawMime),
      );
    } catch (err) {
      console.error("Failed to send recovery OTP email", {
        userId: user.id,
        error: err instanceof Error ? err.message : "Unknown error",
      });
      return fail(c, "Failed to send verification code email", 502);
    }

    await createAuditLogRepo(db).create({
      userId: user.id,
      action: "auth.recover.otp_sent",
      resourceType: "User",
      resourceId: user.id,
      ipAddress: getClientIp(c),
      userAgent: c.req.header("User-Agent"),
    });

    return ok(c, { otpSent: true });
  }

  const emailOtp =
    typeof body.emailOtp === "string"
      ? body.emailOtp.trim()
      : typeof body.otp === "string"
        ? body.otp.trim()
        : "";

  if (
    !/^\d{6}$/.test(emailOtp) ||
    typeof body.newPassword !== "string" ||
    body.newPassword.length < WORKER_CONFIG.password.minLength
  ) {
    return fail(
      c,
      `6-digit emailOtp and newPassword (min ${WORKER_CONFIG.password.minLength} chars) are required`,
      400,
    );
  }

  const stored = await c.env.KV.get<StoredRecoveryOtp>(otpKey, "json");
  if (!stored) {
    return fail(c, "Verification code expired or not requested", 401);
  }

  const providedHash = await hashOtp(user.id, emailOtp);
  if (providedHash !== stored.otpHash) {
    const nextAttempts = stored.attempts + 1;
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      await c.env.KV.delete(otpKey);
    } else {
      await c.env.KV.put(
        otpKey,
        JSON.stringify({
          otpHash: stored.otpHash,
          attempts: nextAttempts,
        } satisfies StoredRecoveryOtp),
        { expirationTtl: OTP_TTL_SECONDS },
      );
    }
    return fail(c, "Invalid verification code", 401);
  }

  await c.env.KV.delete(otpKey);
  await changePassword(db, c.env.KV, user.id, body.newPassword);

  await createAuditLogRepo(db).create({
    userId: user.id,
    action: "auth.recover",
    resourceType: "User",
    resourceId: user.id,
    ipAddress: getClientIp(c),
    userAgent: c.req.header("User-Agent"),
  });

  return ok(c, { recovered: true });
});

export default recover;
