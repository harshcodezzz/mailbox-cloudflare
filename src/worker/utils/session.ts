import type { Role } from "../../generated/prisma/client";
import { WORKER_CONFIG } from "../config";
import {
  createSessionRepo,
  createUserRepo,
  type DbClient,
  type PublicSession,
} from "../repo";
import { hashPassword, verifyPassword } from "./password";

const {
  tokenBytes: TOKEN_BYTES,
  rawTokenRegex: RAW_TOKEN_REGEX,
  kvKeyPrefix: SESSION_KEY_PREFIX,
  minTtlSeconds: MIN_SESSION_TTL_SECONDS,
  maxTtlSeconds: MAX_SESSION_TTL_SECONDS,
  defaultTtlSeconds: DEFAULT_SESSION_TTL_SECONDS,
} = WORKER_CONFIG.session;

export interface CreateSessionOptions {
  ttlSeconds?: number;
  ipAddress?: string;
  userAgent?: string;
}

export interface LoginInput {
  id?: string;
  externalId?: string;
  password: string;
}

export interface KvSessionData {
  sessionId: string;
  userId: string;
  externalId: string;
  sessionVersion: number;
  expiresAt: number;
  createdAt: number;
}

export interface CreatedSession {
  id: string;
  userId: string;
  sessionVersion: number;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface CreateSessionResult {
  token: string;
  session: CreatedSession;
}

export interface ValidatedSession {
  sessionId: string;
  userId: string;
  externalId: string;
  role: Role;
  expiresAt: number;
}

export interface BulkRevocationResult {
  deletedCount: number;
  failedCount: number;
}

export interface AuthResult {
  token: string;
  session: CreatedSession;
  user: {
    id: string;
    externalId: string;
    role: Role;
  };
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isValidSessionToken(token: string): boolean {
  return RAW_TOKEN_REGEX.test(token);
}

export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return toHex(new Uint8Array(digest));
}

function sessionKey(tokenHash: string): string {
  return `${SESSION_KEY_PREFIX}${tokenHash}`;
}

export function validateTtlSeconds(ttlSeconds?: number): number {
  const ttl = ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  if (
    !Number.isFinite(ttl) ||
    !Number.isInteger(ttl) ||
    ttl < MIN_SESSION_TTL_SECONDS ||
    ttl > MAX_SESSION_TTL_SECONDS
  ) {
    throw new RangeError(
      `Session TTL must be an integer between ${MIN_SESSION_TTL_SECONDS} and ${MAX_SESSION_TTL_SECONDS} seconds`,
    );
  }
  return ttl;
}

export async function createSession(
  db: DbClient,
  kv: KVNamespace,
  user: { id: string; externalId: string; sessionVersion: number },
  options?: CreateSessionOptions,
): Promise<CreateSessionResult> {
  const ttlSeconds = validateTtlSeconds(options?.ttlSeconds);
  const token = toHex(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
  const tokenHash = await hashSessionToken(token);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  const sessionRepo = createSessionRepo(db);
  const session = await sessionRepo.create({
    tokenHash,
    sessionVersion: user.sessionVersion,
    expiresAt,
    ipAddress: options?.ipAddress,
    userAgent: options?.userAgent,
    userId: user.id,
  });

  const kvData: KvSessionData = {
    sessionId: session.id,
    userId: user.id,
    externalId: user.externalId,
    sessionVersion: user.sessionVersion,
    expiresAt: expiresAt.getTime(),
    createdAt: session.createdAt.getTime(),
  };

  try {
    await kv.put(sessionKey(tokenHash), JSON.stringify(kvData), {
      expirationTtl: ttlSeconds,
    });
  } catch (error) {
    await sessionRepo.deleteById(session.id).catch((rollbackError) => {
      console.error("Failed to roll back D1 session after KV write failure", {
        sessionId: session.id,
        error:
          rollbackError instanceof Error
            ? rollbackError.message
            : "Unknown error",
      });
    });
    throw error;
  }

  return { token, session };
}

export async function getSession(
  kv: KVNamespace,
  token: string,
): Promise<KvSessionData | null> {
  if (!isValidSessionToken(token)) {
    return null;
  }

  const tokenHash = await hashSessionToken(token);
  const session = await kv.get<KvSessionData>(sessionKey(tokenHash), "json");

  if (!session || session.expiresAt <= Date.now()) {
    return null;
  }

  return session;
}

export async function validateSession(
  db: DbClient,
  kv: KVNamespace,
  token: string,
): Promise<ValidatedSession | null> {
  const kvSession = await getSession(kv, token);
  if (!kvSession) {
    return null;
  }

  const tokenHash = await hashSessionToken(token);
  const dbSession = await createSessionRepo(db).findActiveByTokenHash(
    tokenHash,
  );

  if (
    !dbSession ||
    dbSession.id !== kvSession.sessionId ||
    !dbSession.user.isActive ||
    dbSession.sessionVersion !== dbSession.user.sessionVersion ||
    dbSession.sessionVersion !== kvSession.sessionVersion
  ) {
    return null;
  }

  return {
    sessionId: dbSession.id,
    userId: dbSession.user.id,
    externalId: dbSession.user.externalId,
    role: dbSession.user.role,
    expiresAt: dbSession.expiresAt.getTime(),
  };
}

export async function getAllSession(
  db: DbClient,
  userId: string,
): Promise<PublicSession[]> {
  if (!userId) {
    return [];
  }

  return createSessionRepo(db).listPublicByUserId(userId);
}

export async function revokeSession(
  db: DbClient,
  kv: KVNamespace,
  token: string,
): Promise<void> {
  if (!isValidSessionToken(token)) {
    return;
  }

  const tokenHash = await hashSessionToken(token);
  await kv.delete(sessionKey(tokenHash));
  await createSessionRepo(db).deleteByTokenHash(tokenHash);
}

export async function revokeSessionById(
  db: DbClient,
  kv: KVNamespace,
  sessionId: string,
  userId: string,
): Promise<boolean> {
  if (!sessionId || !userId) {
    return false;
  }

  const sessionRepo = createSessionRepo(db);
  const existing = await sessionRepo.findByIdAndUserId(sessionId, userId);
  if (!existing) {
    return false;
  }

  await kv.delete(sessionKey(existing.tokenHash));
  await sessionRepo.deleteById(existing.id);
  return true;
}

async function revokeSessionBatch(
  db: DbClient,
  kv: KVNamespace,
  sessions: Array<{ id: string; tokenHash: string }>,
): Promise<BulkRevocationResult> {
  if (sessions.length === 0) {
    return { deletedCount: 0, failedCount: 0 };
  }

  const results = await Promise.allSettled(
    sessions.map((s) => kv.delete(sessionKey(s.tokenHash))),
  );

  const succeededIds: string[] = [];
  let failedCount = 0;

  results.forEach((res, idx) => {
    if (res.status === "fulfilled") {
      succeededIds.push(sessions[idx].id);
    } else {
      failedCount += 1;
    }
  });

  // Only delete D1 rows whose KV keys were deleted so retries can clean up failures.
  const dbResult = await createSessionRepo(db).deleteByIds(succeededIds);
  return {
    deletedCount: dbResult.count,
    failedCount,
  };
}

export async function deleteAllExcept(
  db: DbClient,
  kv: KVNamespace,
  userId: string,
  exceptSessionId: string,
): Promise<BulkRevocationResult> {
  if (!userId) {
    return { deletedCount: 0, failedCount: 0 };
  }

  const sessions = await createSessionRepo(db).findActiveByUserIdInternal(
    userId,
  );
  const toDelete = sessions.filter((s) => s.id !== exceptSessionId);

  return revokeSessionBatch(db, kv, toDelete);
}

export async function revokeAllSessions(
  db: DbClient,
  kv: KVNamespace,
  userId: string,
  options?: { skipVersionBump?: boolean },
): Promise<BulkRevocationResult> {
  if (!userId) {
    return { deletedCount: 0, failedCount: 0 };
  }

  if (!options?.skipVersionBump) {
    await createUserRepo(db).incrementSessionVersion(userId);
  }

  const sessions = await createSessionRepo(db).findActiveByUserIdInternal(
    userId,
  );
  return revokeSessionBatch(db, kv, sessions);
}

export async function changePassword(
  db: DbClient,
  kv: KVNamespace,
  userId: string,
  newPassword: string,
): Promise<BulkRevocationResult> {
  const newHash = await hashPassword(newPassword);
  await createUserRepo(db).updatePasswordAndBumpSessionVersion(userId, newHash);
  return revokeAllSessions(db, kv, userId, { skipVersionBump: true });
}

export async function deactivateAccount(
  db: DbClient,
  kv: KVNamespace,
  userId: string,
): Promise<BulkRevocationResult> {
  await createUserRepo(db).deactivateAndBumpSessionVersion(userId);
  return revokeAllSessions(db, kv, userId, { skipVersionBump: true });
}

export async function deleteAccount(
  db: DbClient,
  kv: KVNamespace,
  userId: string,
): Promise<BulkRevocationResult> {
  // Prisma cascade deletes D1 sessions only, so revoke KV entries first.
  const revocation = await revokeAllSessions(db, kv, userId, {
    skipVersionBump: true,
  });
  await createUserRepo(db).delete(userId);
  return revocation;
}

export interface VerifiedUserCredentials {
  id: string;
  externalId: string;
  role: Role;
  sessionVersion: number;
  recoveryTotpSecret: string | null;
}

export async function verifyUserCredentials(
  db: DbClient,
  input: LoginInput,
): Promise<VerifiedUserCredentials | null> {
  if (!input.password || (!input.id && !input.externalId)) {
    return null;
  }

  const userRepo = createUserRepo(db);
  const user = input.id
    ? await userRepo.findById(input.id)
    : await userRepo.findByExternalId(input.externalId!);

  if (!user || !user.isActive || !user.passwordHash) {
    return null;
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    return null;
  }

  const latest = await userRepo.findAuthStateById(user.id);
  if (
    !latest ||
    !latest.isActive ||
    latest.sessionVersion !== user.sessionVersion
  ) {
    return null;
  }

  return {
    id: latest.id,
    externalId: latest.externalId,
    role: latest.role,
    sessionVersion: latest.sessionVersion,
    recoveryTotpSecret: user.recoveryTotpSecret,
  };
}

export async function authenticateUser(
  db: DbClient,
  kv: KVNamespace,
  input: LoginInput,
  options?: CreateSessionOptions,
): Promise<AuthResult | null> {
  const verified = await verifyUserCredentials(db, input);
  if (!verified) {
    return null;
  }

  const { token, session } = await createSession(
    db,
    kv,
    {
      id: verified.id,
      externalId: verified.externalId,
      sessionVersion: verified.sessionVersion,
    },
    options,
  );

  return {
    token,
    session,
    user: {
      id: verified.id,
      externalId: verified.externalId,
      role: verified.role,
    },
  };
}
