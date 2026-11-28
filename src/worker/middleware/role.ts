import type { MiddlewareHandler } from "hono";
import type { Role } from "../../generated/prisma/client";
import type { AuthVariables } from "../utils/auth";
import { requireRole } from "./auth";

type RoleMiddleware = MiddlewareHandler<{ Variables: AuthVariables }>;

export const role: Record<Role, RoleMiddleware> = {
  SUPER_ADMIN: requireRole("SUPER_ADMIN"),
  ADMIN: requireRole("ADMIN", "SUPER_ADMIN"),
  USER: requireRole("USER", "ADMIN", "SUPER_ADMIN"),
};

export const defaultRole: RoleMiddleware = role.USER;
