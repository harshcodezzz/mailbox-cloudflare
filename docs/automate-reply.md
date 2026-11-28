# Mail Automation & Auto-Reply

Mailbox supports automated handlers for inbound emails in `src/worker/auto/`. After an incoming email is parsed, stored in R2/D1, and marked `COMPLETED`, `handleInboundEmail` (`src/worker/inbound.ts`) invokes `runAutoHandlers(env, event)`.

---

## How Routing Works

1. **Registration (`src/worker/auto/index.ts`)**:
   - Handlers are registered into an in-memory `Map` via `registerAutoHandler(entry)`.
   - Each handler is defined with `defineAutoHandler(email, handler)` from `src/worker/auto/types.ts`, which normalizes the target `email` key (trimmed and lowercased).
   - Keys can be either a **local part** (e.g., `"support"`) or a **full email address** (e.g., `"sales@example.com"`).

2. **Matching (`runAutoHandlers`)**:
   - Looks up `event.toAddress` (full address) first, then falls back to `event.toLocalPart` (local part).
   - If a handler is found, it executes `await fn(env, event)`.

3. **Event Payload (`AutoMailEvent`)**:
   - `fromAddress`: Sender email address
   - `fromName`: Optional sender display name
   - `toLocalPart`: Recipient local part (before `@`)
   - `toAddress`: Full recipient email address
   - `subject`: Email subject
   - `snippet`: Plain-text preview snippet
   - `messageId`: Optional `Message-ID` header for threading (`In-Reply-To` / `References`)
   - `domain`: `env.MAIL_DOMAIN`

---

## Built-in Support Auto-Reply (`src/worker/auto/support.ts`)

`supportAutoHandler` is registered for `WORKER_CONFIG.support.localPart` (`"support"` in `src/worker/config.ts`):

- **Loop Prevention**: `isAutomatedSender(event.fromAddress)` skips replies to addresses starting with `support@`, `noreply@`, `no-reply@`, `mailer-daemon@`, or `postmaster@`.
- **Reply Format**: Builds a `multipart/alternative` (`text/plain` and `text/html`) MIME message with `Auto-Submitted: auto-replied`, `In-Reply-To`, and `References` headers.
- **Delivery**: Sends the reply from `${WORKER_CONFIG.support.localPart}@${event.domain}` using `env.EMAIL.send(new EmailMessage(...))` via Cloudflare Email Sending (`cloudflare:email`).

---

## Adding a Custom Auto-Handler

1. Create a handler file in `src/worker/auto/` using `defineAutoHandler`:

```ts
import { EmailMessage } from "cloudflare:email";
import { defineAutoHandler } from "./types";

export const customAutoHandler = defineAutoHandler(
  "hello", // matches hello@<MAIL_DOMAIN>, or use a full address like "hello@example.com"
  async (env, event) => {
    const fromEmail = `hello@${event.domain}`;
    const raw = [
      `From: <${fromEmail}>`,
      `To: ${event.fromAddress}`,
      `Subject: Re: ${event.subject || "Hello"}`,
      "Auto-Submitted: auto-replied",
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      "Thanks for your message!",
    ].join("\r\n");

    await env.EMAIL.send(new EmailMessage(fromEmail, event.fromAddress, raw));
  },
);
```

2. Register it in `src/worker/auto/index.ts`:

```ts
import { customAutoHandler } from "./custom";

registerAutoHandler(customAutoHandler);
export const autoHandlers: AutoHandler[] = [supportAutoHandler, customAutoHandler];
```

3. Run `scripts/automailer.ts` to provision the handler's `MailAddress` in D1:

```bash
npx tsx scripts/automailer.ts
```
