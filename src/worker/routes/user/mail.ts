import { EmailMessage } from "cloudflare:email";
import { Hono } from "hono";
import type {
  AttachmentDisposition,
  FolderType,
  RecipientType,
} from "../../../generated/prisma/client";
import { WORKER_CONFIG } from "../../config";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import {
  createEmailRepo,
  createFolderRepo,
  createMailboxRepo,
} from "../../repo";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { runAutoHandlers } from "../../auto";
import {
  deleteMailObjects,
  getCdnBaseUrl,
  getCdnPublicUrl,
  getMailObject,
  inboundMailKey,
  outboundMailKey,
  putOutboundMail,
} from "../../utils/s3";
import { assertMailboxAccess, parsePagination } from "./helpers";

interface OutboundAttachmentPart {
  key: string;
  filename: string;
  contentType: string;
  disposition: AttachmentDisposition;
  contentId?: string;
  checksum?: string;
  size: number;
  bytes: Uint8Array;
}

function encodeBase64Lines(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const b64 = btoa(binary);
  return b64.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");
}

function buildBodySection(text?: string, html?: string): {
  contentType: string;
  body: string;
} {
  if (text && html) {
    const altBoundary = `alt_${crypto.randomUUID().replace(/-/g, "")}`;
    return {
      contentType: `multipart/alternative; boundary="${altBoundary}"`,
      body: [
        `--${altBoundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: 8bit",
        "",
        text,
        `--${altBoundary}`,
        'Content-Type: text/html; charset="UTF-8"',
        "Content-Transfer-Encoding: 8bit",
        "",
        html,
        `--${altBoundary}--`,
      ].join("\r\n"),
    };
  }

  if (html) {
    return {
      contentType: 'text/html; charset="UTF-8"',
      body: html,
    };
  }

  return {
    contentType: 'text/plain; charset="UTF-8"',
    body: text ?? "",
  };
}

function buildRawMimeMessage(params: {
  from: string;
  fromName?: string | null;
  to: string[];
  cc?: string[];
  replyTo?: string[];
  subject: string;
  messageId: string;
  inReplyTo?: string;
  text?: string;
  html?: string;
  attachments?: OutboundAttachmentPart[];
}): string {
  const fromHeader = params.fromName
    ? `"${params.fromName.replace(/"/g, "")}" <${params.from}>`
    : params.from;
  const headers = [
    `From: ${fromHeader}`,
    `To: ${params.to.join(", ")}`,
    ...(params.cc && params.cc.length > 0 ? [`Cc: ${params.cc.join(", ")}`] : []),
    ...(params.replyTo && params.replyTo.length > 0
      ? [`Reply-To: ${params.replyTo.join(", ")}`]
      : []),
    `Subject: ${sanitizeHeaderValue(params.subject)}`,
    `Message-ID: ${params.messageId}`,
    ...(params.inReplyTo
      ? [`In-Reply-To: ${sanitizeHeaderValue(params.inReplyTo)}`]
      : []),
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
  ];

  const bodySection = buildBodySection(params.text, params.html);
  const attachments = params.attachments ?? [];

  if (attachments.length === 0) {
    headers.push(`Content-Type: ${bodySection.contentType}`);
    return `${headers.join("\r\n")}\r\n\r\n${bodySection.body}`;
  }

  const inlineParts = attachments.filter((a) => a.disposition === "INLINE");
  const fileParts = attachments.filter((a) => a.disposition !== "INLINE");

  const renderAttachmentPart = (att: OutboundAttachmentPart) => {
    const safeName = sanitizeHeaderValue(att.filename).replace(/"/g, "");
    const disp = att.disposition === "INLINE" ? "inline" : "attachment";
    return [
      `Content-Type: ${sanitizeHeaderValue(att.contentType)}; name="${safeName}"`,
      `Content-Disposition: ${disp}; filename="${safeName}"`,
      ...(att.contentId
        ? [`Content-ID: <${sanitizeHeaderValue(att.contentId)}>`]
        : []),
      "Content-Transfer-Encoding: base64",
      "",
      encodeBase64Lines(att.bytes),
    ].join("\r\n");
  };

  let contentSection = bodySection;

  if (inlineParts.length > 0) {
    const relBoundary = `rel_${crypto.randomUUID().replace(/-/g, "")}`;
    const relBody = [
      `--${relBoundary}`,
      `Content-Type: ${bodySection.contentType}`,
      "",
      bodySection.body,
      ...inlineParts.flatMap((att) => [
        `--${relBoundary}`,
        renderAttachmentPart(att),
      ]),
      `--${relBoundary}--`,
    ].join("\r\n");
    contentSection = {
      contentType: `multipart/related; boundary="${relBoundary}"`,
      body: relBody,
    };
  }

  if (fileParts.length === 0) {
    headers.push(`Content-Type: ${contentSection.contentType}`);
    return `${headers.join("\r\n")}\r\n\r\n${contentSection.body}`;
  }

  const mixedBoundary = `mix_${crypto.randomUUID().replace(/-/g, "")}`;
  headers.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`);
  const mixedBody = [
    `--${mixedBoundary}`,
    `Content-Type: ${contentSection.contentType}`,
    "",
    contentSection.body,
    ...fileParts.flatMap((att) => [
      `--${mixedBoundary}`,
      renderAttachmentPart(att),
    ]),
    `--${mixedBoundary}--`,
  ].join("\r\n");

  return `${headers.join("\r\n")}\r\n\r\n${mixedBody}`;
}

/**
 * User Mail Router (Inbox, Folder Listing, Read, Move, Mark, Delete, Send).
 * Endpoint: /api/v1/user/mail/api
 *
 * GET /api?action=inbox|list|get&mailboxId=...
 * POST /api { action: "send" | "move" | "mark" | "delete", mailboxId, ... }
 */
const userMail = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

userMail.use("/api", requireAuth(), role["USER"]);

userMail.get("/api", async (c) => {
  const mailboxId = c.req.query("mailboxId");
  if (!mailboxId) {
    return fail(c, "mailboxId is required", 400);
  }

  const db = createPrismaClient(c.env.DB);
  const auth = c.get("auth");
  const mailbox = await assertMailboxAccess(db, mailboxId, auth.userId);
  if (!mailbox) {
    return fail(c, "Forbidden", 403);
  }

  const action = c.req.query("action") ?? "inbox";
  const emailRepo = createEmailRepo(db);
  const folderRepo = createFolderRepo(db);

  switch (action) {
    case "inbox":
    case "list": {
      const { skip, take } = parsePagination(
        c.req.query("skip"),
        c.req.query("take"),
      );
      const unreadOnly = c.req.query("unreadOnly") === "true";
      const folderId = c.req.query("folderId");
      const folderType = (c.req.query("folderType") as FolderType | undefined) ?? "INBOX";

      let targetFolderId = folderId;
      if (targetFolderId) {
        const folder = await folderRepo.findByIdAndMailbox(
          targetFolderId,
          mailbox.id,
        );
        if (!folder) return fail(c, "Folder not found", 404);
      } else {
        const folder = await folderRepo.findByType(mailbox.id, folderType);
        if (!folder) return ok(c, { emails: [], skip, take });
        targetFolderId = folder.id;
      }

      const emails = await emailRepo.findByFolder(mailbox.id, targetFolderId, {
        skip,
        take,
        unreadOnly,
      });

      return ok(c, { emails, folderId: targetFolderId, skip, take });
    }

    case "starred": {
      const { skip, take } = parsePagination(
        c.req.query("skip"),
        c.req.query("take"),
      );

      const emails = await db.email.findMany({
        where: {
          mailboxId: mailbox.id,
          isStarred: true,
          deletedAt: null,
        },
        skip,
        take,
        orderBy: { sortAt: "desc" },
      });

      return ok(c, { emails, skip, take });
    }

    case "get": {
      const emailId = c.req.query("emailId");
      if (!emailId) return fail(c, "emailId is required", 400);

      const email = await emailRepo.findByIdWithDetails(emailId, mailbox.id);
      if (!email || email.deletedAt) {
        return fail(c, "Email not found", 404);
      }

      const [htmlObj, textObj] = await Promise.all([
        email.htmlKey ? getMailObject(c.env.MAILBOX_STORE, email.htmlKey) : null,
        email.textKey ? getMailObject(c.env.MAILBOX_STORE, email.textKey) : null,
        ...(!email.isRead
          ? [emailRepo.update(email.id, { isRead: true })]
          : []),
      ]);

      const [html, text] = await Promise.all([
        htmlObj ? htmlObj.text() : null,
        textObj ? textObj.text() : null,
      ]);

      const emailWithAttachmentUrls = {
        ...email,
        isRead: true,
        attachments: email.attachments.map((att) => ({
          ...att,
          downloadUrl: getCdnPublicUrl(att.storageKey, c.env.MAIL_DOMAIN),
        })),
      };

      return ok(c, {
        email: emailWithAttachmentUrls,
        body: { html, text },
      });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

userMail.post("/api", async (c) => {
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
  const folderRepo = createFolderRepo(db);

  switch (body.action) {
    case "send": {
      const toList = Array.isArray(body.to)
        ? body.to.filter((v): v is string => typeof v === "string" && v.trim() !== "")
        : [];
      const ccList = Array.isArray(body.cc)
        ? body.cc.filter((v): v is string => typeof v === "string" && v.trim() !== "")
        : [];
      const bccList = Array.isArray(body.bcc)
        ? body.bcc.filter((v): v is string => typeof v === "string" && v.trim() !== "")
        : [];
      const replyToList = Array.isArray(body.replyTo)
        ? body.replyTo.filter((v): v is string => typeof v === "string" && v.trim() !== "")
        : typeof body.replyTo === "string" && body.replyTo.trim()
          ? [body.replyTo.trim()]
          : [];

      if (toList.length === 0) {
        return fail(c, "At least one recipient in 'to' is required", 400);
      }

      const subject = typeof body.subject === "string" ? body.subject : "";
      let textBody = typeof body.text === "string" ? body.text : undefined;
      let htmlBody = typeof body.html === "string" ? body.html : undefined;
      if (!textBody && !htmlBody) {
        return fail(c, "text or html body is required", 400);
      }

      if (mailbox.signature && body.includeSignature !== false) {
        if (textBody !== undefined) {
          textBody = `${textBody}\n\n--\n${mailbox.signature}`;
        }
        if (htmlBody !== undefined) {
          htmlBody = `${htmlBody}<br><br>--<br>${escapeHtml(mailbox.signature)}`;
        }
      }

      const rawAttachments = Array.isArray(body.attachments)
        ? body.attachments
        : [];
      const attachmentParts: OutboundAttachmentPart[] = [];

      const cdnBase = getCdnBaseUrl(c.env.MAIL_DOMAIN);
      const cdnPrefix = cdnBase ? `${cdnBase}/` : "";

      for (const item of rawAttachments) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const key =
          typeof rec.key === "string" && rec.key
            ? rec.key.replace(/^\/+/, "")
            : cdnPrefix &&
                typeof rec.url === "string" &&
                rec.url.startsWith(cdnPrefix)
              ? rec.url.slice(cdnPrefix.length)
              : "";
        if (
          !key ||
          typeof rec.filename !== "string" ||
          !rec.filename ||
          typeof rec.contentType !== "string" ||
          !rec.contentType
        ) {
          return fail(
            c,
            "Each attachment requires key (or CDN url), filename, and contentType",
            400,
          );
        }

        let bytes: Uint8Array | null = null;
        const obj = await c.env.CDN.get(key);
        if (obj) {
          bytes = new Uint8Array(await obj.arrayBuffer());
        } else if (cdnBase) {
          const cdnResponse = await fetch(
            getCdnPublicUrl(key, c.env.MAIL_DOMAIN),
          ).catch(() => null);
          if (cdnResponse?.ok) {
            bytes = new Uint8Array(await cdnResponse.arrayBuffer());
          }
        }
        if (!bytes) {
          return fail(c, `Attachment not found in CDN: ${key}`, 404);
        }

        attachmentParts.push({
          key,
          filename: rec.filename,
          contentType: rec.contentType,
          disposition:
            rec.disposition === "INLINE" ? "INLINE" : "ATTACHMENT",
          contentId:
            typeof rec.contentId === "string" ? rec.contentId : undefined,
          checksum:
            typeof rec.checksum === "string" ? rec.checksum : undefined,
          size: bytes.byteLength,
          bytes,
        });
      }

      const fromAddressId =
        typeof body.fromAddressId === "string" ? body.fromAddressId : undefined;
      const senderAddress = await db.mailAddress.findFirst({
        where: {
          mailboxId: mailbox.id,
          isActive: true,
          canSend: true,
          ...(fromAddressId ? { id: fromAddressId } : { isPrimary: true }),
        },
      });
      if (!senderAddress) {
        return fail(c, "No active send-enabled address found for mailbox", 400);
      }

      let sentFolder = await folderRepo.findByType(mailbox.id, "SENT");
      if (!sentFolder) {
        sentFolder = await folderRepo.create({
          mailbox: { connect: { id: mailbox.id } },
          name: "Sent",
          type: "SENT",
        });
      }

      const domain = c.env.MAIL_DOMAIN;
      const fromEmail = `${senderAddress.localPart}@${domain}`;
      const emailId = crypto.randomUUID();
      const messageId = `<${emailId}@${domain}>`;

      const htmlKey = htmlBody
        ? outboundMailKey(mailbox.id, emailId, "html")
        : undefined;
      const textKey = textBody
        ? outboundMailKey(mailbox.id, emailId, "text")
        : undefined;
      const rawKey = outboundMailKey(mailbox.id, emailId, "raw");

      const rawMime = buildRawMimeMessage({
        from: fromEmail,
        fromName: mailbox.displayName,
        to: toList,
        cc: ccList,
        replyTo: replyToList,
        subject,
        messageId,
        inReplyTo:
          typeof body.inReplyTo === "string" ? body.inReplyTo : undefined,
        text: textBody,
        html: htmlBody,
        attachments: attachmentParts,
      });

      await Promise.all([
        putOutboundMail(c.env.MAILBOX_STORE, rawKey, rawMime, "message/rfc822"),
        ...(htmlKey && htmlBody
          ? [putOutboundMail(c.env.MAILBOX_STORE, htmlKey, htmlBody, "text/html")]
          : []),
        ...(textKey && textBody
          ? [putOutboundMail(c.env.MAILBOX_STORE, textKey, textBody, "text/plain")]
          : []),
      ]);

      const recipientsData: Array<{
        type: RecipientType;
        address: string;
      }> = [
        ...toList.map((address) => ({ type: "TO" as const, address })),
        ...ccList.map((address) => ({ type: "CC" as const, address })),
        ...bccList.map((address) => ({ type: "BCC" as const, address })),
        ...replyToList.map((address) => ({
          type: "REPLY_TO" as const,
          address,
        })),
      ];

      const allRecipients = [...toList, ...ccList, ...bccList];
      const snippet = (textBody ?? htmlBody ?? "").slice(
        0,
        WORKER_CONFIG.mail.snippetLength,
      );
      const byteSize = new TextEncoder().encode(rawMime).byteLength;

      const email = await db.email.create({
        data: {
          id: emailId,
          mailbox: { connect: { id: mailbox.id } },
          folder: {
            connect: {
              id_mailboxId: { id: sentFolder.id, mailboxId: mailbox.id },
            },
          },
          direction: "OUTBOUND",
          messageId,
          inReplyTo:
            typeof body.inReplyTo === "string" ? body.inReplyTo : undefined,
          fromAddress: fromEmail,
          fromName: mailbox.displayName,
          subject,
          snippet,
          rawKey,
          htmlKey,
          textKey,
          size: byteSize,
          hasAttachments: attachmentParts.length > 0,
          isRead: true,
          sentAt: new Date(),
        },
      });

      const outbound = await db.outbound.create({
        data: {
          email: { connect: { id: email.id } },
          idempotencyKey: emailId,
          status: "QUEUED",
          provider: "cloudflare-email",
        },
      });

      const totalAttachmentBytes = attachmentParts.reduce(
        (sum, a) => sum + a.size,
        0,
      );

      await Promise.all([
        db.recipient.createMany({
          data: recipientsData.map((r) => ({ ...r, emailId: email.id })),
        }),
        db.outboundDelivery.createMany({
          data: allRecipients.map((recipient) => ({
            outboundId: outbound.id,
            recipient,
            status: "QUEUED",
          })),
        }),
        ...(attachmentParts.length > 0
          ? [
              db.attachment.createMany({
                data: attachmentParts.map((att) => ({
                  emailId: email.id,
                  filename: att.filename,
                  contentType: att.contentType,
                  size: att.size,
                  storageKey: att.key,
                  checksum: att.checksum,
                  contentId: att.contentId,
                  disposition: att.disposition,
                })),
              }),
              createMailboxRepo(db).incrementStorageUsed(
                mailbox.id,
                totalAttachmentBytes,
              ),
            ]
          : []),
      ]);

      const normalizedDomain = domain.toLowerCase();
      const internalRecipients: string[] = [];
      const externalRecipients: string[] = [];

      for (const recipient of allRecipients) {
        const atIndex = recipient.lastIndexOf("@");
        const recipientDomain =
          atIndex !== -1 ? recipient.slice(atIndex + 1).toLowerCase() : "";
        if (recipientDomain === normalizedDomain) {
          internalRecipients.push(recipient);
        } else {
          externalRecipients.push(recipient);
        }
      }

      let sendStatus: "SENT" | "DELIVERED" | "FAILED" =
        externalRecipients.length === 0 ? "DELIVERED" : "SENT";
      let sendError: string | undefined;

      for (const recipient of internalRecipients) {
        const localPart = recipient
          .slice(0, recipient.lastIndexOf("@"))
          .toLowerCase();
        const targetAddr = await db.mailAddress.findUnique({
          where: { localPart },
          include: { mailbox: { select: { id: true, isActive: true } } },
        });

        if (!targetAddr || !targetAddr.isActive || !targetAddr.mailbox.isActive) {
          await db.outboundDelivery.update({
            where: {
              outboundId_recipient: {
                outboundId: outbound.id,
                recipient,
              },
            },
            data: {
              status: "BOUNCED",
              bouncedAt: new Date(),
              response: "Local mailbox not found or inactive",
            },
          });
          continue;
        }

        const targetMailboxId = targetAddr.mailbox.id;
        let inboxFolder = await folderRepo.findByType(targetMailboxId, "INBOX");
        if (!inboxFolder) {
          inboxFolder = await folderRepo.create({
            mailbox: { connect: { id: targetMailboxId } },
            name: "Inbox",
            type: "INBOX",
          });
        }

        const rxEmailId = crypto.randomUUID();
        const rxRawKey = inboundMailKey(targetMailboxId, rxEmailId, "raw");
        const rxHtmlKey = htmlBody
          ? inboundMailKey(targetMailboxId, rxEmailId, "html")
          : undefined;
        const rxTextKey = textBody
          ? inboundMailKey(targetMailboxId, rxEmailId, "text")
          : undefined;

        await Promise.all([
          putOutboundMail(
            c.env.MAILBOX_STORE,
            rxRawKey,
            rawMime,
            "message/rfc822",
          ),
          ...(rxHtmlKey && htmlBody
            ? [
                putOutboundMail(
                  c.env.MAILBOX_STORE,
                  rxHtmlKey,
                  htmlBody,
                  "text/html",
                ),
              ]
            : []),
          ...(rxTextKey && textBody
            ? [
                putOutboundMail(
                  c.env.MAILBOX_STORE,
                  rxTextKey,
                  textBody,
                  "text/plain",
                ),
              ]
            : []),
        ]);

        await db.email.create({
          data: {
            id: rxEmailId,
            mailbox: { connect: { id: targetMailboxId } },
            folder: {
              connect: {
                id_mailboxId: {
                  id: inboxFolder.id,
                  mailboxId: targetMailboxId,
                },
              },
            },
            direction: "INBOUND",
            messageId,
            inReplyTo:
              typeof body.inReplyTo === "string" ? body.inReplyTo : undefined,
            fromAddress: fromEmail,
            fromName: mailbox.displayName,
            subject,
            snippet,
            rawKey: rxRawKey,
            htmlKey: rxHtmlKey,
            textKey: rxTextKey,
            size: byteSize,
            hasAttachments: attachmentParts.length > 0,
            isRead: false,
            receivedAt: new Date(),
          },
        });

        const rxAttachmentRows = await Promise.all(
          attachmentParts.map(async (att) => {
            const rxKey = `attachments/${targetMailboxId}/${rxEmailId}/${crypto.randomUUID()}/${att.filename}`;
            await c.env.CDN.put(rxKey, att.bytes, {
              httpMetadata: { contentType: att.contentType },
            });
            return {
              emailId: rxEmailId,
              filename: att.filename,
              contentType: att.contentType,
              size: att.size,
              storageKey: rxKey,
              checksum: att.checksum,
              contentId: att.contentId,
              disposition: att.disposition,
            };
          }),
        );

        await Promise.all([
          db.recipient.createMany({
            data: recipientsData.map((r) => ({ ...r, emailId: rxEmailId })),
          }),
          ...(rxAttachmentRows.length > 0
            ? [
                db.attachment.createMany({ data: rxAttachmentRows }),
                createMailboxRepo(db).incrementStorageUsed(
                  targetMailboxId,
                  totalAttachmentBytes,
                ),
              ]
            : []),
          db.outboundDelivery.update({
            where: {
              outboundId_recipient: {
                outboundId: outbound.id,
                recipient,
              },
            },
            data: {
              status: "DELIVERED",
              deliveredAt: new Date(),
              response: "Internal local delivery",
            },
          }),
        ]);

        await runAutoHandlers(c.env, {
          fromAddress: fromEmail,
          fromName: mailbox.displayName,
          toLocalPart: localPart,
          toAddress: recipient.toLowerCase(),
          subject,
          snippet,
          messageId,
          domain,
        });
      }

      if (externalRecipients.length > 0) {
        try {
          await Promise.all(
            externalRecipients.map((to) =>
              c.env.EMAIL.send(new EmailMessage(fromEmail, to, rawMime)),
            ),
          );
        } catch (err) {
          sendStatus = "FAILED";
          sendError = err instanceof Error ? err.message : "Send failed";
        }
      }

      await db.outbound.update({
        where: { id: outbound.id },
        data: {
          status: sendStatus,
          submittedAt: new Date(),
          ...(sendStatus === "FAILED"
            ? { lastError: sendError }
            : { completedAt: new Date() }),
        },
      });

      if (sendStatus === "FAILED") {
        return fail(c, sendError ?? "Failed to send email", 502);
      }

      return ok(c, { emailId: email.id, messageId, status: sendStatus }, 201);
    }

    case "move": {
      if (
        typeof body.emailId !== "string" ||
        !body.emailId ||
        typeof body.folderId !== "string" ||
        !body.folderId
      ) {
        return fail(c, "emailId and folderId are required", 400);
      }

      const [existing, targetFolder, inboxFolder] = await Promise.all([
        emailRepo.findByIdAndMailbox(body.emailId, mailbox.id),
        folderRepo.findByIdAndMailbox(body.folderId, mailbox.id),
        folderRepo.findByType(mailbox.id, "INBOX"),
      ]);

      if (!existing) return fail(c, "Email not found", 404);
      if (!targetFolder) return fail(c, "Target folder not found", 404);
      if (existing.direction === "OUTBOUND") {
        return fail(c, "Sent emails cannot be moved", 400);
      }

      if (
        inboxFolder &&
        existing.folderId === inboxFolder.id &&
        targetFolder.id !== inboxFolder.id
      ) {
        const duplicate = await db.email.create({
          data: {
            mailbox: { connect: { id: mailbox.id } },
            folder: {
              connect: {
                id_mailboxId: { id: targetFolder.id, mailboxId: mailbox.id },
              },
            },
            direction: existing.direction,
            messageId: existing.messageId,
            inReplyTo: existing.inReplyTo,
            references: existing.references,
            fromAddress: existing.fromAddress,
            fromName: existing.fromName,
            subject: existing.subject,
            snippet: existing.snippet,
            rawKey: existing.rawKey,
            htmlKey: existing.htmlKey,
            textKey: existing.textKey,
            headersKey: existing.headersKey,
            size: existing.size,
            isRead: existing.isRead,
            isStarred: existing.isStarred,
            isImportant: existing.isImportant,
            receivedAt: existing.receivedAt,
            sortAt: existing.sortAt,
          },
        });
        return ok(c, { email: duplicate, keptInInbox: true });
      }

      const updated = await emailRepo.update(existing.id, {
        folder: {
          connect: {
            id_mailboxId: { id: targetFolder.id, mailboxId: mailbox.id },
          },
        },
      });
      return ok(c, { email: updated });
    }

    case "mark": {
      if (typeof body.emailId !== "string" || !body.emailId) {
        return fail(c, "emailId is required", 400);
      }

      const existing = await emailRepo.findByIdAndMailbox(
        body.emailId,
        mailbox.id,
      );
      if (!existing) return fail(c, "Email not found", 404);

      const updated = await emailRepo.update(existing.id, {
        ...(typeof body.isRead === "boolean" ? { isRead: body.isRead } : {}),
        ...(typeof body.isStarred === "boolean"
          ? { isStarred: body.isStarred }
          : {}),
        ...(typeof body.isImportant === "boolean"
          ? { isImportant: body.isImportant }
          : {}),
      });
      return ok(c, { email: updated });
    }

    case "delete": {
      if (typeof body.emailId !== "string" || !body.emailId) {
        return fail(c, "emailId is required", 400);
      }

      const existing = await emailRepo.findByIdAndMailbox(
        body.emailId,
        mailbox.id,
      );
      if (!existing) return fail(c, "Email not found", 404);

      if (body.permanent === true) {
        const keys = [
          existing.rawKey,
          existing.htmlKey,
          existing.textKey,
          existing.headersKey,
        ].filter((k): k is string => Boolean(k));

        await deleteMailObjects(c.env.MAILBOX_STORE, keys);
        await emailRepo.delete(existing.id);
        return ok(c, { deleted: true, permanent: true, emailId: existing.id });
      }

      await emailRepo.softDelete(existing.id);
      return ok(c, { deleted: true, permanent: false, emailId: existing.id });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default userMail;
