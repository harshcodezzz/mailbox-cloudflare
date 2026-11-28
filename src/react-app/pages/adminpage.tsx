import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AdminAnalyticsCards } from "@/components/admin/AdminAnalyticsCards";
import { AdminUsersSection } from "@/components/admin/AdminUsersSection";
import { ErrorNotice } from "@/components/ErrorNotice";
import { api, ApiError } from "@/lib/api";

export function AdminPage({ onExpired }: { onExpired: () => void }) {
  const [tab, setTab] = useState<"overview" | "users">("overview");

  const accessCheck = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () =>
      api<{
        totalDeliveries: number;
        bouncedCount: number;
        bounceRatePercent: number;
      }>("admin/analytics/api?action=bounce-rate&days=30"),
    refetchOnMount: "always",
  });

  if (accessCheck.isPending) {
    return <p role="status">Checking admin access…</p>;
  }

  if (
    accessCheck.error instanceof ApiError &&
    accessCheck.error.status === 403
  ) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertDescription>
          Admin access is required. Sign out to switch accounts, or return to
          your mailbox.
        </AlertDescription>
      </Alert>
    );
  }

  if (accessCheck.error) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNotice error={accessCheck.error} />
        {accessCheck.error instanceof ApiError &&
        accessCheck.error.status === 401 ? (
          <Button onClick={onExpired}>Sign in again</Button>
        ) : (
          <Button variant="outline" onClick={() => void accessCheck.refetch()}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Button
          variant={tab === "overview" ? "secondary" : "outline"}
          onClick={() => setTab("overview")}
        >
          Overview & Analytics
        </Button>
        <Button
          variant={tab === "users" ? "secondary" : "outline"}
          onClick={() => setTab("users")}
        >
          Users & Mailboxes
        </Button>
      </div>

      {tab === "overview" ? <AdminAnalyticsCards /> : <AdminUsersSection />}
    </div>
  );
}
