import { TRPCClientError } from "@trpc/client";

export const SERVER_PROBLEM = "The server had a problem. Try again in a minute.";

/**
 * Words to show a student for a failed call. Only messages the server marked as the visitor's own business
 * (bad input, not found, wrong PIN, too many tries) are shown as they are; anything else is one fixed sentence,
 * so database or path text can never reach the page.
 */
export function friendlyError(err: unknown): string {
  if (err instanceof TRPCClientError) {
    const data: unknown = err.data;
    const code = typeof data === "object" && data !== null && "code" in data && typeof data.code === "string" ? data.code : null;
    if (code === "BAD_REQUEST" || code === "NOT_FOUND" || code === "FORBIDDEN" || code === "UNAUTHORIZED" || code === "TOO_MANY_REQUESTS") return err.message;
  }
  return SERVER_PROBLEM;
}

export function isNotFound(err: unknown): boolean {
  if (!(err instanceof TRPCClientError)) return false;
  const data: unknown = err.data;
  return typeof data === "object" && data !== null && "code" in data && data.code === "NOT_FOUND";
}
