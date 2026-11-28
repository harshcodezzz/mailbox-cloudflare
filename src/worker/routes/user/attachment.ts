import { Hono } from "hono";
import type { AttachmentDisposition } from "../../../generated/prisma/client";
import { WORKER_CONFIG } from "../../config";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import {
  createAttachmentRepo,
  createEmailRepo,
  createMailboxRepo,
} from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import {
  createCdnAttachmentUploadUrl,
  getCdnPublicUrl,
  MAX_UPLOAD_SIZE_BYTES,
  type R2PresignConfig,
} from "../../utils/s3";
import { assertMailboxAccess } from "./helpers";

function getR2PresignConfig(env: Env): R2PresignConfig | null {
  if (
    !env.R2_ACCOUNT_ID ||
    !env.R2_ACCESS_KEY_ID ||
    !env.R2_SECRET_ACCESS_KEY
  ) {
    return null;
  }

  return {
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  };
}

/**
 * User Attachment & CDN Presigned URL Router.
 * Endpoint: /api/v1/user/attachment/api
 *
 * GET /api?mailboxId=...&emailId=...(&attachmentId=...)
 * POST /api { action: "upload-url" | "confirm" | "delete", mailboxId, ... }
 */
const userAttachment = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userAttachment.use("/api", requireAuth(), role["USER"]);

userAttachment.get("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  const emailId = c.req.query("emailId");
  if (!mailboxId || !emailId) {
    return fail(c, "mailboxId and emailId are required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const mailbox = await assertMailboxAccess(db, mailboxId, auth.userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const email = await createEmailRepo(db).findByIdAndMailbox(
    emailId,
    mailbox.id,
  );
  if (!email) {
    return fail(c, "Email not found", 404);
  }

  const attachmentRepo = createAttachmentRepo(db);
  const attachmentId = c.req.query("attachmentId");

  if (attachmentId) {
    const attachment = await attachmentRepo.findById(attachmentId);
    if (!attachment || attachment.emailId !== email.id) {
      return fail(c, "Attachment not found", 404);
    }

    return ok(c, {
      attachment,
      downloadUrl: getCdnPublicUrl(attachment.storageKey, c.env.MAIL_DOMAIN),
    });
  }

  const attachments = await attachmentRepo.findByEmailId(email.id);
  return ok(c, {
    attachments: attachments.map((a) => ({
      ...a,
      downloadUrl: getCdnPublicUrl(a.storageKey, c.env.MAIL_DOMAIN),
    })),
  });
});

userAttachment.put("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  const filename = c.req.query("filename")?.trim();
  if (!mailboxId || !filename) {
    return fail(c, "mailboxId and filename are required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const mailbox = await assertMailboxAccess(db, mailboxId, auth.userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const contentType =
    c.req.header("Content-Type") || "application/octet-stream";
  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    return fail(
      c,
      `Attachment must be between 1 and ${MAX_UPLOAD_SIZE_BYTES} bytes (50 MiB)`,
      400,
    );
  }

  const emailId = c.req.query("emailId")?.trim() || "draft";
  const attachmentId = crypto.randomUUID();
  const safeName =
    filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 128) || "file";
  const key = `attachments/${mailbox.id}/${emailId}/${attachmentId}/${safeName}`;

  await c.env.CDN.put(key, body, {
    httpMetadata: { contentType },
  });

  return ok(c, {
    attachmentId,
    key,
    url: getCdnPublicUrl(key, c.env.MAIL_DOMAIN),
    bucket: WORKER_CONFIG.storage.cdnBucket,
    size: body.byteLength,
  });
});

userAttachment.post("/api", async (c) => {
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

  const emailRepo = createEmailRepo(db);
  const attachmentRepo = createAttachmentRepo(db);

  switch (body.action) {
    case "upload-url": {
      if (
        typeof body.filename !== "string" ||
        !body.filename.trim() ||
        typeof body.contentType !== "string" ||
        !body.contentType.trim() ||
        typeof body.contentLength !== "number"
      ) {
        return fail(
          c,
          "filename, contentType, and contentLength are required",
          400,
        );
      }

      const config = getR2PresignConfig(c.env);
      if (!config) {
        return fail(c, "R2 presigning is not configured", 503);
      }

      const emailId =
        typeof body.emailId === "string" && body.emailId
          ? body.emailId
          : "draft";
      const attachmentId = crypto.randomUUID();

      try {
        const presigned = await createCdnAttachmentUploadUrl(config, {
          mailboxId: mailbox.id,
          emailId,
          attachmentId,
          filename: body.filename.trim(),
          contentType: body.contentType.trim(),
          contentLength: body.contentLength,
        });

        return ok(c, {
          attachmentId,
          uploadUrl: presigned.url,
          key: presigned.key,
          bucket: presigned.bucket,
          expiresAt: presigned.expiresAt,
        });
      } catch (err) {
        if (err instanceof RangeError) {
          return fail(c, err.message, 400);
        }
        throw err;
      }
    }

    case "confirm": {
      if (
        typeof body.emailId !== "string" ||
        !body.emailId ||
        typeof body.key !== "string" ||
        !body.key ||
        typeof body.filename !== "string" ||
        !body.filename ||
        typeof body.contentType !== "string" ||
        !body.contentType ||
        typeof body.size !== "number"
      ) {
        return fail(
          c,
          "emailId, key, filename, contentType, and size are required",
          400,
        );
      }

      const email = await emailRepo.findByIdAndMailbox(
        body.emailId,
        mailbox.id,
      );
      if (!email) {
        return fail(c, "Email not found", 404);
      }

      const attachment = await attachmentRepo.create({
        ...(typeof body.attachmentId === "string" && body.attachmentId
          ? { id: body.attachmentId }
          : {}),
        email: {
          connect: { id_mailboxId: { id: email.id, mailboxId: mailbox.id } },
        },
        filename: body.filename,
        contentType: body.contentType,
        size: body.size,
        storageKey: body.key,
        checksum:
          typeof body.checksum === "string" ? body.checksum : undefined,
        contentId:
          typeof body.contentId === "string" ? body.contentId : undefined,
        disposition:
          (body.disposition as AttachmentDisposition | undefined) ??
          "ATTACHMENT",
      });

      await Promise.all([
        emailRepo.update(email.id, { hasAttachments: true }),
        createMailboxRepo(db).incrementStorageUsed(mailbox.id, body.size),
      ]);

      return ok(c, { attachment }, 201);
    }

    case "delete": {
      if (typeof body.attachmentId !== "string" || !body.attachmentId) {
        return fail(c, "attachmentId is required", 400);
      }

      const attachment = await attachmentRepo.findById(body.attachmentId);
      if (!attachment) {
        return fail(c, "Attachment not found", 404);
      }

      const email = await emailRepo.findByIdAndMailbox(
        attachment.emailId,
        mailbox.id,
      );
      if (!email) {
        return fail(c, "Forbidden", 403);
      }

      await c.env.CDN.delete(attachment.storageKey);
      await attachmentRepo.delete(attachment.id);
      await createMailboxRepo(db).decrementStorageUsed(
        mailbox.id,
        attachment.size,
      );

      return ok(c, { deleted: true, attachmentId: attachment.id });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userAttachment;
