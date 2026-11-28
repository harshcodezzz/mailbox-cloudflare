import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  FolderPlus,
  Inbox,
  Mail,
  MailCheck,
  MailOpen,
  Paperclip,
  RefreshCw,
  SquarePen,
  Star,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { ErrorNotice } from "@/components/ErrorNotice";
import {
  api,
  ApiError,
  type Attachment,
  type Email,
  type Folder,
  type UserMailbox,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;

type EmailDetail = Email & {
  isStarred?: boolean;
  attachments?: Attachment[];
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentHref(att: Attachment, mailDomain?: string): string {
  if (att.downloadUrl) return att.downloadUrl;
  const key = att.storageKey.replace(/^\/+/, "");
  return mailDomain ? `https://cdn-cf.${mailDomain}/${key}` : `/${key}`;
}

function resolveCidImages(
  html: string,
  attachments?: Attachment[],
  mailDomain?: string,
): string {
  if (!attachments?.length) return html;
  let resolved = html;
  for (const att of attachments) {
    if (!att.contentId) continue;
    const cid = att.contentId.replace(/^<|>$/g, "");
    const href = getAttachmentHref(att, mailDomain);
    resolved = resolved.split(`cid:${cid}`).join(href);
  }
  return resolved;
}

interface MailPageProps {
  mailboxId: string;
  mailboxes: UserMailbox[];
  mailDomain?: string;
  onSelectMailbox: (id: string) => void;
  onExpired: () => void;
}

export function MailPage({
  mailboxId,
  mailboxes,
  mailDomain,
  onSelectMailbox,
  onExpired,
}: MailPageProps) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [folderId, setFolderId] = useState("");
  const [starredView, setStarredView] = useState(false);
  const [page, setPage] = useState(0);
  const [emailId, setEmailId] = useState("");
  const [preferPlainText, setPreferPlainText] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);

  const params = new URLSearchParams({ mailboxId });
  const folders = useQuery({
    queryKey: ["folders", mailboxId],
    enabled: Boolean(mailboxId),
    queryFn: () => api<{ folders: Folder[] }>(`user/folder/api?${params}`),
  });

  const folder =
    folders.data?.folders.find((item) => item.id === folderId) ??
    folders.data?.folders.find((item) => item.type === "INBOX") ??
    folders.data?.folders[0];

  const list = useQuery({
    queryKey: ["messages", mailboxId, starredView ? "starred" : folder?.id, page],
    enabled: Boolean(mailboxId && (starredView || folder)),
    queryFn: () =>
      api<{ emails: Email[] }>(
        `user/mail/api?${new URLSearchParams({
          mailboxId,
          action: starredView ? "starred" : "list",
          ...(starredView ? {} : { folderId: folder?.id ?? "" }),
          skip: String(page * PAGE_SIZE),
          take: String(PAGE_SIZE),
        })}`,
      ),
  });

  const message = useQuery({
    queryKey: ["message", mailboxId, emailId],
    enabled: Boolean(mailboxId && emailId),
    queryFn: async () => {
      const data = await api<{
        email: EmailDetail;
        body: { html: string | null; text: string | null };
      }>(
        `user/mail/api?${new URLSearchParams({
          mailboxId,
          action: "get",
          emailId,
        })}`,
      );
      void client.invalidateQueries({ queryKey: ["messages", mailboxId] });
      return data;
    },
  });

  const createFolder = useMutation({
    mutationFn: (name: string) =>
      api<{ folder: Folder }>("user/folder/api", {
        action: "create",
        mailboxId,
        name,
      }),
    onSuccess: async (data) => {
      setCreatingFolder(false);
      await client.invalidateQueries({ queryKey: ["folders", mailboxId] });
      selectFolder(data.folder.id);
    },
  });

  const deleteFolder = useMutation({
    mutationFn: (targetFolderId: string) =>
      api("user/folder/api", {
        action: "delete",
        mailboxId,
        folderId: targetFolderId,
      }),
    onSuccess: async (_data, deletedId) => {
      if (folderId === deletedId) {
        setFolderId("");
        setEmailId("");
      }
      await client.invalidateQueries({ queryKey: ["folders", mailboxId] });
    },
  });

  const moveEmail = useMutation({
    mutationFn: (targetFolderId: string) =>
      api("user/mail/api", {
        action: "move",
        mailboxId,
        emailId,
        folderId: targetFolderId,
      }),
    onSuccess: async () => {
      setEmailId("");
      await client.invalidateQueries({ queryKey: ["messages", mailboxId] });
    },
  });

  const markEmail = useMutation({
    mutationFn: (flags: { isRead?: boolean; isStarred?: boolean }) =>
      api("user/mail/api", {
        action: "mark",
        mailboxId,
        emailId,
        ...flags,
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["messages", mailboxId] }),
        client.invalidateQueries({ queryKey: ["message", mailboxId, emailId] }),
      ]);
    },
  });

  const deleteEmail = useMutation({
    mutationFn: () =>
      api("user/mail/api", {
        action: "delete",
        mailboxId,
        emailId,
      }),
    onSuccess: async () => {
      setEmailId("");
      await client.invalidateQueries({ queryKey: ["messages", mailboxId] });
    },
  });

  if (!mailboxId) {
    return (
      <Empty className="rounded-2xl border bg-card py-12">
        <EmptyHeader>
          <Mail aria-hidden="true" className="size-8 text-muted-foreground" />
          <EmptyTitle>No mailbox assigned to this account</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }

  const activeMailbox = mailboxes.find((m) => m.id === mailboxId);
  const primaryAlias =
    activeMailbox?.addresses.find((a) => a.isPrimary)?.localPart ??
    activeMailbox?.addresses[0]?.localPart;
  const error =
    folders.error ??
    list.error ??
    message.error ??
    createFolder.error ??
    deleteFolder.error ??
    moveEmail.error ??
    markEmail.error ??
    deleteEmail.error;

  function selectFolder(id: string) {
    setStarredView(false);
    setFolderId(id);
    setPage(0);
    setEmailId("");
  }

  function selectStarred() {
    setStarredView(true);
    setPage(0);
    setEmailId("");
  }

  function handleCreateFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(
      new FormData(event.currentTarget).get("folderName") ?? "",
    ).trim();
    if (!name) return;
    createFolder.mutate(name);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="truncate text-sm text-muted-foreground">
          {activeMailbox?.displayName || "Mailbox"}
          {primaryAlias
            ? ` · ${mailDomain ? `${primaryAlias}@${mailDomain}` : primaryAlias}`
            : ""}
        </p>
        {mailboxes.length > 1 && (
          <NativeSelect
            aria-label="Switch mailbox"
            value={mailboxId}
            onChange={(e) => {
              onSelectMailbox(e.target.value);
              setFolderId("");
              setPage(0);
              setEmailId("");
            }}
          >
            {mailboxes.map((m) => (
              <NativeSelectOption key={m.id} value={m.id}>
                {m.displayName || m.addresses[0]?.localPart || m.id}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
      </div>
      <ErrorNotice error={error} />
      {error instanceof ApiError && error.status === 401 && (
        <Button onClick={onExpired}>Sign in again</Button>
      )}
      {folders.isPending && <p role="status">Loading folders…</p>}
      {folders.isSuccess && (
        <div className="grid overflow-hidden rounded-2xl border bg-card shadow-sm lg:h-[calc(100dvh-11rem)] lg:min-h-[32rem] lg:grid-cols-[14rem_minmax(16rem,0.85fr)_minmax(0,1.4fr)]">
          <aside className="flex flex-col gap-4 border-b bg-muted p-4 lg:overflow-y-auto lg:border-r lg:border-b-0">
            <Button
              size="lg"
              className="w-full"
              onClick={() => void navigate({ to: "/send" })}
            >
              <SquarePen data-icon="inline-start" />
              Compose
            </Button>

            <nav aria-label="Folders" className="hidden flex-col gap-1 lg:flex">
              <div className="flex items-center justify-between px-2 pb-1">
                <h2 className="text-xs font-semibold text-muted-foreground">
                  Folders
                </h2>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="New folder"
                  onClick={() => setCreatingFolder((prev) => !prev)}
                >
                  <FolderPlus className="size-3.5" />
                </Button>
              </div>

              {creatingFolder && (
                <form
                  onSubmit={handleCreateFolder}
                  className="mb-2 flex gap-1.5 px-1"
                >
                  <Input
                    name="folderName"
                    placeholder="Folder name"
                    className="h-8 bg-card text-xs"
                    required
                    disabled={createFolder.isPending}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={createFolder.isPending}
                  >
                    Add
                  </Button>
                </form>
              )}

              <Button
                variant={starredView ? "secondary" : "ghost"}
                aria-current={starredView ? "true" : undefined}
                className="justify-start"
                onClick={selectStarred}
              >
                <Star data-icon="inline-start" />
                <span>Starred</span>
              </Button>

              {folders.data.folders.map((item) => (
                <div key={item.id} className="group flex items-center gap-1">
                  <Button
                    variant={
                      !starredView && folder?.id === item.id
                        ? "secondary"
                        : "ghost"
                    }
                    aria-current={
                      !starredView && folder?.id === item.id
                        ? "true"
                        : undefined
                    }
                    className="min-w-0 flex-1 justify-start"
                    onClick={() => selectFolder(item.id)}
                  >
                    {item.type === "INBOX" ? (
                      <Inbox data-icon="inline-start" />
                    ) : (
                      <FolderOpen data-icon="inline-start" />
                    )}
                    <span className="truncate">{item.name}</span>
                  </Button>
                  {item.type === "CUSTOM" && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Delete folder ${item.name}`}
                      className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                      disabled={deleteFolder.isPending}
                      onClick={() => deleteFolder.mutate(item.id)}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </Button>
                  )}
                </div>
              ))}
            </nav>

            {folder && (
              <Field className="lg:hidden">
                <FieldLabel htmlFor="folder">Folder</FieldLabel>
                <NativeSelect
                  id="folder"
                  value={folder.id}
                  onChange={(event) => selectFolder(event.target.value)}
                >
                  {folders.data.folders.map((item) => (
                    <NativeSelectOption key={item.id} value={item.id}>
                      {item.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            )}
          </aside>

          <section
            aria-label="Message list"
            className={cn(
              "min-w-0 flex-col lg:flex lg:min-h-0 lg:border-r",
              emailId ? "hidden" : "flex",
            )}
          >
            <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="truncate text-lg font-semibold">
                {starredView ? "Starred" : (folder?.name ?? "Mail")}
              </h2>
              <div className="flex gap-1">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Refresh messages"
                  disabled={list.isFetching || folders.isFetching}
                  onClick={() => {
                    void folders.refetch();
                    void list.refetch();
                  }}
                >
                  <RefreshCw
                    className={cn(
                      "size-4",
                      (list.isFetching || folders.isFetching) && "animate-spin",
                    )}
                  />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Previous page"
                  disabled={page === 0 || list.isFetching}
                  onClick={() => {
                    setPage(page - 1);
                    setEmailId("");
                  }}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Next page"
                  disabled={
                    list.data?.emails.length !== PAGE_SIZE || list.isFetching
                  }
                  onClick={() => {
                    setPage(page + 1);
                    setEmailId("");
                  }}
                >
                  <ChevronRight />
                </Button>
              </div>
            </header>
            <div className="flex flex-col gap-1 p-2 lg:min-h-0 lg:overflow-y-auto">
              {!folder && (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No folders yet</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              )}
              {folder && list.isPending && (
                <p className="p-3 text-sm text-muted-foreground" role="status">
                  Loading messages…
                </p>
              )}
              {list.isSuccess && !list.data.emails.length && (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No messages on this page</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              )}
              {list.data?.emails.map((email) => (
                <Button
                  key={email.id}
                  variant={email.id === emailId ? "secondary" : "ghost"}
                  aria-pressed={email.id === emailId}
                  className="h-auto min-w-0 justify-start px-3 py-3 text-left"
                  onClick={() => setEmailId(email.id)}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate">{email.fromAddress}</span>
                      <time
                        className="shrink-0 text-xs text-muted-foreground"
                        dateTime={email.sortAt}
                      >
                        {new Date(email.sortAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </time>
                    </span>
                    <span
                      className={cn(
                        "flex items-center gap-1.5 truncate",
                        !email.isRead && "font-semibold",
                      )}
                    >
                      {email.isStarred && (
                        <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-500" />
                      )}
                      {email.hasAttachments && (
                        <Paperclip
                          aria-label="Has attachments"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      )}
                      <span className="truncate">
                        {email.isRead ? "" : "Unread · "}
                        {email.subject || "(No subject)"}
                      </span>
                    </span>
                    {email.snippet && (
                      <span className="truncate text-xs text-muted-foreground">
                        {email.snippet}
                      </span>
                    )}
                  </span>
                </Button>
              ))}
            </div>
          </section>

          <section
            aria-label="Reading pane"
            className={cn(
              "min-w-0 lg:block lg:overflow-y-auto",
              !emailId && "hidden",
            )}
          >
            <div className="flex h-full flex-col gap-5 p-5 sm:p-7">
              {emailId && (
                <Button
                  variant="ghost"
                  className="self-start lg:hidden"
                  onClick={() => setEmailId("")}
                >
                  <ArrowLeft data-icon="inline-start" />
                  Back to messages
                </Button>
              )}
              {!emailId && (
                <Empty className="my-auto">
                  <EmptyHeader>
                    <Mail
                      aria-hidden="true"
                      className="size-8 text-muted-foreground"
                    />
                    <EmptyTitle>Select a message to read it</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              )}
              {emailId && message.isPending && (
                <p role="status">Loading message…</p>
              )}
              {message.data && (
                <article
                  key={message.data.email.id}
                  className="animate-page-enter flex flex-col gap-6"
                >
                  <header className="flex flex-col gap-3 border-b pb-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-2xl font-semibold tracking-tight wrap-anywhere">
                        {message.data.email.subject || "(No subject)"}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={markEmail.isPending}
                          onClick={() =>
                            markEmail.mutate({
                              isRead: !message.data.email.isRead,
                            })
                          }
                        >
                          {message.data.email.isRead ? (
                            <MailOpen data-icon="inline-start" />
                          ) : (
                            <MailCheck data-icon="inline-start" />
                          )}
                          {message.data.email.isRead
                            ? "Mark unread"
                            : "Mark read"}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant={
                            message.data.email.isStarred
                              ? "secondary"
                              : "outline"
                          }
                          aria-label="Toggle star"
                          disabled={markEmail.isPending}
                          onClick={() =>
                            markEmail.mutate({
                              isStarred: !message.data.email.isStarred,
                            })
                          }
                        >
                          <Star
                            className={cn(
                              "size-4",
                              message.data.email.isStarred &&
                                "fill-amber-400 text-amber-500",
                            )}
                          />
                        </Button>
                        {message.data.email.direction !== "OUTBOUND" &&
                          folder?.type !== "SENT" && (
                            <NativeSelect
                              aria-label="Move to folder"
                              value={folder?.id ?? ""}
                              disabled={moveEmail.isPending}
                              onChange={(e) => {
                                if (
                                  e.target.value &&
                                  e.target.value !== folder?.id
                                ) {
                                  moveEmail.mutate(e.target.value);
                                }
                              }}
                            >
                              {folders.data.folders
                                .filter((f) => f.type !== "SENT")
                                .map((f) => (
                                  <NativeSelectOption key={f.id} value={f.id}>
                                    Move: {f.name}
                                  </NativeSelectOption>
                                ))}
                            </NativeSelect>
                          )}
                        <Button
                          size="icon-sm"
                          variant="destructive"
                          aria-label="Delete message"
                          disabled={deleteEmail.isPending}
                          onClick={() => deleteEmail.mutate()}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground wrap-anywhere">
                      {message.data.email.fromAddress} ·{" "}
                      {new Date(message.data.email.sortAt).toLocaleString()}
                    </p>
                  </header>
                  {message.data.body.html && !preferPlainText ? (
                    <div className="flex flex-col gap-2">
                      {message.data.body.text && (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setPreferPlainText(true)}
                          >
                            View plain text
                          </Button>
                        </div>
                      )}
                      <iframe
                        sandbox=""
                        title={
                          message.data.email.subject || "Email HTML content"
                        }
                        srcDoc={resolveCidImages(
                          message.data.body.html,
                          message.data.email.attachments,
                          mailDomain,
                        )}
                        className="h-[28rem] w-full rounded-lg border bg-white sm:h-[34rem]"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {message.data.body.html && (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setPreferPlainText(false)}
                          >
                            View HTML
                          </Button>
                        </div>
                      )}
                      <p className="whitespace-pre-wrap wrap-anywhere leading-7">
                        {message.data.body.text ||
                          message.data.email.snippet ||
                          "No preview is available."}
                      </p>
                    </div>
                  )}
                  {message.data.email.attachments &&
                    message.data.email.attachments.length > 0 && (
                      <section
                        aria-label="Attachments"
                        className="flex flex-col gap-3 border-t pt-5"
                      >
                        <h3 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                          <Paperclip className="size-4" />
                          Attachments ({message.data.email.attachments.length})
                        </h3>
                        <ul className="grid gap-3 sm:grid-cols-2">
                          {message.data.email.attachments.map((att) => {
                            const href = getAttachmentHref(att, mailDomain);
                            const isImage =
                              att.contentType.startsWith("image/");
                            const isVideo =
                              att.contentType.startsWith("video/");
                            const isAudio =
                              att.contentType.startsWith("audio/");

                            return (
                              <li
                                key={att.id}
                                className="flex flex-col overflow-hidden rounded-lg border bg-muted/40"
                              >
                                {isImage && (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block border-b bg-muted/20 p-2"
                                  >
                                    <img
                                      src={href}
                                      alt={att.filename}
                                      loading="lazy"
                                      className="max-h-64 w-full rounded object-contain"
                                    />
                                  </a>
                                )}
                                {isVideo && (
                                  <div className="border-b bg-black">
                                    <video
                                      src={href}
                                      controls
                                      preload="metadata"
                                      className="max-h-64 w-full"
                                    />
                                  </div>
                                )}
                                {isAudio && (
                                  <div className="border-b p-3">
                                    <audio
                                      src={href}
                                      controls
                                      preload="metadata"
                                      className="w-full"
                                    />
                                  </div>
                                )}
                                <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                                  <span className="flex min-w-0 items-center gap-2">
                                    <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                                    <span className="min-w-0">
                                      <span className="block truncate font-medium">
                                        {att.filename}
                                      </span>
                                      <span className="block truncate text-xs text-muted-foreground">
                                        {formatFileSize(att.size)} ·{" "}
                                        {att.contentType}
                                      </span>
                                    </span>
                                  </span>
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={att.filename}
                                    aria-label={`Download ${att.filename}`}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted"
                                  >
                                    <Download className="size-3.5" />
                                    Download
                                  </a>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    )}
                </article>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
