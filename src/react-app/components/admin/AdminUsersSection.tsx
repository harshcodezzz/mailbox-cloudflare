import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { ErrorNotice } from "@/components/ErrorNotice";
import { api } from "@/lib/api";

type AdminUser = {
  id: string;
  externalId: string;
  isActive: boolean;
  role: "SUPER_ADMIN" | "ADMIN" | "USER";
  sessionVersion: number;
  createdAt: string;
};

type UserDetail = AdminUser & {
  mailboxes: Array<{
    id: string;
    displayName: string | null;
    isActive: boolean;
    addresses: Array<{
      id: string;
      localPart: string;
      isPrimary: boolean;
      canSend: boolean;
    }>;
  }>;
};

export function AdminUsersSection() {
  const client = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState("");
  const [generatedCreds, setGeneratedCreds] = useState<{
    userId: string;
    password: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  async function copyPassword(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const users = useQuery({
    queryKey: ["admin-users"],
    queryFn: () =>
      api<{ users: AdminUser[] }>("admin/user/api?action=users&take=100"),
  });

  const userDetail = useQuery({
    queryKey: ["admin-user-detail", selectedUserId],
    enabled: Boolean(selectedUserId),
    queryFn: () =>
      api<UserDetail>(`admin/user/api?action=user&userId=${selectedUserId}`),
  });

  const invalidateUsers = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["admin-users"] }),
      client.invalidateQueries({ queryKey: ["admin-user-detail"] }),
      client.invalidateQueries({ queryKey: ["admin-audits"] }),
    ]);
  };

  const createUser = useMutation({
    mutationFn: (payload: object) =>
      api<{
        user: { id: string };
        generatedPassword?: string;
        emailSent?: boolean;
      }>("admin/user/api", payload),
    onSuccess: async (data) => {
      if (data.generatedPassword) {
        setCopied(false);
        setGeneratedCreds({
          userId: data.user.id,
          password: data.generatedPassword,
        });
      }
      await invalidateUsers();
    },
  });

  const updateUser = useMutation({
    mutationFn: (payload: object) => api("admin/user/api", payload),
    onSuccess: invalidateUsers,
  });

  const deleteUser = useMutation({
    mutationFn: (userId: string) =>
      api("admin/user/api", { action: "delete-user", userId }),
    onSuccess: async (_data, userId) => {
      if (selectedUserId === userId) setSelectedUserId("");
      await invalidateUsers();
    },
  });

  const regenPassword = useMutation({
    mutationFn: (userId: string) =>
      api<{ userId: string; password: string }>("admin/user/api", {
        action: "regen-password",
        userId,
      }),
    onSuccess: async (data) => {
      setCopied(false);
      setGeneratedCreds({ userId: data.userId, password: data.password });
      await invalidateUsers();
    },
  });

  const createMailbox = useMutation({
    mutationFn: (payload: object) => api("admin/mailbox/api", payload),
    onSuccess: invalidateUsers,
  });

  const createAlias = useMutation({
    mutationFn: (payload: object) => api("admin/alias/api", payload),
    onSuccess: invalidateUsers,
  });

  function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const externalId = String(form.get("externalId") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const role = String(form.get("role") ?? "USER");
    const mailboxLocalPart = String(form.get("mailboxLocalPart") ?? "").trim();
    const mailboxDisplayName = String(
      form.get("mailboxDisplayName") ?? "",
    ).trim();
    const notifyEmail = String(form.get("notifyEmail") ?? "").trim();
    createUser.mutate(
      {
        action: "create-user",
        externalId,
        password: password || undefined,
        role,
        ...(mailboxLocalPart ? { mailboxLocalPart } : {}),
        ...(mailboxDisplayName ? { mailboxDisplayName } : {}),
        ...(notifyEmail ? { notifyEmail } : {}),
      },
      { onSuccess: () => event.currentTarget.reset() },
    );
  }

  function handleCreateMailbox(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUserId) return;
    const form = new FormData(event.currentTarget);
    createMailbox.mutate(
      {
        action: "create-mailbox",
        userId: selectedUserId,
        displayName: String(form.get("displayName") ?? "").trim() || undefined,
      },
      { onSuccess: () => event.currentTarget.reset() },
    );
  }

  function handleCreateAlias(
    event: FormEvent<HTMLFormElement>,
    mailboxId: string,
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    createAlias.mutate(
      {
        action: "create-alias",
        mailboxId,
        localPart: String(form.get("localPart") ?? "").trim(),
        isPrimary: true,
        isActive: true,
        canSend: true,
      },
      { onSuccess: () => event.currentTarget.reset() },
    );
  }

  const mutationError =
    createUser.error ??
    updateUser.error ??
    deleteUser.error ??
    regenPassword.error ??
    createMailbox.error ??
    createAlias.error;

  return (
    <div className="flex flex-col gap-4">
      <ErrorNotice error={users.error ?? mutationError} />

      {generatedCreds && (
        <Alert role="status">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              New password for{" "}
              <strong>
                {users.data?.users.find((u) => u.id === generatedCreds.userId)
                  ?.externalId ?? generatedCreds.userId}
              </strong>
              :{" "}
              <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs select-all">
                {generatedCreds.password}
              </code>
            </span>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void copyPassword(generatedCreds.password)}
              >
                {copied ? "Copied!" : "Copy password"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setGeneratedCreds(null)}
              >
                Dismiss
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Create user</CardTitle>
          <CardDescription>
            Add a new mailbox or administrator account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateUser}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="new-ext-id">External ID</FieldLabel>
                <Input
                  id="new-ext-id"
                  name="externalId"
                  placeholder="jane_doe"
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-password">
                  Password (optional)
                </FieldLabel>
                <Input id="new-password" name="password" type="password" />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-role">Role</FieldLabel>
                <NativeSelect id="new-role" name="role" defaultValue="USER">
                  <NativeSelectOption value="USER">USER</NativeSelectOption>
                  <NativeSelectOption value="ADMIN">ADMIN</NativeSelectOption>
                  <NativeSelectOption value="SUPER_ADMIN">
                    SUPER_ADMIN
                  </NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="new-mb-local">
                  Mailbox address (optional)
                </FieldLabel>
                <Input
                  id="new-mb-local"
                  name="mailboxLocalPart"
                  placeholder="jane"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-mb-name">
                  Mailbox display name (optional)
                </FieldLabel>
                <Input
                  id="new-mb-name"
                  name="mailboxDisplayName"
                  placeholder="Jane Doe"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-notify-email">
                  Send credentials to email (optional)
                </FieldLabel>
                <Input
                  id="new-notify-email"
                  name="notifyEmail"
                  type="email"
                  placeholder="jane@gmail.com"
                />
              </Field>
              <div className="flex items-end">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={createUser.isPending}
                >
                  {createUser.isPending ? "Creating…" : "Create user"}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>All users</CardTitle>
          <CardDescription>
            {users.data?.users.length ?? 0} total accounts
          </CardDescription>
        </CardHeader>
        <CardContent>
          {users.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading users…
            </p>
          ) : !users.data?.users.length ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No users found</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y">
              {users.data.users.map((u) => (
                <div key={u.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {u.externalId}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          · {u.isActive ? "Active" : "Inactive"}
                        </span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        ID: {u.id}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <NativeSelect
                        aria-label={`Role for ${u.externalId}`}
                        value={u.role}
                        disabled={updateUser.isPending}
                        onChange={(e) =>
                          updateUser.mutate({
                            action: "update-user",
                            userId: u.id,
                            role: e.target.value,
                          })
                        }
                      >
                        <NativeSelectOption value="USER">USER</NativeSelectOption>
                        <NativeSelectOption value="ADMIN">
                          ADMIN
                        </NativeSelectOption>
                        <NativeSelectOption value="SUPER_ADMIN">
                          SUPER_ADMIN
                        </NativeSelectOption>
                      </NativeSelect>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={updateUser.isPending}
                        onClick={() =>
                          updateUser.mutate({
                            action: "update-user",
                            userId: u.id,
                            isActive: !u.isActive,
                          })
                        }
                      >
                        {u.isActive ? "Deactivate" : "Activate"}
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={regenPassword.isPending}
                        onClick={() => regenPassword.mutate(u.id)}
                      >
                        Regen password
                      </Button>

                      <Button
                        size="sm"
                        variant={
                          selectedUserId === u.id ? "secondary" : "outline"
                        }
                        onClick={() =>
                          setSelectedUserId(selectedUserId === u.id ? "" : u.id)
                        }
                      >
                        Mailboxes
                      </Button>

                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={deleteUser.isPending}
                        onClick={() => deleteUser.mutate(u.id)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                  {generatedCreds?.userId === u.id && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                      <span>
                        New password for <strong>{u.externalId}</strong>:{" "}
                        <code className="rounded bg-background px-2 py-0.5 font-mono select-all">
                          {generatedCreds.password}
                        </code>
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void copyPassword(generatedCreds.password)
                          }
                        >
                          {copied ? "Copied!" : "Copy password"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setGeneratedCreds(null)}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {selectedUserId && userDetail.data && (
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Mailboxes for {userDetail.data.externalId}</CardTitle>
            <CardDescription>
              Create mailboxes and send-enabled aliases for this user.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <form
              onSubmit={handleCreateMailbox}
              className="flex flex-wrap items-end gap-3"
            >
              <Field className="min-w-48 flex-1">
                <FieldLabel htmlFor="mb-display">Display name</FieldLabel>
                <Input
                  id="mb-display"
                  name="displayName"
                  placeholder="Primary Mailbox"
                />
              </Field>
              <Button type="submit" disabled={createMailbox.isPending}>
                Create mailbox
              </Button>
            </form>

            {userDetail.data.mailboxes.map((mb) => (
              <div
                key={mb.id}
                className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {mb.displayName || "Unnamed mailbox"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      ID: {mb.id}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {mb.addresses.map((a) => (
                      <span
                        key={a.id}
                        className="rounded-md bg-card px-2 py-0.5 text-xs border"
                      >
                        {a.localPart}
                        {a.isPrimary ? " (primary)" : ""}
                      </span>
                    ))}
                  </div>
                </div>
                <form
                  onSubmit={(e) => handleCreateAlias(e, mb.id)}
                  className="flex flex-wrap items-end gap-2"
                >
                  <FieldGroup className="flex-1">
                    <Field>
                      <FieldLabel htmlFor={`alias-${mb.id}`}>
                        New alias localPart
                      </FieldLabel>
                      <Input
                        id={`alias-${mb.id}`}
                        name="localPart"
                        placeholder="support"
                        required
                      />
                    </Field>
                  </FieldGroup>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={createAlias.isPending}
                  >
                    Add alias
                  </Button>
                </form>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
