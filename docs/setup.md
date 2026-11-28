# Setup

Use Node.js 22.23 or later in the 22.x series. Run commands from the repository root.

## Run locally

~~~bash
npm ci
cp -n .dev.vars.example .dev.vars
npx prisma generate
node scripts/createAdmin.ts
npm run dev
~~~

Fill in `.dev.vars` before running the app. Also export the public `TURNSTILE_SITE_KEY` in the shell running Vite, or set it in `.env.local`. Vite reads its own build environment. Use the external ID and generated password printed by the admin script to sign in.

## Deploy

~~~mermaid
flowchart LR
    A[Deploy button or Wrangler CLI] --> B[Configure bindings and keys]
    B --> C[Deploy Worker]
    C --> D[Initialize D1 and create admin]
    D --> E[Route domain email to Worker]
~~~

1. Use the [Deploy button](../README.md), or sign in with `npx wrangler login` for a CLI deployment. For CLI deployments, replace the zero-filled D1 and KV IDs in [wrangler.json](../wrangler.json) with your account’s resource IDs and configure both R2 buckets. Keep the attachment bucket named `cdn`, which the presigning code uses.
2. Set `MAIL_DOMAIN` and `BRAND_NAME` in Wrangler variables and configure the values below. For Workers Builds, put `TURNSTILE_SITE_KEY` in the **build environment**. For a CLI build, export it before `npm run build`. Use `npm run build && npm run deploy` to deploy via CLI, then set runtime secrets with `npx wrangler secret put <NAME>`.
3. Run `node scripts/createAdmin.ts --remote` against the deployed `DB` binding. This initializes an empty database and creates the first admin. Use `node scripts/bootstrapD1.ts --remote` to initialize the schema separately. The bootstrap script does not upgrade existing databases.
4. Enable Email Routing for your domain and direct the desired addresses or catch-all to the Worker. Enable Email Sending for the sender domain and authorize your sender addresses. Configure `cdn-cf.<MAIL_DOMAIN>` as the `CDN` bucket’s custom domain for attachment links. [Cloudflare Email Service](https://developers.cloudflare.com/email-service/)

| Required value | Where to set it | Purpose |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | Worker variable | R2 S3 endpoint |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Worker secrets | Sign attachment URLs using credentials scoped to the attachment bucket |
| `TURNSTILE_SECRET` | Worker secret | Verify sign-in challenges |
| `TURNSTILE_SITE_KEY` | Vite build variable | Render the matching Turnstile widget on your webmail hostname |

Keep `MAILBOX_STORE` private. Only `CDN` uses the public custom domain. R2 serves attachment downloads directly, and anyone with an attachment URL can fetch it.

Run `npm run check` for a build and deployment dry run. After deployment, request `GET /api/v1/health/api` to check D1 and both R2 bindings. See [Mail automation](automate-reply.md) to enable the support alias.
