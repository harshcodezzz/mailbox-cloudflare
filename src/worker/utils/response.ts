import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: string;
}

export type ApiResponse<T = unknown> =
  | ApiSuccessResponse<T>
  | ApiErrorResponse;

export function ok<T>(
  c: Context,
  data: T,
  status: ContentfulStatusCode = 200,
) {
  return c.json<ApiSuccessResponse<T>>({ success: true, data }, status);
}

export function fail(
  c: Context,
  error: string,
  status: ContentfulStatusCode = 400,
) {
  return c.json<ApiErrorResponse>({ success: false, error }, status);
}
