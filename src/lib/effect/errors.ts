import { Data } from "effect";

export class MissingApiKeyError extends Data.TaggedError("MissingApiKeyError")<{
  readonly reason?: string;
}> {
  override get message(): string {
    return this.reason ?? "Missing API Key";
  }
}

export class AuthError extends Data.TaggedError("AuthError")<{
  readonly message: string;
  readonly status: number;
  readonly code?: string;
}> {}

export class AccessError extends Data.TaggedError("AccessError")<{
  readonly message: string;
  readonly status: number;
  readonly code?: string;
}> {}

export class ApiHttpError extends Data.TaggedError("ApiHttpError")<{
  readonly message: string;
  readonly status: number;
  readonly code?: string;
}> {}

export class NetworkError extends Data.TaggedError("NetworkError")<{
  readonly message: string;
  readonly status?: number;
  readonly code?: string;
  readonly cause?: unknown;
}> {
  readonly isNetworkError = true;
}

export class DecodeError extends Data.TaggedError("DecodeError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class DbError extends Data.TaggedError("DbError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class SessionInvalidatedError extends Data.TaggedError(
  "SessionInvalidatedError",
)<{
  readonly message: string;
}> {}

export type EdApiFailure =
  | MissingApiKeyError
  | AuthError
  | AccessError
  | ApiHttpError
  | NetworkError
  | DecodeError;

export type ThreadStoreError = DbError | SessionInvalidatedError;

export type AppError = EdApiFailure | ThreadStoreError;

export function isAccessError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("_tag" in error && (error as { _tag?: unknown })._tag === "AccessError") {
    return true;
  }
  if ("cause" in error) {
    const cause = (error as { cause?: unknown }).cause;
    if (cause && cause !== error) {
      return isAccessError(cause);
    }
  }
  return false;
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof NetworkError) {
    return true;
  }
  if (error && typeof error === "object") {
    const record = error as {
      _tag?: unknown;
      isNetworkError?: unknown;
      cause?: unknown;
    };
    if (record._tag === "NetworkError" || record.isNetworkError === true) {
      return true;
    }
    if (
      record.cause &&
      record.cause !== error &&
      isNetworkError(record.cause)
    ) {
      return true;
    }
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof Error) {
    return /network|timeout|timed out|failed to fetch|econnreset|enotfound|offline|socket/i.test(
      error.message,
    );
  }
  return false;
}

export function isRetryableApiError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("_tag" in error) {
    const tag = (error as { _tag?: unknown })._tag;
    if (tag === "NetworkError") return true;
    if (tag === "ApiHttpError") {
      const status = (error as { status?: unknown }).status;
      return (
        typeof status === "number" &&
        (status === 408 || status === 429 || status >= 500 || status < 200)
      );
    }
    if (
      tag === "AuthError" ||
      tag === "AccessError" ||
      tag === "MissingApiKeyError" ||
      tag === "DecodeError"
    ) {
      return false;
    }
  }
  return isNetworkError(error);
}
