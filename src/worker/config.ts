export const WORKER_CONFIG = {
  password: {
    pbkdf2Iterations: 100_000,
    saltBytes: 16,
    keyBits: 256,
    minLength: 8,
    generatedLength: 20,
  },
  session: {
    tokenBytes: 32,
    rawTokenRegex: /^[a-f0-9]{64}$/,
    kvKeyPrefix: "session:",
    cookieName: "mail-session",
    minTtlSeconds: 60,
    maxTtlSeconds: 60 * 60 * 24 * 30,
    defaultTtlSeconds: 60 * 60 * 24 * 7,
  },
  auth: {
    stateChangingMethods: new Set(["POST", "PUT", "PATCH", "DELETE"]),
  },
  rateLimit: {
    loginIpMaxAttempts: 20,
    loginAccountMaxAttempts: 10,
    loginWindowSeconds: 60 * 15,
    minKvTtlSeconds: 60,
  },
  storage: {
    cdnBucket: "cdn",
    mailboxBucket: "mailbox",
    defaultPresignTtlSeconds: 900,
    maxPresignTtlSeconds: 60 * 60 * 24 * 7,
    maxUploadSizeBytes: 50 * 1024 * 1024,
  },
  pagination: {
    defaultLimit: 50,
    maxLimit: 200,
  },
  mail: {
    snippetLength: 140,
  },
  analytics: {
    defaultDays: 30,
  },
  support: {
    localPart: "support",
  },
} as const;
