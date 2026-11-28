import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ErrorNotice } from "./ErrorNotice";

interface AppShellProps {
  title: string;
  brandName?: string;
  wide?: boolean;
  isAdmin?: boolean;
  signingOut?: boolean;
  logoutError?: Error | null;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({
  title,
  brandName = "Mailbox",
  wide = false,
  isAdmin = false,
  signingOut = false,
  logoutError = null,
  onSignOut,
  children,
}: AppShellProps) {
  return (
    <main
      className={cn(
        "mx-auto flex min-h-dvh flex-col gap-4 px-4 py-5 sm:px-6",
        wide ? "max-w-[100rem]" : "max-w-5xl",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl border bg-card shadow-xs">
            <img src="/logo.svg" alt="" className="size-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{brandName}</p>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          </div>
        </div>
        <nav aria-label="Account" className="flex items-center gap-4">
          <Link
            to="/"
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline [&.active]:font-medium [&.active]:text-foreground [&.active]:underline"
          >
            Mailbox
          </Link>
          <Link
            to="/send"
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline [&.active]:font-medium [&.active]:text-foreground [&.active]:underline"
          >
            Compose
          </Link>
          <Link
            to="/settings"
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline [&.active]:font-medium [&.active]:text-foreground [&.active]:underline"
          >
            Settings
          </Link>
          {isAdmin && (
            <Link
              to="/admin"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline [&.active]:font-medium [&.active]:text-foreground [&.active]:underline"
            >
              Admin
            </Link>
          )}
          <Button
            variant="outline"
            disabled={signingOut}
            onClick={onSignOut}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </nav>
      </header>
      <ErrorNotice error={logoutError} />
      <div className="animate-page-enter">{children}</div>
    </main>
  );
}
