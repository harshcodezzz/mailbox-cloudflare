# Setup Guide

This guide covers how to configure and initialize **Mailbox**, what values are required, and why each one is needed.

---

## 1. Install Dependencies

```bash
npm install
```

---

## 2. Configure `wrangler.json`

Update [wrangler.json](../wrangler.json) with your Cloudflare resource IDs and variables:

### Bindings

| Setting                                         | Required Value                            | Why It Is Required                                                                                                                                                                           |
| ----------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `d1_databases[0].database_name` & `database_id` | Your Cloudflare D1 database name and UUID | Prisma (`@prisma/adapter-d1`) stores all relational data here—users, sessions, mailboxes, aliases (`MailAddress`), folders, emails, threads, attachments, filters, contacts, and audit logs. |
| `kv_namespaces[0].id`                           | Your Cloudflare KV namespace ID           | Stores active session lookups (`session:<hash>`), pending TOTP MFA challenges (`mfa:<token>`), login rate-limit counters, and account recovery OTPs for fast edge reads.                     |
| `r2_buckets` (`MAILBOX_STORE`)                  | R2 bucket for raw/parsed mail             | Stores raw RFC822 email payloads as well as parsed HTML and plain-text bodies so large email content is kept out of D1.                                                                      |
| `r2_buckets` (`CDN`)                            | R2 bucket for attachments                 | Stores email attachments uploaded and served via presigned URLs.                                                                                                                             |
| `send_email` (`EMAIL`)                          | Cloudflare Email Sending binding          | Required for `env.EMAIL.send(...)` to dispatch user-composed emails, account recovery OTPs, welcome emails, and support auto-replies.                                                        |

### Public Variables (`vars`)

| Variable      | Required Value                          | Why It Is Required                                                                                                                                             |
| ------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAIL_DOMAIN` | Your custom domain (e.g. `example.com`) | Used to construct system sender addresses (`noreply@<MAIL_DOMAIN>`, `support@<MAIL_DOMAIN>`), build attachment CDN URLs, and display domain context in the UI. |
| `BRAND_NAME`  | Your app name (e.g. `Mailbox`)          | Displayed in the browser title, `/api/v1/health/api`, and transactional emails. Defaults to `"Mailbox"` if omitted.                                            |

---

## 3. Configure Environment & Secrets

For local development, copy `.env.example` to `.env` (or `.dev.vars.example` to `.dev.vars`) and fill in your values:

```bash
cp .env.example .env
```

For production, set each secret in Cloudflare Workers:

```bash
npx wrangler secret put R2_ACCOUNT_ID
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
npx wrangler secret put TURNSTILE_SECRET
```

| Secret                 | Required Value                  | Why It Is Required                                                                                                                                                                                                           |
| ---------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `R2_ACCOUNT_ID`        | Your Cloudflare Account ID      | Needed to construct the S3-compatible R2 endpoint when signing presigned attachment URLs in `src/worker/utils/s3.ts`.                                                                                                        |
| `R2_ACCESS_KEY_ID`     | R2 S3 API Access Key ID         | Authenticates presigned `PUT`/`GET` URLs for uploading and serving attachments from the `CDN` bucket.                                                                                                                        |
| `R2_SECRET_ACCESS_KEY` | R2 S3 API Secret Access Key     | Signs presigned `PUT`/`GET` requests for the `CDN` bucket.                                                                                                                                                                   |
| `TURNSTILE_SECRET`     | Cloudflare Turnstile secret key | Verifies Turnstile CAPTCHA tokens server-side (`src/worker/utils/turnstile.ts`) on login and account recovery. Set `TURNSTILE_SITE_KEY` in your frontend build environment to match your Turnstile widget. |

If you change bindings in `wrangler.json`, regenerate Worker types:

```bash
npm run cf-typegen
```

---

## 4. Apply D1 Database Migrations

Apply the Prisma SQL migrations to D1 before running or deploying:

```bash
# Local D1
npm run d1:migrate:local

# Remote (production) D1
npm run d1:migrate:remote
```

**Why it is required:** Creates all tables, enums, and indexes defined in `prisma/schema.prisma` inside D1.

---

## 5. Bootstrap Admin & Auto-Reply Addresses

### Create an Admin User

```bash
# Local D1
node scripts/createAdmin.ts

# Remote D1
node scripts/createAdmin.ts --remote
```

**Why it is required:** Mailbox has no public sign-up flow. This creates an initial `SUPER_ADMIN` account with a generated password so you can log in and manage users, mailboxes, and aliases from `/admin`.

### Provision Auto-Reply Addresses

```bash
# Local D1
node scripts/automailer.ts

# Remote D1
node scripts/automailer.ts --remote
```

**Why it is required:** `handleInboundEmail` (`src/worker/inbound.ts`) rejects incoming mail unless the recipient exists as an active `MailAddress` in D1. This script scans `src/worker/auto/` and ensures each auto-handler address (such as `support`) is registered in D1.

---

## 6. Configure Cloudflare Email Routing (Production)

In the Cloudflare Dashboard for your `MAIL_DOMAIN`, route incoming emails (e.g., catch-all or specific addresses) to your deployed Worker so Cloudflare invokes the `email` handler (`handleInboundEmail`).

---

## 7. Run Locally & Deploy

```bash
# Start local development server
npm run dev

# Build and deploy to Cloudflare Workers
npm run build && npm run deploy
```
