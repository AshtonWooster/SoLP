// The last few errors this tab saw (shared/bugReport.ts), kept in memory only, for "Report a problem".
import { recordError, type LoggedError } from "../shared/bugReport.ts";

let errors: LoggedError[] = [];

export function logError(e: unknown): void {
  errors = recordError(errors, (e && typeof e === "object" ? e : { message: e }) as { message?: unknown; stack?: unknown }, Date.now());
}

export const recentErrors = (): LoggedError[] => errors;

/** Called once at startup: uncaught errors and rejected promises go in the list too. */
export function watchErrors(): void {
  window.addEventListener("error", (e) => logError(e.error ?? { message: e.message }));
  window.addEventListener("unhandledrejection", (e) => logError(e.reason));
}
