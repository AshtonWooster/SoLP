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
