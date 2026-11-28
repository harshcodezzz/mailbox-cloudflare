import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { fail } from "../utils/response";

export const errorHandler: ErrorHandler<{ Bindings: Env }> = (err, c) => {
  if (err instanceof HTTPException) {
    return fail(c, err.message, err.status);
  }

  console.error("Unhandled worker error", {
    method: c.req.method,
    path: c.req.path,
    message: err instanceof Error ? err.message : "Unknown error",
  });

  return fail(c, "Internal Server Error", 500);
};
