/** Small helpers behind the usability fixes (design/usability-audit.md). */

/**
 * An error message as players should see it: without the status code or Firebase code some
 * errors carry ("No game with that invite code. [404]", "... (functions/not-found)").
 */
export function cleanErrorMessage(message: string): string {
  const clean = message
    .replace(/\s*\[\d{3}\]\s*$/, "")
    .replace(/\s*\((?:functions|auth|firestore|storage)\/[a-z-]+\)\.?\s*$/, "")
    .replace(/^Firebase:\s*/, "")
    .trim();
  return clean || "Something went wrong.";
}

/** What a board or phone says to someone who isn't in the game; they get an invite code box with it. */
export const NOT_MEMBER = "You're not in this game.";
