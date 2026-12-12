import type { ApiErrorBody, ApiErrorCode } from "@/types";

/**
 * Base URL for the API.
 *
 * Defaults to a relative `/api/v1`, which the Vite dev server proxies to
 * Django. That keeps the browser on one origin in development and means no
 * provider key ever needs to exist in frontend code.
 */
export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? "/api/v1"
).replace(/\/$/, "");

/** An error carrying the backend's structured error code. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(body: ApiErrorBody, status: number) {
    super(body.message);
    this.name = "ApiError";
    this.code = body.code;
    this.status = status;
    this.details = body.details;
  }

  /** Field-level messages, when the backend rejected specific inputs. */
  get fieldErrors(): Record<string, string> {
    const output: Record<string, string> = {};
    if (!this.details) return output;
    for (const [field, value] of Object.entries(this.details)) {
      if (Array.isArray(value) && typeof value[0] === "string") {
        output[field] = value[0];
      } else if (typeof value === "string") {
        output[field] = value;
      }
    }
    return output;
  }

  /** True when retrying the same request might succeed. */
  get isRetryable(): boolean {
    return (
      this.code === "rate_limited" ||
      this.code === "routing_provider_error" ||
      this.code === "weather_provider_error" ||
      this.code === "network_error"
    );
  }
}

interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

async function request<T>(
  path: string,
  init: RequestInit,
  options: RequestOptions = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  // Forward an externally supplied abort (React Query cancellation).
  options.signal?.addEventListener("abort", () => controller.abort(), {
    once: true,
  });

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...init.headers },
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(
      {
        code: "network_error",
        message:
          "Could not reach the RouteGuard API. Check that the backend is running.",
      },
      0,
    );
  } finally {
    window.clearTimeout(timeout);
  }

  if (!response.ok) {
    let body: ApiErrorBody = {
      code: "request_failed",
      message: `The request failed (HTTP ${response.status}).`,
    };
    try {
      const parsed = await response.json();
      if (parsed?.error) body = parsed.error as ApiErrorBody;
    } catch {
      // Keep the generic message when the body is not JSON.
    }
    throw new ApiError(body, response.status);
  }

  return (await response.json()) as T;
}

export function get<T>(
  path: string,
  params?: Record<string, string | number>,
  options?: RequestOptions,
): Promise<T> {
  const query = params
    ? `?${new URLSearchParams(
        Object.entries(params).map(([key, value]) => [key, String(value)]),
      )}`
    : "";
  return request<T>(`${path}${query}`, { method: "GET" }, options);
}

export function post<T>(
  path: string,
  body: unknown,
  options?: RequestOptions,
): Promise<T> {
  return request<T>(
    path,
    { method: "POST", body: JSON.stringify(body) },
    options,
  );
}
