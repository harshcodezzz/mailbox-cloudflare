# Architecture

The [Worker entry point](../src/worker/index.ts) handles HTTP and inbound email. Vite builds the React client into `dist/client`. Hono mounts the [API routers](../src/worker/routes/index.ts) under `/api/v1`.

~~~mermaid
flowchart LR
    UI[React webmail] --> HTTP[HTTP handler]
    Mail[Email Routing] --> Inbound[Inbound email handler]
    HTTP --> DB[D1 via Prisma]
    HTTP --> KV[KV sessions and rate limits]
    Inbound --> DB
    Inbound --> Store[Private R2 MAILBOX_STORE]
    HTTP --> Store
    Inbound --> CDN[Public R2 CDN]
    HTTP --> CDN
    UI -->|Direct attachment download| Host["cdn-cf.&lt;MAIL_DOMAIN&gt;"]
    Host --> CDN
    HTTP --> Send[Email Sending]
    Inbound --> Auto[Matched auto-reply] --> Send
~~~

| Binding | Stores or handles |
| --- | --- |
| `DB` | Users, mailbox addresses, sessions, message metadata, and delivery records |
| `KV` | Session lookups, login limits, MFA challenges, and recovery codes |
| `MAILBOX_STORE` | Private R2 bucket for raw MIME and parsed HTML and text message bodies |
| `CDN` | Public R2 bucket for attachments, served by R2 at `cdn-cf.<MAIL_DOMAIN>` |

The Worker returns attachment URLs in mailbox responses. The browser downloads those files directly from the R2 custom domain without sending the download through the Mailbox Worker. Anyone with an attachment URL can fetch it.
| `EMAIL` | Outbound mail, transactional messages, and auto-replies |

The [inbound handler](../src/worker/inbound.ts) resolves an active recipient alias, deduplicates the delivery, checks sender rules, and stores the message before dispatching any auto-reply. Runtime defaults live in [config.ts](../src/worker/config.ts). See [Setup](setup.md) for configuration.
