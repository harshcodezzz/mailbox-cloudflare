import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { ErrorNotice } from "@/components/ErrorNotice";
import { api } from "@/lib/api";

export function RecoverPage() {
  const [identifierType, setIdentifierType] = useState("externalId");
  const [identifier, setIdentifier] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [emailOtp, setEmailOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);

  const sendOtp = useMutation({
    mutationFn: (payload: object) => api("recover/api", payload),
    onSuccess: () => {
      setEmailOtp("");
      setOtpSent(true);
    },
  });

  const recover = useMutation({
    mutationFn: (payload: object) => api("recover/api", payload),
  });

  function handleSendOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendOtp.mutate({
      action: "send-otp",
      [identifierType]: identifier.trim(),
      recoveryEmail: recoveryEmail.trim(),
    });
  }

  function handleReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    recover.mutate({
      action: "reset",
      [identifierType]: identifier.trim(),
      recoveryEmail: recoveryEmail.trim(),
      emailOtp: String(form.get("emailOtp") ?? "").trim(),
      newPassword: String(form.get("newPassword") ?? ""),
    });
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 py-10">
      <div className="animate-page-enter flex w-full flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl border bg-card shadow-sm">
            <KeyRound className="size-7 text-primary" />
          </div>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Recover Account
            </h1>
            <p className="text-sm text-muted-foreground">
              {otpSent
                ? "Enter the 6-digit verification code sent to your recovery email."
                : "We will send a 6-digit verification code to your recovery email."}
            </p>
          </div>
        </div>

        <Card className="w-full rounded-2xl shadow-sm">
          <CardContent className="pt-6">
            {recover.isSuccess ? (
              <div className="flex flex-col gap-4">
                <Alert role="status">
                  <AlertDescription>
                    Password updated. You can now sign in with your new
                    password.
                  </AlertDescription>
                </Alert>
                <Link
                  to="/"
                  className="text-center text-sm font-medium text-primary underline underline-offset-4"
                >
                  Back to Sign in
                </Link>
              </div>
            ) : otpSent ? (
              <form
                key="reset-step"
                onSubmit={handleReset}
                className="animate-page-enter"
                autoComplete="off"
              >
                <FieldGroup>
                  <ErrorNotice error={recover.error ?? sendOtp.error} />
                  <Alert role="status">
                    <AlertDescription>
                      Verification code sent to{" "}
                      <strong>{recoveryEmail.trim()}</strong>.
                    </AlertDescription>
                  </Alert>
                  <Field>
                    <FieldLabel htmlFor="rec-otp">
                      6-digit email verification code
                    </FieldLabel>
                    <Input
                      id="rec-otp"
                      name="emailOtp"
                      value={emailOtp}
                      onChange={(e) => setEmailOtp(e.target.value)}
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      placeholder="123456"
                      autoComplete="off"
                      autoFocus
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="rec-password">
                      New password (min 8 chars)
                    </FieldLabel>
                    <Input
                      id="rec-password"
                      name="newPassword"
                      type="password"
                      minLength={8}
                      autoComplete="new-password"
                      required
                    />
                  </Field>
                  <Button
                    type="submit"
                    size="lg"
                    className="mt-1 w-full"
                    disabled={recover.isPending}
                  >
                    {recover.isPending ? "Resetting…" : "Reset password"}
                  </Button>
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={sendOtp.isPending}
                      onClick={() =>
                        sendOtp.mutate({
                          action: "send-otp",
                          [identifierType]: identifier.trim(),
                          recoveryEmail: recoveryEmail.trim(),
                        })
                      }
                    >
                      {sendOtp.isPending ? "Sending…" : "Resend code"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setOtpSent(false);
                        recover.reset();
                        sendOtp.reset();
                      }}
                    >
                      Change email
                    </Button>
                  </div>
                </FieldGroup>
              </form>
            ) : (
              <form onSubmit={handleSendOtp}>
                <FieldGroup>
                  <ErrorNotice error={sendOtp.error} />
                  <Field>
                    <FieldLabel htmlFor="rec-id-type">Account type</FieldLabel>
                    <NativeSelect
                      id="rec-id-type"
                      name="identifierType"
                      value={identifierType}
                      onChange={(e) => setIdentifierType(e.target.value)}
                    >
                      <NativeSelectOption value="externalId">
                        External ID
                      </NativeSelectOption>
                      <NativeSelectOption value="id">User ID</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="rec-id">Account identifier</FieldLabel>
                    <Input
                      id="rec-id"
                      name="identifier"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="rec-email">Recovery email</FieldLabel>
                    <Input
                      id="rec-email"
                      name="recoveryEmail"
                      type="email"
                      placeholder="you@gmail.com"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      required
                    />
                  </Field>
                  <Button
                    type="submit"
                    size="lg"
                    className="mt-1 w-full"
                    disabled={sendOtp.isPending}
                  >
                    {sendOtp.isPending
                      ? "Sending code…"
                      : "Send verification code"}
                  </Button>
                </FieldGroup>
              </form>
            )}
          </CardContent>
        </Card>

        <Link
          to="/"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          Back to Sign in
        </Link>
      </div>
    </main>
  );
}
