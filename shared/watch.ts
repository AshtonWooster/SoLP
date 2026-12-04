// Spectators: with the Game setting "Spectator link" on, the GM makes a watch link that anyone can
// open without an account (a free Firebase anonymous sign-in), to watch the board read-only, or as a
// see-through overlay for a stream (OBS and the like). The link's code is in watch/{code}, which
// names the game; the GM's current one is in games/{id}/gm/watch. A spectator registers under
// games/{id}/watchers/{uid} with the code it opened, and connects to the GM's screen like the board
// does, getting exactly the board's view. A new link or turning the setting off cuts old links off.

/** Letters and digits that can't be misread, for codes people may type. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const WATCH_CODE_LENGTH = 20;
const CODE_RE = new RegExp(`^[${ALPHABET}]{${WATCH_CODE_LENGTH}}$`);

/** A new watch code: hard to guess, so only people given the link can watch. */
export function newWatchCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(WATCH_CODE_LENGTH);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function isWatchCode(code: unknown): code is string {
  return typeof code === "string" && CODE_RE.test(code);
}

/** The links for a code: watching the board, and the stream overlay. */
export function watchLinks(origin: string, code: string): { board: string; overlay: string } {
  return { board: `${origin}/watch/${code}`, overlay: `${origin}/watch/${code}?overlay=1` };
}

/** What a spectator's own registration holds. */
export interface WatcherDoc {
  code: string;
  at: number;
}

/** Whether a device asking to connect is a spectator the host should let in. */
export function watcherAllowed(opts: { setting: boolean; currentCode?: string; watcher?: Partial<WatcherDoc> }): boolean {
  return opts.setting && isWatchCode(opts.currentCode) && opts.watcher?.code === opts.currentCode;
}
