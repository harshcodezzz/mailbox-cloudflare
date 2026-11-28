import { EmailMessage } from "cloudflare:email";
import { Hono } from "hono";
import type { Role } from "../../../generated/prisma/client";
import { WORKER_CONFIG } from "../../config";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import type { AuthVariables } from "../../utils/auth";
import { hashPassword } from "../../utils/password";
import { fail, ok } from "../../utils/response";
import {
  changePassword,
  deactivateAccount,
  deleteAccount,
} from "../../utils/session";
import { logAdminAction, parsePagination, serializeMailbox } from "./helpers";

function generateRandomPassword(
  length = WORKER_CONFIG.password.generatedLength,
): string {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function buildWelcomeCredentialsMime(params: {
  fromEmail: string;
  toEmail: string;
  externalId: string;
  password: string;
  mailboxAddress?: string;
  domain: string;
  brandName: string;
}): string {
  const date = new Date().toUTCString();
  const messageId = `<welcome-${crypto.randomUUID()}@${params.domain}>`;
  const lines = [
    `From: ${params.brandName} <${params.fromEmail}>`,
    `To: ${params.toEmail}`,
    `Subject: Your ${params.brandName} login credentials`,
    `Date: ${date}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=UTF-8`,
    ``,
    `Your ${params.brandName} account has been created.`,
    ``,
    `External ID: ${params.externalId}`,
    `Password: ${params.password}`,
    ...(params.mailboxAddress ? [`Mailbox: ${params.mailboxAddress}`] : []),
    ``,
    `Please sign in and complete your account setup.`,
  ];
  return lines.join("\r\n");
}

/**
 * Admin User Router.
 * Endpoint: /api/v1/admin/user/api
 *
 * GET /api?action=users|user
 * POST /api { action: "create-user" | "update-user" | "delete-user" | "regen-password", ... }
 */
const adminUser = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

adminUser.use("/api", requireAuth(), role["ADMIN"]);

adminUser.get("/api", async (c) => {
  const action = c.req.query("action") ?? "users";
  const db = createPrismaClient(c.env.DB);
  const { skip, take } = parsePagination(
    c.req.query("skip"),
    c.req.query("take"),
  );

  switch (action) {
    case "users": {
      const isActiveParam = c.req.query("isActive");
      const roleParam = c.req.query("role") as Role | undefined;
      const users = await db.user.findMany({
        where: {
          ...(isActiveParam !== undefined
            ? { isActive: isActiveParam === "true" }
            : {}),
          ...(roleParam ? { role: roleParam } : {}),
        },
        select: {
          id: true,
          externalId: true,
          isActive: true,
          role: true,
          sessionVersion: true,
          createdAt: true,
          updatedAt: true,
        },
        skip,
        take,
        orderBy: { createdAt: "desc" },
      });
      return ok(c, { users, skip, take });
    }

    case "user": {
      const userId = c.req.query("userId");
      if (!userId) return fail(c, "userId is required", 400);

      const user = await db.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          externalId: true,
          isActive: true,
          role: true,
          sessionVersion: true,
          createdAt: true,
          updatedAt: true,
          mailboxes: { include: { addresses: true } },
        },
      });
      if (!user) return fail(c, "User not found", 404);

      return ok(c, {
        ...user,
        mailboxes: user.mailboxes.map(serializeMailbox),
      });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

adminUser.post("/api", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.action !== "string") {
    return fail(c, "action is required", 400);
  }

  const db = createPrismaClient(c.env.DB);

  switch (body.action) {
    case "create-user": {
      if (typeof body.externalId !== "string" || !body.externalId.trim()) {
        return fail(c, "externalId is required", 400);
      }

      const externalId = body.externalId.trim();
      const localPart =
        typeof body.mailboxLocalPart === "string"
          ? body.mailboxLocalPart.trim().toLowerCase()
          : "";

      const notifyEmail =
        typeof body.notifyEmail === "string" ? body.notifyEmail.trim() : "";
      if (notifyEmail && !notifyEmail.includes("@")) {
        return fail(c, "Valid notifyEmail is required", 400);
      }

      const [existingUser, existingAddress] = await Promise.all([
        db.user.findUnique({
          where: { externalId },
          select: { id: true },
        }),
        localPart
          ? db.mailAddress.findUnique({
              where: { localPart },
              select: { id: true },
            })
          : Promise.resolve(null),
      ]);

      if (existingUser) {
        return fail(c, `External ID "${externalId}" already exists`, 409);
      }
      if (existingAddress) {
        return fail(
          c,
          `Mailbox address "${localPart}" already exists`,
          409,
        );
      }

      const providedPassword =
        typeof body.password === "string" && body.password ? body.password : "";
      const generatedPassword =
        !providedPassword && notifyEmail ? generateRandomPassword() : "";
      const plainPassword = providedPassword || generatedPassword;

      const passwordHash = plainPassword
        ? await hashPassword(plainPassword)
        : undefined;

      const userRole = (body.role as Role | undefined) ?? "USER";
      const user = await db.user.create({
        data: {
          externalId,
          passwordHash,
          role: userRole,
          isActive: typeof body.isActive === "boolean" ? body.isActive : true,
          needsOnboarding: userRole === "USER",
        },
        select: {
          id: true,
          externalId: true,
          isActive: true,
          role: true,
          needsOnboarding: true,
          sessionVersion: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      let createdMailbox: ReturnType<typeof serializeMailbox> | null = null;

      if (localPart) {
        const mailbox = await db.mailbox.create({
          data: {
            userId: user.id,
            displayName:
              typeof body.mailboxDisplayName === "string" &&
              body.mailboxDisplayName.trim()
                ? body.mailboxDisplayName.trim()
                : user.externalId,
            isActive: true,
          },
        });

        await Promise.all([
          db.mailAddress.create({
            data: {
              mailboxId: mailbox.id,
              localPart,
              isPrimary: true,
              isActive: true,
              canSend: true,
            },
          }),
          db.folder.create({
            data: {
              mailboxId: mailbox.id,
              name: "Inbox",
              type: "INBOX",
            },
          }),
          db.folder.create({
            data: {
              mailboxId: mailbox.id,
              name: "Sent",
              type: "SENT",
            },
          }),
        ]);

        createdMailbox = serializeMailbox(mailbox);
      }

      let emailSent: boolean | undefined;
      if (notifyEmail && plainPassword) {
        const fromEmail = `noreply@${c.env.MAIL_DOMAIN}`;
        const rawMime = buildWelcomeCredentialsMime({
          fromEmail,
          toEmail: notifyEmail,
          externalId: user.externalId,
          password: plainPassword,
          mailboxAddress: localPart
            ? `${localPart}@${c.env.MAIL_DOMAIN}`
            : undefined,
          domain: c.env.MAIL_DOMAIN,
          brandName: c.env.BRAND_NAME || "Mailbox",
        });
        try {
          await c.env.EMAIL.send(
            new EmailMessage(fromEmail, notifyEmail, rawMime),
          );
          emailSent = true;
        } catch (err) {
          console.error("Failed to send welcome credentials email", {
            userId: user.id,
            error: err instanceof Error ? err.message : "Unknown error",
          });
          emailSent = false;
        }
      }

      await logAdminAction(db, c, "admin.user.create", "User", user.id);
      return ok(
        c,
        {
          user,
          ...(createdMailbox ? { mailbox: createdMailbox } : {}),
          ...(generatedPassword ? { generatedPassword } : {}),
          ...(emailSent !== undefined ? { emailSent } : {}),
        },
        201,
      );
    }

    case "update-user": {
      if (typeof body.userId !== "string" || !body.userId) {
        return fail(c, "userId is required", 400);
      }

      if (body.isActive === false) {
        await deactivateAccount(db, c.env.KV, body.userId);
      }

      const user = await db.user.update({
        where: { id: body.userId },
        data: {
          ...(typeof body.externalId === "string"
            ? { externalId: body.externalId.trim() }
            : {}),
          ...(typeof body.role === "string" ? { role: body.role as Role } : {}),
          ...(typeof body.isActive === "boolean"
            ? { isActive: body.isActive }
            : {}),
        },
        select: {
          id: true,
          externalId: true,
          isActive: true,
          role: true,
          sessionVersion: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await logAdminAction(db, c, "admin.user.update", "User", user.id);
      return ok(c, { user });
    }

    case "delete-user": {
      if (typeof body.userId !== "string" || !body.userId) {
        return fail(c, "userId is required", 400);
      }

      await deleteAccount(db, c.env.KV, body.userId);
      await logAdminAction(db, c, "admin.user.delete", "User", body.userId);
      return ok(c, { deleted: true, userId: body.userId });
    }

    case "regen-password": {
      if (typeof body.userId !== "string" || !body.userId) {
        return fail(c, "userId is required", 400);
      }

      const newPassword = generateRandomPassword();
      const revocation = await changePassword(
        db,
        c.env.KV,
        body.userId,
        newPassword,
      );

      await db.user.updateMany({
        where: { id: body.userId, role: "USER" },
        data: { needsOnboarding: true },
      });

      await logAdminAction(
        db,
        c,
        "admin.user.regen_password",
        "User",
        body.userId,
      );
      return ok(c, {
        userId: body.userId,
        password: newPassword,
        revokedSessions: revocation.deletedCount,
      });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default adminUser;
