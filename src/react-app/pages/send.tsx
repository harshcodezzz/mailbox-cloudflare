import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Mail, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ErrorNotice } from "@/components/ErrorNotice";
import { api, type UserMailbox } from "@/lib/api";

type UploadedAttachment = {
  key: string;
  filename: string;
  contentType: string;
};

interface SendPageProps {
  mailboxId: string;
  mailboxes: UserMailbox[];
  mailDomain?: string;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SendPage({ mailboxId, mailboxes, mailDomain }: SendPageProps) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [fromAddressId, setFromAddressId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [uploaded] = useState(() => new Map<File, UploadedAttachment>());
  const [error, setError] = useState<Error | null>(null);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedMailbox =
    mailboxes.find((m) => m.id === mailboxId) ?? mailboxes[0];
  const sendableAddresses =
    selectedMailbox?.addresses.filter((a) => a.canSend) ?? [];
  const activeAddressId =
    sendableAddresses.find((a) => a.id === fromAddressId)?.id ??
    sendableAddresses.find((a) => a.isPrimary)?.id ??
    sendableAddresses[0]?.id ??
    "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = new FormData(event.currentTarget);
    const activeMailboxId = selectedMailbox?.id ?? mailboxId;
    const addresses = (field: string) =>
      String(form.get(field) ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);

    const to = addresses("to");
    const message = String(form.get("message") ?? "");

    if (!activeMailboxId) {
      setError(new Error("No active mailbox is available."));
      return;
    }
    if (!to.length || !message.trim()) {
      setError(new Error("Enter a recipient and a message."));
      return;
    }
    if (files.some((f) => f.size === 0 || f.size > 50 * 1024 * 1024)) {
      setError(
        new Error("Attachments must be nonempty and at most 50 MiB each."),
      );
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const attachments: UploadedAttachment[] = [];
      for (const file of files) {
        const existing = uploaded.get(file);
        if (existing) {
          attachments.push(existing);
          continue;
        }
        setProgress(`Uploading ${file.name}…`);
        const filename = file.name.trim();
        const contentType = file.type || "application/octet-stream";
        const uploadParams = new URLSearchParams({
          mailboxId: activeMailboxId,
          filename,
        });

        let response: Response;
        try {
          response = await fetch(
            `/api/v1/user/attachment/api?${uploadParams}`,
            {
              method: "PUT",
              headers: { "Content-Type": contentType },
              body: file,
            },
          );
        } catch {
          throw new Error(
            `Could not upload ${file.name}. Check your connection and try again.`,
          );
        }
        const uploadJson = await response.json().catch(() => null);
        if (!response.ok || uploadJson?.success !== true) {
          throw new Error(
            uploadJson?.error ??
              `Could not upload ${file.name} (HTTP ${response.status}).`,
          );
        }
        const attachment = {
          key: uploadJson.data.key as string,
          filename,
          contentType,
        };
        uploaded.set(file, attachment);
        attachments.push(attachment);
      }

      setProgress("Sending message…");
      await api("user/mail/api", {
        action: "send",
        mailboxId: activeMailboxId,
        ...(activeAddressId ? { fromAddressId: activeAddressId } : {}),
        to,
        replyTo: addresses("replyTo"),
        subject: String(form.get("subject") ?? ""),
        text: message,
        attachments,
      });

      await client.invalidateQueries({
        queryKey: ["messages", activeMailboxId],
      });
      await navigate({ to: "/" });
    } catch (err) {
      setError(
        err instanceof Error ? err : new Error("Could not send the message."),
      );
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <div className="grid overflow-hidden rounded-2xl border bg-card shadow-sm lg:h-[calc(100dvh-11rem)] lg:min-h-[32rem] lg:grid-cols-[14rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-5 border-b bg-muted p-4 lg:border-r lg:border-b-0">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full justify-start bg-card"
          disabled={busy}
          onClick={() => void navigate({ to: "/" })}
        >
          <ArrowLeft data-icon="inline-start" />
          Back to Inbox
        </Button>

        <div className="flex flex-col gap-1 px-1">
          <p className="text-xs font-semibold text-muted-foreground">
            Active Mailbox
          </p>
          <p className="flex items-center gap-2 text-sm font-medium">
            <Mail className="size-4 text-muted-foreground" />
            <span className="truncate">
              {selectedMailbox?.displayName || "Mailbox"}
            </span>
          </p>
        </div>
      </aside>

      <section className="flex min-w-0 flex-col lg:overflow-y-auto">
        <header className="flex items-center justify-between gap-4 border-b px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">New Message</h2>
            <p className="text-xs text-muted-foreground">
              Separate multiple recipients with commas.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void navigate({ to: "/" })}
          >
            Discard
          </Button>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col p-6">
          <FieldGroup className="flex-1">
            <ErrorNotice error={error} />

            <div className="grid gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="send-alias">From</FieldLabel>
                <NativeSelect
                  id="send-alias"
                  value={activeAddressId}
                  disabled={busy || sendableAddresses.length === 0}
                  onChange={(e) => setFromAddressId(e.target.value)}
                >
                  {sendableAddresses.length === 0 ? (
                    <NativeSelectOption value="">
                      No send-enabled alias
                    </NativeSelectOption>
                  ) : (
                    sendableAddresses.map((a) => (
                      <NativeSelectOption key={a.id} value={a.id}>
                        {mailDomain
                          ? `${a.localPart}@${mailDomain}`
                          : a.localPart}
                        {a.isPrimary ? " (Primary)" : ""}
                      </NativeSelectOption>
                    ))
                  )}
                </NativeSelect>
              </Field>

              <Field>
                <FieldLabel htmlFor="compose-to">To</FieldLabel>
                <Input
                  id="compose-to"
                  name="to"
                  type="email"
                  placeholder={
                    mailDomain
                      ? `recipient@${mailDomain}`
                      : "recipient@example.com"
                  }
                  multiple
                  required
                  disabled={busy}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="compose-reply">
                  Reply-To (optional)
                </FieldLabel>
                <Input
                  id="compose-reply"
                  name="replyTo"
                  type="email"
                  placeholder={
                    mailDomain ? `reply@${mailDomain}` : "reply@example.com"
                  }
                  multiple
                  disabled={busy}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="compose-subject">Subject</FieldLabel>
              <Input
                id="compose-subject"
                name="subject"
                placeholder="Subject"
                disabled={busy}
              />
            </Field>

            <Field className="flex-1">
              <FieldLabel htmlFor="compose-message">Message</FieldLabel>
              <Textarea
                id="compose-message"
                name="message"
                rows={10}
                placeholder="Write your message…"
                required
                disabled={busy}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="compose-files"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-xs font-medium shadow-2xs transition-colors hover:bg-accent"
                >
                  <Paperclip className="size-3.5" />
                  Attach files
                  <input
                    id="compose-files"
                    type="file"
                    multiple
                    disabled={busy}
                    className="sr-only"
                    onChange={(event) => {
                      uploaded.clear();
                      setFiles(Array.from(event.target.files ?? []));
                    }}
                  />
                </label>

                {files.map((f) => (
                  <span
                    key={`${f.name}-${f.size}`}
                    className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-xs"
                  >
                    <span className="max-w-44 truncate font-medium">
                      {f.name}
                    </span>
                    <span className="text-muted-foreground">
                      ({formatFileSize(f.size)})
                    </span>
                  </span>
                ))}

                <span role="status" className="text-sm text-muted-foreground">
                  {progress}
                </span>
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={busy || !selectedMailbox}
              >
                <Send data-icon="inline-start" />
                {busy ? "Sending…" : "Send message"}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </section>
    </div>
  );
}
