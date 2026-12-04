// Confirming an email address (Firebase Auth's verification email). Uploads (storage.rules) and
// the Workshop's publishing, comments and ratings (functions/src/index.ts) need it, so scripted
// throwaway accounts can't use SoLP's Storage as free file hosting. Playing never needs it.

/** What someone sees when they try to upload before confirming their email. */
export const VERIFY_TO_UPLOAD =
  "Confirm your email address to upload files. Open the link we emailed you, or send a new one from Account settings, then try again.";

/** The same for the Workshop's functions. */
export const VERIFY_FOR_WORKSHOP = "Confirm your email address first: open the link we emailed you, or send a new one from Account settings.";

/** Whether an ID token's claims say the email is confirmed. Only `true` counts. */
export function emailConfirmed(claims: object | undefined | null): boolean {
  return (claims as { email_verified?: unknown } | null | undefined)?.email_verified === true;
}

/**
 * How long to wait between confirmation emails. Firebase Auth throttles them per account and
 * answers auth/too-many-requests to a send that comes too soon; every refused try restarts that
 * wait, so the app holds the button back instead of letting repeated clicks extend the block.
 */
export const RESEND_WAIT_MS = 60_000;

/** After Firebase refuses a send, wait longer: its block lasts well past a minute. */
export const THROTTLED_WAIT_MS = 15 * 60_000;

/** Milliseconds left before another confirmation email may be sent (0 when it can go now). */
export function resendWaitLeft(nextAllowedAt: number | undefined | null, now: number): number {
  if (!nextAllowedAt || !Number.isFinite(nextAllowedAt)) return 0;
  // A wait further off than the longest one is a clock change or a bad value: ignore it.
  const left = nextAllowedAt - now;
  return left > 0 && left <= THROTTLED_WAIT_MS ? left : 0;
}

/** "45s" or "12 min", for the button's wait. */
export function waitLabel(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.ceil(s / 60)} min`;
}

/** What Account settings says when Firebase refuses a send as too many. */
export const TOO_MANY_CONFIRMATIONS =
  "Sending is paused for a while: several confirmation emails were asked for close together. The latest link we sent still works: check your inbox and spam folder. Otherwise try again in 15 minutes.";
