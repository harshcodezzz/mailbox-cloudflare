import { Hono } from "hono";
import { WORKER_CONFIG } from "../../config";
import { createPrismaClient } from "../../db";
import { requireAuth } from "../../middleware/auth";
import { role } from "../../middleware/role";
import type { AuthVariables } from "../../utils/auth";
import { fail, ok } from "../../utils/response";
import { parsePagination, serializeMailbox } from "./helpers";

/**
 * Admin Analytics & Audit Router.
 * Endpoint: /api/v1/admin/analytics/api
 *
 * GET /api?action=bounce-rate|most-hit-bounces|logins|audits|storage|outbound
 */
const adminAnalytics = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

adminAnalytics.use("/api", requireAuth(), role["ADMIN"]);

adminAnalytics.get("/api", async (c) => {
  const action = c.req.query("action") ?? "bounce-rate";
  const db = createPrismaClient(c.env.DB);
  const { skip, take } = parsePagination(
    c.req.query("skip"),
    c.req.query("take"),
  );

  switch (action) {
    case "bounce-rate": {
      const days = Number.parseInt(
        c.req.query("days") ?? String(WORKER_CONFIG.analytics.defaultDays),
        10,
      );
      const since =
        Number.isFinite(days) && days > 0
          ? new Date(Date.now() - days * 86_400_000)
          : undefined;
      const where = since ? { createdAt: { gte: since } } : undefined;

      const [totalDeliveries, bouncedCount] = await Promise.all([
        db.outboundDelivery.count({ where }),
        db.outboundDelivery.count({
          where: { ...where, status: "BOUNCED" },
        }),
      ]);

      const bounceRatePercent =
        totalDeliveries > 0
          ? Number(((bouncedCount / totalDeliveries) * 100).toFixed(2))
          : 0;

      return ok(c, {
        totalDeliveries,
        bouncedCount,
        bounceRatePercent,
        days: Number.isFinite(days) && days > 0 ? days : null,
      });
    }

    case "most-hit-bounces": {
      const days = Number.parseInt(
        c.req.query("days") ?? String(WORKER_CONFIG.analytics.defaultDays),
        10,
      );
      const since =
        Number.isFinite(days) && days > 0
          ? new Date(Date.now() - days * 86_400_000)
          : undefined;

      const grouped = await db.outboundDelivery.groupBy({
        by: ["recipient"],
        where: {
          status: "BOUNCED",
          ...(since ? { createdAt: { gte: since } } : {}),
        },
        _count: { recipient: true },
        _max: { bouncedAt: true },
        orderBy: { _count: { recipient: "desc" } },
        take,
      });

      return ok(c, {
        bounces: grouped.map((g) => ({
          recipient: g.recipient,
          bounceCount: g._count.recipient,
          lastBouncedAt: g._max.bouncedAt,
        })),
      });
    }

    case "logins": {
      const userId = c.req.query("userId");
      const sessions = await db.session.findMany({
        where: {
          ...(userId ? { userId } : {}),
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          userId: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          expiresAt: true,
          user: {
            select: { externalId: true, role: true, isActive: true },
          },
        },
        skip,
        take,
        orderBy: { createdAt: "desc" },
      });
      return ok(c, { logins: sessions, skip, take });
    }

    case "audits": {
      const userId = c.req.query("userId");
      const mailboxId = c.req.query("mailboxId");
      const audits = await db.auditLog.findMany({
        where: {
          ...(userId ? { userId } : {}),
          ...(mailboxId ? { mailboxId } : {}),
        },
        skip,
        take,
        orderBy: { createdAt: "desc" },
      });
      return ok(c, { audits, skip, take });
    }

    case "storage": {
      const userId = c.req.query("userId");
      const mailboxId = c.req.query("mailboxId");

      const [mailboxes, attachmentSummary] = await Promise.all([
        db.mailbox.findMany({
          where: {
            ...(userId ? { userId } : {}),
            ...(mailboxId ? { id: mailboxId } : {}),
          },
          select: {
            id: true,
            userId: true,
            displayName: true,
            isActive: true,
            storageUsed: true,
            storageLimit: true,
            _count: { select: { emails: true } },
          },
          skip,
          take,
          orderBy: { storageUsed: "desc" },
        }),
        db.attachment.aggregate({
          where: mailboxId
            ? { email: { mailboxId } }
            : userId
              ? { email: { mailbox: { userId } } }
              : undefined,
          _sum: { size: true },
          _count: { id: true },
        }),
      ]);

      return ok(c, {
        bucket: "MAILBOX_STORE",
        attachments: {
          count: attachmentSummary._count.id,
          totalBytes: attachmentSummary._sum.size ?? 0,
        },
        mailboxes: mailboxes.map((m) => {
          const serialized = serializeMailbox(m);
          const usagePercent =
            m.storageLimit > 0n
              ? Number(((m.storageUsed * 10000n) / m.storageLimit).toString()) /
                100
              : 0;
          return {
            ...serialized,
            emailCount: m._count.emails,
            usagePercent,
          };
        }),
        skip,
        take,
      });
    }

    case "outbound": {
      const days = Number.parseInt(
        c.req.query("days") ?? String(WORKER_CONFIG.analytics.defaultDays),
        10,
      );
      const since =
        Number.isFinite(days) && days > 0
          ? new Date(Date.now() - days * 86_400_000)
          : undefined;
      const where = since ? { createdAt: { gte: since } } : undefined;

      const [byStatus, totalOutboundEmails, totalDeliveries] =
        await Promise.all([
          db.outbound.groupBy({
            by: ["status"],
            where,
            _count: { status: true },
          }),
          db.email.count({
            where: {
              direction: "OUTBOUND",
              ...(since ? { createdAt: { gte: since } } : {}),
            },
          }),
          db.outboundDelivery.count({ where }),
        ]);

      return ok(c, {
        totalOutboundEmails,
        totalDeliveries,
        byStatus: Object.fromEntries(
          byStatus.map((row) => [row.status, row._count.status]),
        ),
        days: Number.isFinite(days) && days > 0 ? days : null,
      });
    }

    default:
      return fail(c, "Invalid action", 400);
  }
});

export default adminAnalytics;
