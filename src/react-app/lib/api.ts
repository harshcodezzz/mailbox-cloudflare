export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(route: string, body?: object): Promise<T> {
  const response = await fetch(
    `/api/v1/${route}`,
    body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    throw new ApiError(
      result?.error ?? "The mailbox service could not complete the request.",
      response.status,
    );
  }
  return result.data as T;
}

export type SessionUser = {
  id: string;
  externalId: string;
  role: "SUPER_ADMIN" | "ADMIN" | "USER";
  needsOnboarding?: boolean;
  recoveryEmail?: string | null;
  hasRecoveryEmail?: boolean;
  hasTotp?: boolean;
};

export type UserSessionItem = {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
};

export type UserMailboxAddress = {
  id: string;
  localPart: string;
  isPrimary: boolean;
  canSend: boolean;
};

export type UserMailbox = {
  id: string;
  displayName: string | null;
  addresses: UserMailboxAddress[];
};

export type SessionResponse = {
  brandName: string;
  mailDomain: string;
  currentSessionId: string;
  user: SessionUser;
  mailboxes: UserMailbox[];
  sessions: UserSessionItem[];
};

export type Folder = {
  id: string;
  name: string;
  type: string;
};

export type Attachment = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  storageKey: string;
  contentId?: string | null;
  disposition?: "INLINE" | "ATTACHMENT";
  downloadUrl?: string;
};

export type Email = {
  id: string;
  subject: string | null;
  fromAddress: string;
  snippet: string | null;
  sortAt: string;
  isRead: boolean;
  isStarred?: boolean;
  hasAttachments?: boolean;
  direction?: "INBOUND" | "OUTBOUND";
};
