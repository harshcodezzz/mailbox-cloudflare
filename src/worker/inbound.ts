import PostalMime from "postal-mime";
import type {
  AttachmentDisposition,
  FolderType,
  RecipientType,
} from "../generated/prisma/client";
import { WORKER_CONFIG } from "./config";
import { createPrismaClient } from "./db";
import {
  createAllowedSenderRepo,
  createBlockedSenderRepo,
  createFolderRepo,
  createInboundRepo,
  createMailboxRepo,
} from "./repo";
import { runAutoHandlers } from "./auto";
import {
  inboundMailKey,
  MAX_UPLOAD_SIZE_BYTES,
  putOutboundMail,
} from "./utils/s3";

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeFilename(filename: string): string {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 128) || "file";
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function matchesSenderPattern(sender: string, pattern: string): boolean {
  const s = sender.toLowerCase();
  const p = pattern.toLowerCase().trim();
  if (!p) return false;
  if (p.startsWith("@")) return s.endsWith(p);
  return s === p;
}

function toBytes(content: string | ArrayBuffer | Uint8Array): Uint8Array {
  if (typeof content === "string") {
    return new TextEncoder().encode(content);
  }
  if (content instanceof ArrayBuffer) {
    return new Uint8Array(content);
  }
  return content;
}

export async function handleInboundEmail(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<void> {
  const toAddress = message.to.trim().toLowerCase();
  const atIndex = toAddress.lastIndexOf("@");
  if (atIndex <= 0) {
    message.setReject("Invalid recipient address");
    return;
  }

  const localPart = toAddress.slice(0, atIndex);
  const db = createPrismaClient(env.DB);

  const mailAddress = await db.mailAddress.findUnique({
    where: { localPart },
    include: { mailbox: { select: { id: true, isActive: true } } },
  });

  if (!mailAddress || !mailAddress.isActive || !mailAddress.mailbox.isActive) {
    message.setReject("Mailbox not found");
    return;
  }

  const mailboxId = mailAddress.mailbox.id;
  const rawBuffer = await new Response(message.raw).arrayBuffer();
  const rawHash = await sha256Hex(rawBuffer);
  const idempotencyKey = `${mailboxId}:${rawHash}`;

  const inboundRepo = createInboundRepo(db);
  const existingInbound =
    await inboundRepo.findByIdempotencyKey(idempotencyKey);
  if (existingInbound?.status === "COMPLETED") {
    return;
  }

  const emailId = crypto.randomUUID();
  const rawKey = inboundMailKey(mailboxId, emailId, "raw");

  const inboundRecord =
    existingInbound ??
    (await inboundRepo.create({
      mailbox: { connect: { id: mailboxId } },
      idempotencyKey,
      status: "PROCESSING",
      envelopeFrom: message.from,
      envelopeTo: message.to,
      rawKey,
      size: rawBuffer.byteLength,
      attempts: 1,
      lastAttemptAt: new Date(),
    }));

  try {
    const parsed = await PostalMime.parse(rawBuffer);
    const fromAddress = parsed.from?.address?.toLowerCase() ?? message.from;
    const fromName = parsed.from?.name || null;

    const [allowedSenders, blockedSenders] = await Promise.all([
      createAllowedSenderRepo(db).findByMailboxId(mailboxId),
      createBlockedSenderRepo(db).findByMailboxId(mailboxId),
    ]);

    const isAllowed = allowedSenders.some((a) =>
      matchesSenderPattern(fromAddress, a.pattern),
    );
    const isBlocked =
      !isAllowed &&
      blockedSenders.some((b) => matchesSenderPattern(fromAddress, b.pattern));

    const targetFolderType: FolderType = isBlocked ? "SPAM" : "INBOX";
    const folderRepo = createFolderRepo(db);
    let targetFolder = await folderRepo.findByType(mailboxId, targetFolderType);
    if (!targetFolder) {
      targetFolder = await folderRepo.create({
        mailbox: { connect: { id: mailboxId } },
        name: targetFolderType === "SPAM" ? "Spam" : "Inbox",
        type: targetFolderType,
      });
    }

    const htmlBody = parsed.html || undefined;
    const textBody =
      parsed.text || (htmlBody ? stripHtml(htmlBody) : undefined);

    const htmlKey = htmlBody
      ? inboundMailKey(mailboxId, emailId, "html")
      : undefined;
    const textKey = textBody
      ? inboundMailKey(mailboxId, emailId, "text")
      : undefined;

    await Promise.all([
      putOutboundMail(env.MAILBOX_STORE, rawKey, rawBuffer, "message/rfc822"),
      ...(htmlKey && htmlBody
        ? [putOutboundMail(env.MAILBOX_STORE, htmlKey, htmlBody, "text/html")]
        : []),
      ...(textKey && textBody
        ? [putOutboundMail(env.MAILBOX_STORE, textKey, textBody, "text/plain")]
        : []),
    ]);

    const uploadedAttachments: Array<{
      emailId: string;
      filename: string;
      contentType: string;
      size: number;
      storageKey: string;
      contentId?: string;
      disposition: AttachmentDisposition;
    }> = [];

    for (const att of parsed.attachments) {
      const bytes = toBytes(att.content);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_SIZE_BYTES) {
        continue;
      }
      const attachmentId = crypto.randomUUID();
      const filename = att.filename || "attachment";
      const storageKey = `attachments/${mailboxId}/${emailId}/${attachmentId}/${sanitizeFilename(filename)}`;

      await env.CDN.put(storageKey, bytes, {
        httpMetadata: {
          contentType: att.mimeType || "application/octet-stream",
        },
      });

      uploadedAttachments.push({
        emailId,
        filename,
        contentType: att.mimeType || "application/octet-stream",
        size: bytes.byteLength,
        storageKey,
        contentId: att.contentId || undefined,
        disposition: att.disposition === "inline" ? "INLINE" : "ATTACHMENT",
      });
    }

    const snippet = (textBody ?? "").slice(0, WORKER_CONFIG.mail.snippetLength);
    const now = new Date();
    const totalAttachmentBytes = uploadedAttachments.reduce(
      (sum, a) => sum + a.size,
      0,
    );

    await db.email.create({
      data: {
        id: emailId,
        mailbox: { connect: { id: mailboxId } },
        folder: {
          connect: {
            id_mailboxId: { id: targetFolder.id, mailboxId },
          },
        },
        direction: "INBOUND",
        messageId: parsed.messageId || undefined,
        inReplyTo: parsed.inReplyTo || undefined,
        references: Array.isArray(parsed.references)
          ? parsed.references.join(" ")
          : parsed.references || undefined,
        envelopeFrom: message.from,
        envelopeTo: message.to,
        fromAddress,
        fromName,
        subject: parsed.subject || "",
        snippet,
        rawKey,
        htmlKey,
        textKey,
        size: rawBuffer.byteLength,
        hasAttachments: uploadedAttachments.length > 0,
        isRead: false,
        receivedAt: now,
        sortAt: now,
      },
    });

    const recipientRows: Array<{
      emailId: string;
      type: RecipientType;
      address: string;
      name?: string;
    }> = [];

    const pushRecipients = (
      type: RecipientType,
      list?: Array<{ address?: string; name?: string }>,
    ) => {
      for (const item of list ?? []) {
        if (item.address) {
          recipientRows.push({
            emailId,
            type,
            address: item.address.toLowerCase(),
            name: item.name || undefined,
          });
        }
      }
    };

    pushRecipients("TO", parsed.to);
    pushRecipients("CC", parsed.cc);
    pushRecipients("BCC", parsed.bcc);
    pushRecipients("REPLY_TO", parsed.replyTo);

    await Promise.all([
      ...(recipientRows.length > 0
        ? [db.recipient.createMany({ data: recipientRows })]
        : []),
      ...(uploadedAttachments.length > 0
        ? [db.attachment.createMany({ data: uploadedAttachments })]
        : []),
      createMailboxRepo(db).incrementStorageUsed(
        mailboxId,
        rawBuffer.byteLength + totalAttachmentBytes,
      ),
      inboundRepo.update(inboundRecord.id, {
        status: "COMPLETED",
        email: { connect: { id: emailId } },
        processedAt: new Date(),
      }),
    ]);

    await runAutoHandlers(env, {
      fromAddress,
      fromName,
      toLocalPart: localPart,
      toAddress,
      subject: parsed.subject || "",
      snippet,
      messageId: parsed.messageId || undefined,
      domain: env.MAIL_DOMAIN,
    });
  } catch (err) {
    await inboundRepo
      .update(inboundRecord.id, {
        status: "FAILED",
        lastError: err instanceof Error ? err.message : "Inbound failed",
      })
      .catch(() => {});
    throw err;
  }
}
