import { WORKER_CONFIG } from "../config";

const {
  cdnBucket: DEFAULT_CDN_BUCKET,
  defaultPresignTtlSeconds: DEFAULT_PRESIGN_TTL_SECONDS,
  maxPresignTtlSeconds: MAX_PRESIGN_TTL_SECONDS,
  maxUploadSizeBytes: MAX_UPLOAD_SIZE_BYTES_VALUE,
} = WORKER_CONFIG.storage;

export const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_BYTES_VALUE;

export interface R2PresignConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket?: string;
}

export interface PresignOptions {
  method?: "PUT" | "GET";
  expiresInSeconds?: number;
  contentType?: string;
  contentLength?: number;
}

export interface AttachmentUploadUrlInput {
  mailboxId: string;
  emailId: string;
  attachmentId: string;
  filename: string;
  contentType?: string;
  contentLength?: number;
  expiresInSeconds?: number;
}

export type MailPart = "raw" | "html" | "text" | "headers";

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(view, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(data: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(data),
  );
  return toHex(digest);
}

async function hmacSha256(
  key: BufferSource,
  data: string,
): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
}

function encodeR2Key(key: string): string {
  return key
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function sanitizeFilename(filename: string): string {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 128) || "file";
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

/**
 * Generates an AWS SigV4 presigned URL for Cloudflare R2 (S3-compatible).
 * Defaults to PUT on the CDN bucket.
 */
export async function createPresignedUrl(
  config: R2PresignConfig,
  key: string,
  options?: PresignOptions,
): Promise<{ url: string; key: string; bucket: string; expiresAt: Date }> {
  const method = options?.method ?? "PUT";
  const bucket = config.bucket ?? DEFAULT_CDN_BUCKET;
  const ttl = options?.expiresInSeconds ?? DEFAULT_PRESIGN_TTL_SECONDS;

  if (
    !Number.isInteger(ttl) ||
    ttl < 1 ||
    ttl > MAX_PRESIGN_TTL_SECONDS
  ) {
    throw new RangeError(
      `expiresInSeconds must be an integer between 1 and ${MAX_PRESIGN_TTL_SECONDS}`,
    );
  }

  if (
    method === "PUT" &&
    options?.contentLength !== undefined &&
    (!Number.isInteger(options.contentLength) ||
      options.contentLength <= 0 ||
      options.contentLength > MAX_UPLOAD_SIZE_BYTES)
  ) {
    throw new RangeError(
      `contentLength must be an integer between 1 and ${MAX_UPLOAD_SIZE_BYTES} bytes (50 MiB)`,
    );
  }

  const normalizedKey = key.replace(/^\/+/, "");
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${encodeURIComponent(bucket)}/${encodeR2Key(normalizedKey)}`;

  const now = new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

  const headerEntries: Array<[string, string]> = [];
  if (method === "PUT" && options?.contentLength !== undefined) {
    headerEntries.push(["content-length", String(options.contentLength)]);
  }
  if (options?.contentType) {
    headerEntries.push(["content-type", options.contentType]);
  }
  headerEntries.push(["host", host]);
  headerEntries.sort(([a], [b]) => a.localeCompare(b));

  const signedHeaders = headerEntries.map(([k]) => k).join(";");
  const canonicalHeaders = headerEntries
    .map(([k, v]) => `${k}:${v}\n`)
    .join("");

  const queryParams = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(ttl),
    "X-Amz-SignedHeaders": signedHeaders,
  });

  const sortedQuery = Array.from(queryParams.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const canonicalRequest = [
    method,
    canonicalUri,
    sortedQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const encoder = new TextEncoder();
  const kDate = await hmacSha256(
    encoder.encode(`AWS4${config.secretAccessKey}`),
    dateStamp,
  );
  const kRegion = await hmacSha256(kDate, "auto");
  const kService = await hmacSha256(kRegion, "s3");
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  const url = `https://${host}${canonicalUri}?${sortedQuery}&X-Amz-Signature=${signature}`;
  const expiresAt = new Date(now.getTime() + ttl * 1000);

  return { url, key: normalizedKey, bucket, expiresAt };
}

/**
 * Generates a presigned PUT URL to upload an attachment to the CDN bucket.
 */
export function createCdnAttachmentUploadUrl(
  config: R2PresignConfig,
  input: AttachmentUploadUrlInput,
) {
  const key = `attachments/${input.mailboxId}/${input.emailId}/${input.attachmentId}/${sanitizeFilename(input.filename)}`;
  return createPresignedUrl(
    { ...config, bucket: config.bucket ?? DEFAULT_CDN_BUCKET },
    key,
    {
      method: "PUT",
      contentType: input.contentType,
      contentLength: input.contentLength,
      expiresInSeconds: input.expiresInSeconds,
    },
  );
}

/**
 * Returns the base public CDN URL derived from MAIL_DOMAIN.
 */
export function getCdnBaseUrl(mailDomain?: string): string {
  const domain = mailDomain?.trim();
  return domain ? `https://cdn-cf.${domain}` : "";
}

/**
 * Returns the public CDN URL for an object key in the CDN bucket.
 */
export function getCdnPublicUrl(key: string, mailDomain?: string): string {
  const normalizedKey = key.replace(/^\/+/, "");
  const baseUrl = getCdnBaseUrl(mailDomain);
  return baseUrl ? `${baseUrl}/${normalizedKey}` : `/${normalizedKey}`;
}

/**
 * Generates a presigned GET URL to download an attachment from the CDN bucket.
 */
export function createCdnAttachmentDownloadUrl(
  config: R2PresignConfig,
  key: string,
  expiresInSeconds?: number,
) {
  return createPresignedUrl(
    { ...config, bucket: config.bucket ?? DEFAULT_CDN_BUCKET },
    key,
    {
      method: "GET",
      expiresInSeconds,
    },
  );
}

export function outboundMailKey(
  mailboxId: string,
  emailId: string,
  part: MailPart = "raw",
): string {
  return `outbound/${mailboxId}/${emailId}/${part}`;
}

export function inboundMailKey(
  mailboxId: string,
  emailId: string,
  part: MailPart = "raw",
): string {
  return `inbound/${mailboxId}/${emailId}/${part}`;
}

function getBodyByteLength(
  body: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob,
): number | null {
  if (typeof body === "string") {
    return new TextEncoder().encode(body).byteLength;
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    return body.byteLength;
  }
  if (body instanceof Blob) {
    return body.size;
  }
  return null;
}

export function putOutboundMail(
  mailboxStore: R2Bucket,
  key: string,
  body: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob,
  contentType?: string,
) {
  const size = getBodyByteLength(body);
  if (size !== null && size > MAX_UPLOAD_SIZE_BYTES) {
    throw new RangeError(
      `Upload exceeds maximum size of ${MAX_UPLOAD_SIZE_BYTES} bytes (50 MiB)`,
    );
  }

  return mailboxStore.put(key, body, {
    httpMetadata: contentType ? { contentType } : undefined,
  });
}

export function getMailObject(mailboxStore: R2Bucket, key: string) {
  return mailboxStore.get(key);
}

export function deleteMailObject(mailboxStore: R2Bucket, key: string) {
  return mailboxStore.delete(key);
}

export function deleteMailObjects(mailboxStore: R2Bucket, keys: string[]) {
  if (keys.length === 0) return Promise.resolve();
  return mailboxStore.delete(keys);
}
