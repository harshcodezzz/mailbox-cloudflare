import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Shield, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ErrorNotice } from "@/components/ErrorNotice";
import { TotpQrCode } from "@/components/TotpQrCode";
import { api, type SessionResponse } from "@/lib/api";

interface SettingsPageProps {
  sessionData: SessionResponse;
  onPasswordChanged: () => void;
}

export function SettingsPage({
  sessionData,
  onPasswordChanged,
}: SettingsPageProps) {
  const client = useQueryClient();
  const [totpDraft, setTotpDraft] = useState<{
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  const refreshSession = () =>
    client.invalidateQueries({ queryKey: ["session"] });

  const changePassword = useMutation({
    mutationFn: (payload: object) => api("user/session/api", payload),
    onSuccess: onPasswordChanged,
  });

  const initTotp = useMutation({
    mutationFn: () =>
      api<{ secret: string; otpauthUri: string }>("user/session/api", {
        action: "init-totp",
      }),
    onSuccess: (data) => setTotpDraft(data),
  });

  const updateRecovery = useMutation({
    mutationFn: (payload: object) => api("user/session/api", payload),
    onSuccess: async () => {
      setTotpDraft(null);
      setStatusMessage("Recovery settings updated.");
      await refreshSession();
    },
  });

  const revokeSession = useMutation({
    mutationFn: (sessionId: string) =>
      api("user/session/api", { action: "revoke", sessionId }),
    onSuccess: async () => {
      setStatusMessage("Session revoked.");
      await refreshSession();
    },
  });

  const revokeOthers = useMutation({
    mutationFn: () => api("user/session/api", { action: "revoke-other" }),
    onSuccess: async () => {
      setStatusMessage("All other sessions signed out.");
      await refreshSession();
    },
  });

  function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    changePassword.mutate({
      action: "change-password",
      currentPassword: String(form.get("currentPassword") ?? ""),
      newPassword: String(form.get("newPassword") ?? ""),
    });
  }

  function handleRecoverySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage("");
    const form = new FormData(event.currentTarget);
    const recoveryEmail = String(form.get("recoveryEmail") ?? "").trim();
    const totpCode = String(form.get("totpCode") ?? "").trim();

    updateRecovery.mutate({
      action: "update-recovery",
      currentPassword: String(form.get("currentPassword") ?? ""),
      ...(recoveryEmail ? { recoveryEmail } : {}),
      ...(totpDraft ? { totpSecret: totpDraft.secret, totpCode } : {}),
    });
  }

  async function copySecret() {
    if (!totpDraft?.secret) return;
    await navigator.clipboard.writeText(totpDraft.secret);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  const anyError =
    changePassword.error ??
    initTotp.error ??
    updateRecovery.error ??
    revokeSession.error ??
    revokeOthers.error;

  return (
    <div className="flex flex-col gap-5">
      <ErrorNotice error={anyError} />
      {statusMessage && (
        <Alert role="status">
          <AlertDescription>{statusMessage}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="size-4 text-muted-foreground" />
              Change Password
            </CardTitle>
            <CardDescription>
              Changing your password signs out all active sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="set-cur-pass">
                    Current password
                  </FieldLabel>
                  <Input
                    id="set-cur-pass"
                    name="currentPassword"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="set-new-pass">
                    New password (min 8 chars)
                  </FieldLabel>
                  <Input
                    id="set-new-pass"
                    name="newPassword"
                    type="password"
                    minLength={8}
                    autoComplete="new-password"
                    required
                  />
                </Field>
                <Button type="submit" disabled={changePassword.isPending}>
                  {changePassword.isPending ? "Updating…" : "Update password"}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="size-4 text-muted-foreground" />
              Recovery Email & Authenticator
            </CardTitle>
            <CardDescription>
              Authenticator:{" "}
              {sessionData.user.hasTotp ? "Configured" : "Not set"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRecoverySubmit}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="set-rec-email">
                    Recovery email
                  </FieldLabel>
                  <Input
                    id="set-rec-email"
                    name="recoveryEmail"
                    type="email"
                    defaultValue={sessionData.user.recoveryEmail ?? ""}
                    placeholder="you@gmail.com"
                  />
                </Field>

                {!totpDraft ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={initTotp.isPending}
                    onClick={() => initTotp.mutate()}
                  >
                    {sessionData.user.hasTotp
                      ? "Rotate authenticator key"
                      : "Set up authenticator (TOTP)"}
                  </Button>
                ) : (
                  <div className="animate-page-enter flex flex-col gap-3 rounded-xl border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">
                      Scan this QR code or copy the key into your authenticator
                      app, then enter the 6-digit code below:
                    </p>
                    <TotpQrCode uri={totpDraft.otpauthUri} />
                    <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5">
                      <code className="truncate font-mono text-xs">
                        {totpDraft.secret}
                      </code>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Copy setup key"
                        onClick={() => void copySecret()}
                      >
                        {copied ? (
                          <Check className="size-3.5 text-primary" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                      </Button>
                    </div>
                    <Field>
                      <FieldLabel htmlFor="set-totp-code">
                        6-digit authenticator code
                      </FieldLabel>
                      <Input
                        id="set-totp-code"
                        name="totpCode"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        placeholder="123456"
                        required
                      />
                    </Field>
                  </div>
                )}

                <Field>
                  <FieldLabel htmlFor="set-rec-pass">
                    Confirm with current password
                  </FieldLabel>
                  <Input
                    id="set-rec-pass"
                    name="currentPassword"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </Field>

                <Button type="submit" disabled={updateRecovery.isPending}>
                  {updateRecovery.isPending
                    ? "Saving…"
                    : "Save recovery settings"}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Active Sessions</CardTitle>
            <CardDescription>
              Manage devices currently signed in to your account.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={
              revokeOthers.isPending || sessionData.sessions.length <= 1
            }
            onClick={() => revokeOthers.mutate()}
          >
            Sign out other sessions
          </Button>
        </CardHeader>
        <CardContent>
          <div className="divide-y">
            {sessionData.sessions.map((s) => {
              const isCurrent = s.id === sessionData.currentSessionId;
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {s.ipAddress ?? "Unknown IP"}{" "}
                      {isCurrent && (
                        <span className="ml-1 rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
                          Current
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {s.userAgent || "Unknown device"} · Signed in{" "}
                      {new Date(s.createdAt).toLocaleString()}
                    </p>
                  </div>

                  {!isCurrent && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={revokeSession.isPending}
                      onClick={() => revokeSession.mutate(s.id)}
                    >
                      <Trash2 className="size-4 text-muted-foreground" />
                      Revoke
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
