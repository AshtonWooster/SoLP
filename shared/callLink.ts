// The game's call link: the GM pastes the link to the group's voice or video call (Discord, Jitsi,
// Meet, anything) in Game settings, and a "Join the call" button shows on the game's page and on
// every phone. SoLP doesn't run calls itself, so it costs nothing to host. No link: no button.
import type { GameDoc } from "./types.ts";

export const CALL_LINK_MAX = 500;

/**
 * A link made safe to save and open: a full https:// address (http:// is upgraded), at most
 * CALL_LINK_MAX characters. "" when it's empty; null when it isn't a web address.
 */
export function cleanCallLink(raw: unknown): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  if (text.length > CALL_LINK_MAX) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return null;
  return url.toString();
}

/** The game's call link, if it has a good one. */
export function callLinkOf(game: Pick<GameDoc, "settings"> | undefined): string | undefined {
  const link = cleanCallLink(game?.settings?.callLink);
  return link || undefined;
}

/** A short name for the link's site, for the button's hint ("discord.gg"). */
export function callSite(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
