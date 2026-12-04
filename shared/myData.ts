// "Download my data" (Account settings): one JSON file with what SoLP keeps about you. Gathered in the
// browser from what the security rules already let you read, so it costs a handful of reads and no
// Cloud Function. A GM's whole campaign is too big for this file: Export and import saves that.

export const MY_DATA_FORMAT = "solp-my-data";

export interface MyGame {
  id: string;
  name: string;
  role: "gm" | "player";
  /** Your character sheet in that game, if you made one. */
  character?: unknown;
  /** Items and effects you made in that game's libraries. */
  items: unknown[];
  effects: unknown[];
  /** Private message threads you're in. */
  messages: unknown[];
  /** Parts this browser couldn't read (for example a library the GM keeps to themselves). */
  skipped: string[];
}

export interface MyDataParts {
  uid: string;
  email: string | null;
  /** Account settings: display name, theme, preferences. */
  account: unknown;
  publicProfile: unknown;
  games: MyGame[];
  workshopListings: unknown[];
  workshopRatings: unknown[];
}

export interface MyDataFile extends MyDataParts {
  format: typeof MY_DATA_FORMAT;
  exportedAt: string;
  about: string[];
}

export function buildMyData(parts: MyDataParts, now: number): MyDataFile {
  const gm = parts.games.filter((g) => g.role === "gm").map((g) => g.name);
  const about = [
    "Everything SoLP keeps about your account, as of exportedAt.",
    "Your password isn't stored by SoLP (Firebase Authentication keeps only a secure hash) and isn't included.",
    "Pictures you uploaded appear as links inside the data.",
    "Live connection details (signals) expire within hours and aren't kept.",
  ];
  if (gm.length) about.push(`You run ${gm.join(", ")}. To save a whole campaign, open the game and use Export and import.`);
  return { format: MY_DATA_FORMAT, exportedAt: new Date(now).toISOString(), about, ...parts };
}

/** solp-my-data-2026-12-03.json */
export function myDataFileName(now: number): string {
  return `solp-my-data-${new Date(now).toISOString().slice(0, 10)}.json`;
}
