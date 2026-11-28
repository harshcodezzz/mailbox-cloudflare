import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { ErrorNotice } from "@/components/ErrorNotice";
import { TurnstileWidget } from "@/components/TurnstileWidget";

interface LoginPageProps {
  brandName?: string;
  isAdminPage?: boolean;
  isCheckingSession?: boolean;
  isPending?: boolean;
  resetKey?: number;
  mfaToken?: string;
  error?: Error | null;
  onSubmit: (credentials: Record<string, string>) => void;
  onCancelMfa?: () => void;
}

export function LoginPage({
  brandName = "Mailbox",
  isAdminPage = false,
  isCheckingSession = false,
  isPending = false,
  resetKey = 0,
  mfaToken = "",
  error = null,
  onSubmit,
  onCancelMfa,
}: LoginPageProps) {
  const [turnstileToken, setTurnstileToken] = useState("");
  const [captchaError, setCaptchaError] = useState<Error | null>(null);
  const [totpCode, setTotpCode] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mfaToken) {
      onSubmit({
        mfaToken,
        totpCode: totpCode.trim(),
      });
      return;
    }

    if (!turnstileToken) {
      setCaptchaError(new Error("Please complete the CAPTCHA verification."));
      return;
    }
    setCaptchaError(null);
    const form = new FormData(event.currentTarget);
    const identifier = String(form.get("identifier")).trim();
    const identifierType = String(form.get("identifierType"));
    onSubmit({
      [identifierType]: identifier,
      password: String(form.get("password")),
      turnstileToken,
    });
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 py-10">
      <div className="animate-page-enter flex w-full flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl border bg-card shadow-sm">
            <img
              src="/logo.svg"
              alt={brandName}
              className="size-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              {isAdminPage ? "Admin Sign In" : brandName}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isAdminPage
                ? "Sign in with your administrator credentials."
                : "Sign in to access your mailbox."}
            </p>
          </div>
        </div>

        {isCheckingSession ? (
          <p className="text-sm text-muted-foreground" role="status">
            Checking session…
          </p>
        ) : (
          <Card className="w-full rounded-2xl shadow-sm">
            <CardContent className="pt-6">
              {mfaToken ? (
                <form onSubmit={handleSubmit} className="animate-page-enter">
                  <FieldGroup>
                    <ErrorNotice error={error} />
                    <p className="text-sm text-muted-foreground">
                      Enter the 6-digit verification code from your
                      authenticator app to finish signing in.
                    </p>
                    <Field>
                      <FieldLabel htmlFor="login-totp">
                        Authenticator code
                      </FieldLabel>
                      <Input
                        id="login-totp"
                        name="totpCode"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        placeholder="123456"
                        autoComplete="one-time-code"
                        autoFocus
                        required
                      />
                    </Field>
                    <Button
                      type="submit"
                      size="lg"
                      className="mt-1 w-full"
                      disabled={isPending}
                    >
                      {isPending ? "Verifying…" : "Verify & Sign in"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full"
                      onClick={() => {
                        setTotpCode("");
                        setTurnstileToken("");
                        onCancelMfa?.();
                      }}
                    >
                      Back to sign in
                    </Button>
                  </FieldGroup>
                </form>
              ) : (
                <form onSubmit={handleSubmit}>
                  <FieldGroup>
                    <ErrorNotice error={captchaError ?? error} />
                    <Field>
                      <FieldLabel htmlFor="identifier-type">
                        Sign in with
                      </FieldLabel>
                      <NativeSelect
                        id="identifier-type"
                        name="identifierType"
                        defaultValue="externalId"
                      >
                        <NativeSelectOption value="externalId">
                          External ID
                        </NativeSelectOption>
                        <NativeSelectOption value="id">User ID</NativeSelectOption>
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="identifier">
                        Account identifier
                      </FieldLabel>
                      <Input
                        id="identifier"
                        name="identifier"
                        placeholder="admin"
                        autoComplete="username"
                        required
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="password">Password</FieldLabel>
                      <Input
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        required
                      />
                    </Field>
                    <TurnstileWidget
                      action="login"
                      resetKey={resetKey}
                      onToken={(token) => {
                        setTurnstileToken(token);
                        if (token) setCaptchaError(null);
                      }}
                    />
                    <Button
                      type="submit"
                      size="lg"
                      className="mt-1 w-full"
                      disabled={isPending}
                    >
                      {isPending ? "Signing in…" : "Sign in"}
                    </Button>
                  </FieldGroup>
                </form>
              )}
            </CardContent>
          </Card>
        )}

        <div className="flex flex-wrap items-center justify-center gap-4 text-sm text-muted-foreground">
          <Link
            to="/recover"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Forgot password?
          </Link>
          <span>·</span>
          <Link
            to={isAdminPage ? "/" : "/admin"}
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            {isAdminPage ? "Back to Mailbox sign in" : "Administrator sign in"}
          </Link>
        </div>
      </div>
    </main>
  );
}
