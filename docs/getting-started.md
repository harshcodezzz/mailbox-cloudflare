# Getting Started

This guide explains how **Mailbox** works under the hood, what each Cloudflare Wrangler binding is used for, the purpose of each environment variable, and what `src/worker/config.ts` controls.

---

## How the Project Works

Mailbox is a full-stack application running on a single Cloudflare Worker (`src/worker/index.ts`) with two entrypoints:

1. **HTTP (`fetch`)**:
   - Serves the built React + Vite single-page application from `./dist/client` (`assets` in `wrangler.json`).
   - Exposes a Hono REST API under `/api/v1` (`src/worker/routes/index.ts`) for authentication, sessions, onboarding, account recovery, user mailbox operations (messages, threads, folders, labels, filters, contacts, attachments, settings), and admin management (users, mailboxes, aliases, analytics).

2. **Inbound Email (`email`)**:
   - Handled by `handleInboundEmail` in `src/worker/inbound.ts` via Cloudflare Email Routing.
   - Resolves the recipient `localPart` against `MailAddress` in D1, deduplicates deliveries using a `mailboxId:sha256` idempotency key, and parses the raw MIME message with `postal-mime`.
   - Evaluates allowed/blocked sender rules, stores the raw RFC822 message plus HTML/text bodies in `MAILBOX_STORE` (R2), stores attachments in `CDN` (R2), writes email/thread/recipient records to D1, and runs any matching auto-handlers in `src/worker/auto/` (such as `supportAutoHandler`).

3. **Outbound Email**:
   - Uses Cloudflare's `EMAIL` (`send_email`) binding to send user-composed messages, account recovery OTPs, welcome emails, and automated support replies.

---

## Wrangler Bindings (`wrangler.json`)

| Binding | Type | Purpose |
| --- | --- | --- |
| `DB` | D1 Database | Primary SQLite database accessed via Prisma ORM (`@prisma/adapter-d1`). Stores users, sessions, mailboxes, aliases (`MailAddress`), folders, threads, emails, recipients, attachments, labels, mail filters, contacts, allowed/blocked senders, inbound/outbound records, and audit logs. |
| `KV` | KV Namespace | Fast key-value store for active session tokens (`session:<hash>`), pending TOTP MFA challenges (`mfa:<token>`), login rate-limit counters, and account recovery OTPs. |
| `MAILBOX_STORE` | R2 Bucket | Private object storage for raw RFC822 email payloads as well as parsed HTML and plain-text message bodies. |
| `CDN` | R2 Bucket | Object storage for email attachments (uploaded and served via presigned URLs with CDN). |
| `EMAIL` | `send_email` | Cloudflare Email Sending binding used to dispatch outbound emails, recovery codes, welcome emails, and support auto-replies. |
| `assets` | Static Assets | Serves `./dist/client` with `single-page-application` fallback routing for the React frontend. |

---

## Environment Variables & Secrets

### Public Variables (`vars` in `wrangler.json`)

| Variable | Description |
| --- | --- |
| `MAIL_DOMAIN` | Primary domain for the mail server (e.g., `example.com`). Used to construct system sender addresses (`noreply@<MAIL_DOMAIN>`, `support@<MAIL_DOMAIN>`), resolve CDN attachment URLs, and display domain info in the UI. |
| `BRAND_NAME` | Application brand name shown in the UI title, `/api/v1/health/api`, and transactional emails. Defaults to `"Mailbox"` when unset. |

### Secrets (`src/worker/env.d.ts`)

| Secret | Description |
| --- | --- |
| `R2_ACCOUNT_ID` | Cloudflare account ID used to sign S3-compatible presigned URLs for R2 attachment uploads and downloads. |
| `R2_ACCESS_KEY_ID` | R2 S3 API access key ID used alongside `R2_ACCOUNT_ID` for presigned URLs. |
| `R2_SECRET_ACCESS_KEY` | R2 S3 API secret key used to sign presigned URLs in `src/worker/utils/s3.ts`. |
| `TURNSTILE_SECRET` | Cloudflare Turnstile secret key used on the backend (`src/worker/utils/turnstile.ts`) to verify CAPTCHA tokens during login and recovery. *(The matching frontend site key is configured via `TURNSTILE_SITE_KEY`.)* |

---

## Worker Configuration (`src/worker/config.ts`)

`WORKER_CONFIG` centralizes runtime constants and limits for the Worker:

- **`password`**: PBKDF2 hashing parameters (`pbkdf2Iterations`: `100_000`, `saltBytes`: `16`, `keyBits`: `256`) and password length rules (`minLength`: `8`, `generatedLength`: `20`).
- **`session`**: Session token size and format (`tokenBytes`: `32`, `rawTokenRegex`), KV key prefix (`"session:"`), cookie name (`"mail-session"`), and TTL bounds (`minTtlSeconds`: 60s, `defaultTtlSeconds`: 7 days, `maxTtlSeconds`: 30 days).
- **`auth`**: `stateChangingMethods` (`POST`, `PUT`, `PATCH`, `DELETE`) checked by auth middleware.
- **`rateLimit`**: Login brute-force protection thresholds (`loginIpMaxAttempts`: `20`, `loginAccountMaxAttempts`: `10`, `loginWindowSeconds`: 15 minutes, `minKvTtlSeconds`: `60`).
- **`storage`**: R2 bucket identifiers (`cdnBucket`: `"cdn"`, `mailboxBucket`: `"mailbox"`), presigned URL expiration (`defaultPresignTtlSeconds`: 900s, `maxPresignTtlSeconds`: 7 days), and `maxUploadSizeBytes` (50 MB).
- **`pagination`**: List endpoint bounds (`defaultLimit`: `50`, `maxLimit`: `200`).
- **`mail`**: `snippetLength` (`140` characters) used when generating message previews.
- **`analytics`**: `defaultDays` (`30`) for admin analytics queries.
- **`support`**: `localPart` (`"support"`) that triggers the support auto-reply handler.
