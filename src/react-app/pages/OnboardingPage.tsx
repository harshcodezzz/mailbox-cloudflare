import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Copy, ShieldCheck } from "lucide-react";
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
import { api } from "@/lib/api";

interface OnboardingPageProps {
  externalId: string;
  onComplete: () => void;
  onSignOut: () => void;
}

export function OnboardingPage({
  externalId,
  onComplete,
  onSignOut,
}: OnboardingPageProps) {
  const [copied, setCopied] = useState(false);

  const totpSetup = useQuery({
    queryKey: ["onboarding-totp", externalId],
    queryFn: () =>
      api<{ secret: string; otpauthUri: string }>("user/session/api", {
        action: "init-totp",
      }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const complete = useMutation({
    mutationFn: (payload: object) => api("user/session/api", payload),
    onSuccess: onComplete,
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!totpSetup.data) return;
    const form = new FormData(event.currentTarget);
    complete.mutate({
      action: "complete-onboarding",
      newPassword: String(form.get("newPassword") ?? ""),
      recoveryEmail: String(form.get("recoveryEmail") ?? "").trim(),
      totpSecret: totpSetup.data.secret,
      totpCode: String(form.get("totpCode") ?? "").trim(),
    });
  }

  async function copySecret() {
    if (!totpSetup.data?.secret) return;
    await navigator.clipboard.writeText(totpSetup.data.secret);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 py-10">
      <div className="animate-page-enter flex w-full flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl border bg-card shadow-sm">
            <ShieldCheck className="size-7 text-primary" />
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Secure your account
            </h1>
            <p className="text-sm text-muted-foreground">
              Welcome, <strong>{externalId}</strong>. Set your password and
              recovery authenticator to continue.
            </p>
          </div>
        </div>

        <Card className="w-full rounded-2xl shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Account Onboarding</CardTitle>
            <CardDescription>
              Used to recover your account if you forget your password.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit}>
              <FieldGroup>
                <ErrorNotice error={totpSetup.error ?? complete.error} />

                <Field>
                  <FieldLabel htmlFor="onboard-password">
                    New password (min 8 chars)
                  </FieldLabel>
                  <Input
                    id="onboard-password"
                    name="newPassword"
                    type="password"
                    minLength={8}
                    autoComplete="new-password"
                    required
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="onboard-recovery-email">
                    Recovery email
                  </FieldLabel>
                  <Input
                    id="onboard-recovery-email"
                    name="recoveryEmail"
                    type="email"
                    placeholder="you@gmail.com"
                    required
                  />
                </Field>

                <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-3.5">
                  <p className="text-xs font-semibold text-foreground">
                    Authenticator App Setup (TOTP)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Scan this QR code or enter the setup key in Google
                    Authenticator, Authy, or 1Password:
                  </p>
                  {totpSetup.data?.otpauthUri && (
                    <TotpQrCode uri={totpSetup.data.otpauthUri} />
                  )}
                  <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-2">
                    <code className="truncate font-mono text-xs">
                      {totpSetup.data?.secret ?? "Generating…"}
                    </code>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Copy setup key"
                      disabled={!totpSetup.data}
                      onClick={() => void copySecret()}
                    >
                      {copied ? (
                        <Check className="size-3.5 text-primary" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                <Field>
                  <FieldLabel htmlFor="onboard-totp">
                    6-digit authenticator code
                  </FieldLabel>
                  <Input
                    id="onboard-totp"
                    name="totpCode"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="123456"
                    autoComplete="one-time-code"
                    required
                  />
                </Field>

                <Button
                  type="submit"
                  size="lg"
                  className="mt-1 w-full"
                  disabled={complete.isPending || !totpSetup.data}
                >
                  {complete.isPending ? "Saving…" : "Complete setup"}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>

        <Button variant="ghost" size="sm" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </main>
  );
}
