import type { NotFoundHandler } from "hono";
import { fail } from "../utils/response";

export const notFoundHandler: NotFoundHandler<{ Bindings: Env }> = (c) => {
  return fail(c, "Not Found", 404);
};
