import { createContext, useContext, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState,
} from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { api, ApiError, type SessionResponse } from "@/lib/api";
import { AdminPage } from "@/pages/adminpage";
import { LoginPage } from "@/pages/LoginPage";
import { MailPage } from "@/pages/mail";
import { OnboardingPage } from "@/pages/OnboardingPage";
import { RecoverPage } from "@/pages/RecoverPage";
import { SendPage } from "@/pages/send";
import { SettingsPage } from "@/pages/SettingsPage";

interface MailboxState {
  mailboxId: string;
  mailboxes: SessionResponse["mailboxes"];
  sessionData: SessionResponse;
  setMailboxId: (id: string) => void;
  resetSession: () => void;
}

const MailboxContext = createContext<MailboxState | null>(null);

function useMailboxState() {
  const ctx = useContext(MailboxContext);
  if (!ctx) throw new Error("MailboxContext missing");
  return ctx;
}

function RootLayout() {
  const client = useQueryClient();
  const [mailboxId, setMailboxId] = useState("");
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [pendingMfaToken, setPendingMfaToken] = useState("");
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isAdminPage = /^\/admin\/?$/.test(pathname);

  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ brandName?: string }>("health/api"),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => api<SessionResponse>("user/session/api"),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const brandName =
    session.data?.brandName || health.data?.brandName || "Mailbox";

  useEffect(() => {
    document.title = brandName;
  }, [brandName]);

  const login = useMutation({
    mutationFn: async (credentials: Record<string, string>) => {
      return api<{ requiresTotp?: boolean; mfaToken?: string }>(
        "auth/api",
        credentials,
      );
    },
    gcTime: 0,
    onSuccess: async (data) => {
      if (data?.requiresTotp && data.mfaToken) {
        setPendingMfaToken(data.mfaToken);
        return;
      }
      setPendingMfaToken("");
      await session.refetch();
    },
    onError: () => {
      if (!pendingMfaToken) {
        setCaptchaResetKey((k) => k + 1);
      }
    },
  });

  const logout = useMutation({
    mutationFn: () => api("logout/api", {}),
    onSuccess: resetSession,
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) resetSession();
    },
  });

  function resetSession() {
    void client.cancelQueries({ queryKey: ["session"] });
    client.setQueryData(["session"], null);
    for (const key of ["folders", "messages", "message", "admin-overview"]) {
      client.removeQueries({ queryKey: [key] });
    }
    setMailboxId("");
    setPendingMfaToken("");
    login.reset();
  }

  const active = session.isSuccess && Boolean(session.data);

  if (!active) {
    if (pathname === "/recover") {
      return <RecoverPage />;
    }

    const sessionError =
      session.error instanceof ApiError && session.error.status === 401
        ? null
        : session.error;

    return (
      <LoginPage
        brandName={brandName}
        isAdminPage={isAdminPage}
        isCheckingSession={session.isPending}
        isPending={login.isPending}
        resetKey={captchaResetKey}
        mfaToken={pendingMfaToken}
        error={login.error ?? sessionError}
        onSubmit={(creds) => login.mutate(creds)}
        onCancelMfa={() => {
          setPendingMfaToken("");
          login.reset();
          setCaptchaResetKey((k) => k + 1);
        }}
      />
    );
  }

  if (session.data?.user.needsOnboarding) {
    return (
      <OnboardingPage
        externalId={session.data.user.externalId}
        onComplete={() => void session.refetch()}
        onSignOut={() => logout.mutate()}
      />
    );
  }

  const mailboxes = session.data?.mailboxes ?? [];
  const isAdmin =
    session.data?.user.role === "ADMIN" ||
    session.data?.user.role === "SUPER_ADMIN";
  const activeMailboxId =
    mailboxes.find((m) => m.id === mailboxId)?.id ?? mailboxes[0]?.id ?? "";

  const title = isAdminPage
    ? "Administration"
    : pathname === "/send"
      ? "Compose"
      : pathname === "/settings"
        ? "Settings"
        : "Mailbox";

  return (
    <MailboxContext.Provider
      value={{
        mailboxId: activeMailboxId,
        mailboxes,
        sessionData: session.data!,
        setMailboxId,
        resetSession,
      }}
    >
      <AppShell
        title={title}
        brandName={brandName}
        wide
        isAdmin={isAdmin}
        signingOut={logout.isPending}
        logoutError={logout.error}
        onSignOut={() => logout.mutate()}
      >
        <Outlet />
      </AppShell>
    </MailboxContext.Provider>
  );
}

function MailRouteView() {
  const { mailboxId, mailboxes, sessionData, setMailboxId, resetSession } =
    useMailboxState();
  return (
    <MailPage
      mailboxId={mailboxId}
      mailboxes={mailboxes}
      mailDomain={sessionData.mailDomain}
      onSelectMailbox={setMailboxId}
      onExpired={resetSession}
    />
  );
}

function SendRouteView() {
  const { mailboxId, mailboxes, sessionData } = useMailboxState();
  return (
    <SendPage
      mailboxId={mailboxId}
      mailboxes={mailboxes}
      mailDomain={sessionData.mailDomain}
    />
  );
}

function AdminRouteView() {
  const { resetSession } = useMailboxState();
  return <AdminPage onExpired={resetSession} />;
}

function SettingsRouteView() {
  const { sessionData, resetSession } = useMailboxState();
  return (
    <SettingsPage sessionData={sessionData} onPasswordChanged={resetSession} />
  );
}

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: MailRouteView,
});

const sendRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/send",
  component: SendRouteView,
});

const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/admin",
  component: AdminRouteView,
});

const recoverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/recover",
  component: RecoverPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsRouteView,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  sendRoute,
  adminRoute,
  recoverRoute,
  settingsRoute,
]);
const router = createRouter({ routeTree });

export default function App() {
  return <RouterProvider router={router} />;
}
