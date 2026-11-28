# Mail automation

Auto-handlers run after the Worker stores an inbound message. The [registry](../src/worker/auto/index.ts) tries the full recipient address first, then its local part.

~~~mermaid
flowchart LR
    A[Stored inbound mail] --> B{Full address match?}
    B -->|Yes| D[Run handler]
    B -->|No| C{Local part match?}
    C -->|Yes| D
    C -->|No| E[End]
~~~

The [support handler](../src/worker/auto/support.ts) replies to mail addressed to `support`. It skips common automated sender addresses and sends a threaded plaintext and HTML acknowledgment through `EMAIL`.

## Add a handler

1. Define a handler with `defineAutoHandler("hello", handler)` in [src/worker/auto](../src/worker/auto). Use the built-in support handler as a reference for loop checks and MIME construction.
2. Register it with `registerAutoHandler` and include it in `autoHandlers` in the registry.
3. After creating the admin, run `node scripts/automailer.ts --dry-run` to inspect discovered aliases. Run `node scripts/automailer.ts` to add them to the local super-admin mailbox, or pass `--remote` for the deployed D1 database. Use `--external-id <id>` to select a different mailbox owner.
4. For production, route the alias to the Worker and authorize the sender address for Email Sending.
