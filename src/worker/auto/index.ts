import { supportAutoHandler } from "./support";
import type { AutoHandler, AutoHandlerFn, AutoMailEvent } from "./types";

const handlerMap = new Map<string, AutoHandlerFn>();

export function registerAutoHandler(entry: AutoHandler): void {
  handlerMap.set(entry.email.trim().toLowerCase(), entry.handler);
}

registerAutoHandler(supportAutoHandler);

export const autoHandlers: AutoHandler[] = [supportAutoHandler];

export async function runAutoHandlers(
  env: Env,
  event: AutoMailEvent,
): Promise<void> {
  const targetEmail = event.toAddress.trim().toLowerCase();
  const targetLocal = event.toLocalPart.trim().toLowerCase();

  const fn = handlerMap.get(targetEmail) ?? handlerMap.get(targetLocal);
  if (!fn) {
    return;
  }

  await fn(env, event);
}

export * from "./types";
export { supportAutoHandler };
