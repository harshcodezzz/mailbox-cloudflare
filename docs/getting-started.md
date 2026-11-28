# Architecture

The [Worker entry point](../src/worker/index.ts) handles HTTP and inbound email. Vite builds the React client into `dist/client`. Hono mounts the [API routers](../src/worker/routes/index.ts) under `/api/v1`.

~~~mermaid
flowchart LR
    UI[React webmail] --> HTTP[HTTP handler]
    Mail[Email Routing] --> Inbound[Inbound email handler]
    HTTP --> DB[D1 via Prisma]
    HTTP --> KV[KV sessions and rate limits]
    Inbound --> DB
    Inbound --> R2[R2 mail and attachments]
    HTTP --> R2
    HTTP --> Send[Email Sending]
    Inbound --> Auto[Matched auto-reply] --> Send
~~~

| Binding | Stores or handles |
| --- | --- |
| `DB` | Users, mailbox addresses, sessions, message metadata, and delivery records |
| `KV` | Session lookups, login limits, MFA challenges, and recovery codes |
| `MAILBOX_STORE` | Raw MIME and parsed message bodies |
| `CDN` | Attachments |
| `EMAIL` | Outbound mail, transactional messages, and auto-replies |

The [inbound handler](../src/worker/inbound.ts) resolves an active recipient alias, deduplicates the delivery, checks sender rules, and stores the message before dispatching any auto-reply. Runtime defaults live in [config.ts](../src/worker/config.ts). See [Setup](setup.md) for configuration.
