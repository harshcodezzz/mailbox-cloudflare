# Cloudflare Mailbox

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fharshcodezzz%2Fmailbox-cloudflare)

Cloudflare Mailbox turns a domain you control into a webmail service using Cloudflare Email Routing and Workers. It is not a generic email UI or an SMTP server: Cloudflare receives email for your domain, delivers it to this Worker, and the application stores, organizes, and displays those messages in a mailbox interface.

The project combines a React/Vite client with a Hono API, Prisma on D1, R2-backed message and attachment storage, KV-backed sessions and rate limiting, and Cloudflare Email Routing.

## How email flows through the application

```text
Your domain → Cloudflare Email Routing → Worker email handler
           → D1 (mail metadata) + R2 (message bodies/attachments) → web mailbox

Web mailbox → Worker → Cloudflare Email Sending → recipient
```

To receive mail, connect a domain to Cloudflare and create Email Routing rules that send its addresses to the deployed Worker. To send mail, authorize the sender addresses used by the Worker with Cloudflare Email Sending.

## What it includes

- Multi-user mailboxes, folders, labels, contacts, filters, and blocked/allowed senders
- Inbound email processing and outbound delivery through Workers Email
- R2 storage for message bodies and attachments
- D1 persistence through Prisma and KV-backed sessions, MFA challenges, and recovery tokens
- Administrator controls, account onboarding, password recovery, and TOTP
- Turnstile sign-in protection and browser-direct R2 uploads

## Deploy to Cloudflare

Select the button above to clone this public repository into your GitHub account and deploy it to your Cloudflare account. Cloudflare provisions the D1, KV, and R2 bindings declared in [`wrangler.json`](./wrangler.json).

The zero-filled D1 and KV IDs are template placeholders. The deploy-button flow supplies account-specific IDs. For a CLI deployment, replace the placeholders with IDs from your Cloudflare account before running `npm run deploy`. Use `cdn` as the attachment bucket name for presigned URLs.

Before going live, complete these account-specific steps:

1. Set `MAIL_DOMAIN` to a domain you control and verify that domain in Cloudflare.
2. Configure Cloudflare Email Routing to deliver your desired addresses to this Worker. The Worker exposes an `email` handler, but routing rules and DNS records remain account/domain-specific.
3. Create an R2 public/custom domain for the `CDN` bucket at `cdn-cf.<MAIL_DOMAIN>`; attachment URLs use that hostname.
4. Configure every required runtime value: `R2_ACCOUNT_ID` is a Worker variable; add `TURNSTILE_SECRET`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` as secrets with `npx wrangler secret put <NAME>`. Set the public `TURNSTILE_SITE_KEY` in `.dev.vars` before building; it is embedded in the browser bundle.
5. Bootstrap the D1 schema before using the application:

   ```bash
   npm run d1:migrate:remote
   ```

The app uses the `EMAIL` binding for outbound email. Ensure the sender addresses used by the application are verified/authorized for your Cloudflare account.

## Local development

```bash
npm install
npm run cf-typegen
npm run d1:migrate:local
npm run dev
```

`npm run dev` starts the Vite development server with the Cloudflare Vite plugin. Wrangler creates local KV, R2, and D1 resources for bindings that do not yet have remote resource IDs.

To check the production build without deploying:

```bash
npm run check
```

To deploy from a checked-out repository:

```bash
npm run build
npm run deploy
```

## API

All API endpoints are under `/api/v1`. The health endpoint is:

```text
GET /api/v1/health/api
```

## Stack

- Cloudflare Workers, D1, R2, KV, and Email Routing
- React 19, Vite, and Tailwind CSS
- Hono
- Prisma with the D1 adapter

## Documentation

- [Getting Started](./docs/getting-started.md) — Architecture overview, Wrangler bindings, environment variables, and `config.ts`
- [Setup Guide](./docs/setup.md) — Step-by-step configuration, D1 migrations, and bootstrapping
- [Mail Automation & Auto-Reply](./docs/automate-reply.md) — Inbound auto-reply routing and custom handlers

## Screenshots

### Mailbox

![Mailbox](./screenshots/mailbox.png)

### Login

![Login](./screenshots/login.png)
