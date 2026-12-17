import { initTRPC, TRPCError } from "@trpc/server";
import type { Context } from "./context";
import { NotFoundError, ValidationError } from "../lib/errors";

/** What a visitor sees for any server-side failure. The real error goes to the log and GlitchTip (see onError in index.ts). */
export const SERVER_PROBLEM_TEXT = "The server had a problem. Try again in a minute.";

const t = initTRPC.context<Context>().create({
  // Never send raw database / SQL / file path text (or a stack) to a browser: anything that is not a
  // client mistake (bad input, not found, forbidden, rate limit, "the line is full / storage is full" refusals we word ourselves) becomes one fixed sentence.
  errorFormatter({ shape, error }) {
    const clientFault = error.code === "BAD_REQUEST" || error.code === "NOT_FOUND" || error.code === "FORBIDDEN" || error.code === "UNAUTHORIZED" || error.code === "TOO_MANY_REQUESTS" || error.code === "PARSE_ERROR" || error.code === "SERVICE_UNAVAILABLE" || error.code === "PAYLOAD_TOO_LARGE";
    return {
      ...shape,
      message: clientFault ? shape.message : SERVER_PROBLEM_TEXT,
      data: { ...shape.data, stack: undefined },
    };
  },
});

export const router = t.router;

/**
 * Services stay framework-agnostic (NotFoundError/ValidationError in lib/errors.ts) so
 * this middleware is the one place that translates those into proper tRPC error codes.
 * tRPC's own middleware chain never rejects `next()` — a downstream throw comes back as
 * `{ ok: false, error }` with the original preserved as `error.cause`, so this inspects
 * the result rather than using try/catch (a try/catch here would never fire).
 */
const errorMappingMiddleware = t.middleware(async ({ next }) => {
  const result = await next();
  if (!result.ok) {
    const cause = result.error.cause;
    if (cause instanceof NotFoundError) throw new TRPCError({ code: "NOT_FOUND", message: cause.message, cause });
    if (cause instanceof ValidationError) throw new TRPCError({ code: "BAD_REQUEST", message: cause.message, cause });
  }
  return result;
});

export const publicProcedure = t.procedure.use(errorMappingMiddleware);
