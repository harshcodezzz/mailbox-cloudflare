import { WORKER_CONFIG } from "../config";

const {
  loginIpMaxAttempts: DEFAULT_IP_MAX_ATTEMPTS,
  loginAccountMaxAttempts: DEFAULT_ACCOUNT_MAX_ATTEMPTS,
  loginWindowSeconds: DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  minKvTtlSeconds: MIN_KV_TTL_SECONDS,
} = WORKER_CONFIG.rateLimit;

export interface RateLimitOptions {
  ipMaxAttempts?: number;
  accountMaxAttempts?: number;
  windowSeconds?: number;
}

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

async function consumeRateLimitBucket(
  kv: KVNamespace,
  key: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const existing = await kv.get<RateLimitRecord>(key, "json");

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowSeconds * 1000;
    await kv.put(key, JSON.stringify({ count: 1, resetAt }), {
      expirationTtl: Math.max(MIN_KV_TTL_SECONDS, windowSeconds),
    });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (existing.count >= maxAttempts) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  const remainingTtl = Math.max(
    MIN_KV_TTL_SECONDS,
    Math.ceil((existing.resetAt - now) / 1000),
  );
  await kv.put(
    key,
    JSON.stringify({ count: existing.count + 1, resetAt: existing.resetAt }),
    { expirationTtl: remainingTtl },
  );

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function checkLoginRateLimit(
  kv: KVNamespace,
  ip: string,
  accountIdentifier?: string,
  options?: RateLimitOptions,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const ipMax = options?.ipMaxAttempts ?? DEFAULT_IP_MAX_ATTEMPTS;
  const accountMax =
    options?.accountMaxAttempts ?? DEFAULT_ACCOUNT_MAX_ATTEMPTS;
  const windowSeconds =
    options?.windowSeconds ?? DEFAULT_RATE_LIMIT_WINDOW_SECONDS;

  const ipResult = await consumeRateLimitBucket(
    kv,
    `rl:login:ip:${ip}`,
    ipMax,
    windowSeconds,
  );
  if (!ipResult.allowed) {
    return ipResult;
  }

  if (accountIdentifier) {
    const normalized = accountIdentifier.trim().toLowerCase();
    if (normalized) {
      return consumeRateLimitBucket(
        kv,
        `rl:login:acct:${normalized}`,
        accountMax,
        windowSeconds,
      );
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
