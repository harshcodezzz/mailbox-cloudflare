import { EmailMessage } from "cloudflare:email";
import { WORKER_CONFIG } from "../config";
import { defineAutoHandler } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isAutomatedSender(address: string): boolean {
  const lower = address.toLowerCase();
  return (
    lower.startsWith("support@") ||
    lower.startsWith("noreply@") ||
    lower.startsWith("no-reply@") ||
    lower.startsWith("mailer-daemon@") ||
    lower.startsWith("postmaster@")
  );
}

function buildSupportAutoReplyHtml(params: {
  subject: string;
  domain: string;
  fromEmail: string;
}): string {
  const safeSubject = escapeHtml(params.subject || "your inquiry");
  const safeDomain = escapeHtml(params.domain);
  const safeFromEmail = escapeHtml(params.fromEmail);
  const logoUrl = params.domain
    ? `https://webmail.${safeDomain}/support-logo.png`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Thanks for reaching out</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#09090b;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f4f5;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:32px 32px 24px 32px;text-align:center;border-bottom:1px solid #f4f4f5;">
              ${
                logoUrl
                  ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 16px auto;">
                <tr>
                  <td align="center" valign="middle" style="width:48px;height:48px;border-radius:12px;background-color:#18181b;border:1px solid #27272a;">
                    <img src="${logoUrl}" alt="Support" width="48" height="48" style="display:block;border-radius:12px;border:0;" />
                  </td>
                </tr>
              </table>`
                  : ""
              }
              <h1 style="margin:0;font-size:20px;font-weight:600;letter-spacing:-0.02em;color:#09090b;">
                Thanks for reaching out${safeDomain ? ` on ${safeDomain}` : ""}
              </h1>
              <p style="margin:8px 0 0 0;font-size:13px;color:#71717a;">
                Re: ${safeSubject}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px;">
              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#27272a;">
                We have received your message at <strong>${safeFromEmail}</strong> and our team will review it shortly.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px;background-color:#fafafa;border-top:1px solid #f4f4f5;text-align:center;">
              <p style="margin:0;font-size:12px;color:#a1a1aa;">
                Support${safeDomain ? ` · ${safeDomain}` : ""}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildSupportAutoReplyMime(params: {
  fromEmail: string;
  toEmail: string;
  subject: string;
  inReplyTo?: string;
  domain: string;
}): string {
  const boundary = `alt_${crypto.randomUUID().replace(/-/g, "")}`;
  const replySubject = params.subject.toLowerCase().startsWith("re:")
    ? params.subject
    : `Re: ${params.subject || "Support Inquiry"}`;
  const domain = params.domain || params.fromEmail.split("@")[1] || "localhost";
  const replyMessageId = `<${crypto.randomUUID()}@${WORKER_CONFIG.support.localPart}.${domain}>`;

  const plainText = [
    `Thanks for reaching out to us${params.domain ? ` on ${params.domain}` : ""}!`,
    "",
    `We have received your message at ${params.fromEmail} and our team will get back to you shortly.`,
    "",
  ].join("\r\n");

  const html = buildSupportAutoReplyHtml({
    subject: params.subject,
    domain: params.domain,
    fromEmail: params.fromEmail,
  });

  return [
    `From: "Support" <${params.fromEmail}>`,
    `To: ${params.toEmail}`,
    `Subject: ${replySubject.replace(/[\r\n]+/g, " ")}`,
    `Message-ID: ${replyMessageId}`,
    ...(params.inReplyTo
      ? [
          `In-Reply-To: ${params.inReplyTo}`,
          `References: ${params.inReplyTo}`,
        ]
      : []),
    `Date: ${new Date().toUTCString()}`,
    "Auto-Submitted: auto-replied",
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    plainText,
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    html,
    `--${boundary}--`,
  ].join("\r\n");
}

export const supportAutoHandler = defineAutoHandler(
  WORKER_CONFIG.support.localPart,
  async (env, event) => {
    if (isAutomatedSender(event.fromAddress)) {
      return;
    }

    const supportEmail = `${WORKER_CONFIG.support.localPart}@${event.domain}`;
    await env.EMAIL.send(
      new EmailMessage(
        supportEmail,
        event.fromAddress,
        buildSupportAutoReplyMime({
          fromEmail: supportEmail,
          toEmail: event.fromAddress,
          subject: event.subject,
          inReplyTo: event.messageId,
          domain: event.domain,
        }),
      ),
    ).catch((err) => {
      console.error("Failed to send support auto-reply", {
        error: err instanceof Error ? err.message : "Unknown error",
      });
    });
  },
);
