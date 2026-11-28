import { useQuery } from "@tanstack/react-query";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { api } from "@/lib/api";

type BounceRateData = {
  totalDeliveries: number;
  bouncedCount: number;
  bounceRatePercent: number;
};

type OutboundData = {
  totalOutboundEmails: number;
  totalDeliveries: number;
  byStatus: Record<string, number>;
};

type StorageData = {
  bucket: string;
  attachments: { count: number; totalBytes: number };
  mailboxes: Array<{
    id: string;
    displayName: string | null;
    storageUsed: string;
    storageLimit: string;
    usagePercent: number;
    emailCount: number;
  }>;
};

type MostHitBouncesData = {
  bounces: Array<{
    recipient: string;
    bounceCount: number;
    lastBouncedAt: string | null;
  }>;
};

type LoginsData = {
  logins: Array<{
    id: string;
    userId: string;
    ipAddress: string | null;
    createdAt: string;
    expiresAt: string;
    user: { externalId: string; role: string; isActive: boolean };
  }>;
};

type AuditsData = {
  audits: Array<{
    id: string;
    action: string;
    resourceType: string | null;
    resourceId: string | null;
    ipAddress: string | null;
    createdAt: string;
  }>;
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AdminAnalyticsCards() {
  const bounceRate = useQuery({
    queryKey: ["admin-bounce-rate"],
    queryFn: () =>
      api<BounceRateData>("admin/analytics/api?action=bounce-rate&days=30"),
  });

  const outbound = useQuery({
    queryKey: ["admin-outbound"],
    queryFn: () =>
      api<OutboundData>("admin/analytics/api?action=outbound&days=30"),
  });

  const storage = useQuery({
    queryKey: ["admin-storage"],
    queryFn: () => api<StorageData>("admin/analytics/api?action=storage"),
  });

  const mostBounces = useQuery({
    queryKey: ["admin-most-bounces"],
    queryFn: () =>
      api<MostHitBouncesData>(
        "admin/analytics/api?action=most-hit-bounces&days=30&take=5",
      ),
  });

  const logins = useQuery({
    queryKey: ["admin-logins"],
    queryFn: () => api<LoginsData>("admin/analytics/api?action=logins&take=10"),
  });

  const audits = useQuery({
    queryKey: ["admin-audits"],
    queryFn: () => api<AuditsData>("admin/analytics/api?action=audits&take=10"),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Outbound mail</CardTitle>
            <CardDescription>Last 30 days</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-3xl font-semibold tracking-tight">
              {outbound.data?.totalOutboundEmails.toLocaleString() ?? "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              Total deliveries:{" "}
              {outbound.data?.totalDeliveries.toLocaleString() ?? "—"}
            </p>
            {outbound.data && (
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                {Object.entries(outbound.data.byStatus).map(([k, v]) => (
                  <span key={k} className="rounded-md bg-muted px-2 py-0.5">
                    {k}: {v}
                  </span>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Bounce rate</CardTitle>
            <CardDescription>Last 30 days</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-3xl font-semibold tracking-tight">
              {bounceRate.data
                ? `${bounceRate.data.bounceRatePercent.toLocaleString()}%`
                : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {bounceRate.data?.bouncedCount.toLocaleString() ?? "—"} bounced of{" "}
              {bounceRate.data?.totalDeliveries.toLocaleString() ?? "—"}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>R2 Attachment Storage</CardTitle>
            <CardDescription>
              Bucket: {storage.data?.bucket ?? "MAILBOX_STORE"}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-3xl font-semibold tracking-tight">
              {storage.data
                ? formatBytes(storage.data.attachments.totalBytes)
                : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {storage.data?.attachments.count.toLocaleString() ?? "—"} stored
              attachments across {storage.data?.mailboxes.length ?? "—"}{" "}
              mailboxes
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Most hit bounces</CardTitle>
            <CardDescription>Top bounced recipients (30 days)</CardDescription>
          </CardHeader>
          <CardContent>
            {!mostBounces.data?.bounces.length ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No bounces recorded</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className="divide-y text-sm">
                {mostBounces.data.bounces.map((b) => (
                  <li
                    key={b.recipient}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span className="truncate font-medium">{b.recipient}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {b.bounceCount}x
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Active logins</CardTitle>
            <CardDescription>Current non-expired sessions</CardDescription>
          </CardHeader>
          <CardContent>
            {!logins.data?.logins.length ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No active sessions</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className="divide-y text-sm">
                {logins.data.logins.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span className="truncate">
                      <span className="font-medium">{s.user.externalId}</span>{" "}
                      <span className="text-xs text-muted-foreground">
                        ({s.user.role})
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {s.ipAddress ?? "—"} ·{" "}
                      {new Date(s.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Recent audit logs</CardTitle>
          <CardDescription>Latest administrative & auth events</CardDescription>
        </CardHeader>
        <CardContent>
          {!audits.data?.audits.length ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No audit logs yet</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="divide-y text-sm">
              {audits.data.audits.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    <span className="font-medium">{a.action}</span>
                    {a.resourceType && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {a.resourceType}
                        {a.resourceId ? ` (${a.resourceId.slice(0, 8)}…)` : ""}
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {a.ipAddress ?? "—"} ·{" "}
                    {new Date(a.createdAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
