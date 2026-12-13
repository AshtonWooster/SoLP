// Each person's motion and feedback preferences, saved on their account (users/{uid}.prefs) so they
// follow them onto every device, like the theme.

export interface Prefs {
  /** Turn off the app's animations (also on when the device asks for reduced motion). */
  reduceMotion: boolean;
  /** The "Round 2" title card across the table when a new round starts. */
  roundCard: boolean;
  /** The theme's slow background: dust in the light, scanlines, rain. */
  ambient: boolean;
  /** A short buzz on a phone when your turn starts, where the phone allows it. */
  vibrate: boolean;
  /** The GM screen's tool rail shows each tool's name under its icon, not only on hover. */
  railLabels: boolean;
  /** Bigger text everywhere, for phones across the table and tired eyes. */
  largeText: boolean;
  /**
   * Health, Stagger, Sanity and Light told apart by pattern as well as colour (solid, stripes, dots,
   * lines), in a colourblind-safe palette.
   */
  colorblind: boolean;
  /**
   * The Campaign library as a card catalog (shelves of cards and pictures) instead of the shelves
   * layout (a rail, a list and a reading drawer). Off: the shelves layout.
   */
  libraryCards: boolean;
  /** The Rank Up card on a player's phone after the GM raises their Rank (shared/rankUp.ts). */
  rankUpCard: boolean;
  /**
   * E.G.O. cinematics (shared/vfxStudio.ts) on this person's map screens: the map dims and a band
   * sweeps in before an E.G.O. Page resolves. Off: E.G.O. Pages play their VFX like any Page. It was
   * a Game setting until 12 December; saved games' egoCinematics is ignored.
   */
  egoCinematics: boolean;
  /** Marks on the map: VFX with a Mark layer leave a scorch, crater or splatter for a few rounds on this person's map screens. */
  mapMarks: boolean;
  /**
   * Advanced clash details: in combat, this person's Passives panel lifts the Passives that matter
   * right now (their Pages' Clashes, being targeted, the statuses on them and their targets) to the
   * top and dims the rest (shared/mattersNow.ts). Off: Passives are grouped by when they fire.
   */
  clashDetails: boolean;
  /**
   * Roll your own dice (shared/handDice.ts): this person's phone asks for the faces of their real
   * dice before a Story Roll or a Page is slotted, and the host uses them. Off: the app rolls.
   */
  ownDice: boolean;
  /** The round summary card (src/components/RoundSummary.tsx) on this person's GM screen, board and phone when a round ends. */
  roundSummary: boolean;
  /** Show the emotes people float over tokens (shared/emotes.ts). */
  showEmotes: boolean;
}

export const PREF_KEYS = ["reduceMotion", "roundCard", "ambient", "vibrate", "railLabels", "largeText", "colorblind", "libraryCards", "rankUpCard", "egoCinematics", "mapMarks", "clashDetails", "ownDice", "roundSummary", "showEmotes"] as const satisfies readonly (keyof Prefs)[];

/** What an account that never changed them gets. */
export const DEFAULT_PREFS: Prefs = { reduceMotion: false, roundCard: true, ambient: true, vibrate: false, railLabels: false, largeText: false, colorblind: false, libraryCards: false, rankUpCard: true, egoCinematics: true, mapMarks: true, clashDetails: false, ownDice: false, roundSummary: true, showEmotes: true };

/** Any stored value, made safe: missing or broken fields take their default. */
export function prefsOf(value: unknown): Prefs {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_PREFS };
  for (const k of PREF_KEYS) if (typeof v[k] === "boolean") out[k] = v[k] as boolean;
  return out;
}
