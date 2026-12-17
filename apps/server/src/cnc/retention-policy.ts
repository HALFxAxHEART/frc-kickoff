import type { Verdict } from "@frckickoff/shared";

const DAY_MS = 86_400_000;
export const RETENTION_DAYS = { failed: 60, cannot_machine: 60, pass: 365, warnings: 365 } as const;

/** When a finished job may be deleted. failed/cannot_machine: 60 days; pass/warnings: 365 days. */
export function expiryFor(outcome: Verdict | "failed", from: Date): Date {
  return new Date(from.getTime() + RETENTION_DAYS[outcome] * DAY_MS);
}
