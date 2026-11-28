import { Hono } from "hono";
import { fail, ok } from "../utils/response";

/**
 * Health check router.
 * Endpoint: GET /api/v1/health/api
 */
const health = new Hono<{ Bindings: Env }>();

async function check<T>(fn: () => Promise<T>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch {
    return false;
  }
}

health.get("/api", async (c) => {
  const [dbOk, mailboxStoreOk, cdnOk] = await Promise.all([
    check(() => c.env.DB.prepare("SELECT 1").first()),
    check(() => c.env.MAILBOX_STORE.list({ limit: 1 })),
    check(() => c.env.CDN.list({ limit: 1 })),
  ]);

  const allOk = dbOk && mailboxStoreOk && cdnOk;
  if (!allOk) {
    return fail(c, "Service Unavailable", 503);
  }

  return ok(c, {
    status: "ok",
    brandName: c.env.BRAND_NAME || "Mailbox",
    services: {
      db: dbOk,
      r2: {
        mailboxStore: mailboxStoreOk,
        cdn: cdnOk,
      },
    },
    timestamp: new Date().toISOString(),
  });
});

export default health;
