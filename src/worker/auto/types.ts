export interface AutoMailEvent {
  fromAddress: string;
  fromName?: string | null;
  toLocalPart: string;
  toAddress: string;
  subject: string;
  snippet: string;
  messageId?: string;
  domain: string;
}

export type AutoHandlerFn = (env: Env, event: AutoMailEvent) => Promise<void>;

export interface AutoHandler {
  email: string;
  handler: AutoHandlerFn;
}

export function defineAutoHandler(
  email: string,
  handler: AutoHandlerFn,
): AutoHandler {
  return {
    email: email.trim().toLowerCase(),
    handler,
  };
}
