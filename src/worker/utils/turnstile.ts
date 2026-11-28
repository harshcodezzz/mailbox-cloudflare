const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

interface SiteverifyResponse {
  success: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
}

export async function verifyTurnstileToken(params: {
  secret: string;
  token: string;
  remoteIp?: string;
  expectedAction?: string;
}): Promise<boolean> {
  if (
    typeof params.token !== "string" ||
    params.token.length === 0 ||
    params.token.length > 2048
  ) {
    return false;
  }

  try {
    const body = new URLSearchParams({
      secret: params.secret,
      response: params.token,
      ...(params.remoteIp ? { remoteip: params.remoteIp } : {}),
    });

    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body,
    });

    if (!response.ok) {
      return false;
    }

    const result = (await response.json()) as SiteverifyResponse;
    if (!result.success) {
      return false;
    }

    if (params.expectedAction && result.action !== params.expectedAction) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}
