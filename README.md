# Cloudflare Mailbox

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fharshcodezzz%2Fmailbox-cloudflare)

Run webmail for your own domain with Cloudflare Email Routing and Email Sending. Mailbox adds user accounts, folders, filters, attachments, and a web interface on top of Cloudflare’s email services.

~~~mermaid
flowchart LR
    A[Incoming mail] --> B[Email Routing] --> C[Mailbox Worker]
    C --> D[D1 and R2]
    E[Webmail] <-->|Mailbox API| C
    C --> F[Email Sending] --> G[Recipient]
~~~

Mailbox keeps email bodies in a private R2 bucket. A separate public R2 bucket serves attachments directly at `cdn-cf.<MAIL_DOMAIN>`, without routing downloads through the Worker.

- [Setup](docs/setup.md) covers local development, deployment, and your first admin.
- [Architecture](docs/getting-started.md) maps the Worker, API, and storage bindings.
- [Mail automation](docs/automate-reply.md) explains support replies and custom handlers.
- [Security policy](SECURITY.md) explains how to report a vulnerability privately.

![Mailbox interface](screenshots/mailbox.png)

[View the sign-in screen](screenshots/login.png)
