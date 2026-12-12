// The game rail (design/cohesion-audit): every page of a game lists the same places, in the same
// order, under the same names, so you can go from Items to Effects without going back to the game's
// page. Pure data, so the names and links are tested without a browser (tests/gameNav.test.ts).
//
// The rail reads nothing of its own: it is built from the game document the page already has.

/** One name per place, used by the rail, page titles, the game page's tools and the GM rail. */
export const PLACE_NAMES = {
  overview: "Overview",
  run: "Run the game",
  board: "Board",
  remote: "GM remote",
  play: "My table view",
  character: "My character",
  maps: "Maps",
  characters: "Characters",
  items: "Items",
  equipment: "Weapons & Armor",
  pages: "Pages",
  effects: "Effects",
  vfx: "VFX",
  library: "Library",
  packages: "Export & import",
  settings: "Game settings",
} as const;

export type PlaceKey = keyof typeof PLACE_NAMES;

export interface NavPlace {
  key: PlaceKey;
  label: string;
  href: string;
  /** Opens a full-screen view (GM screen, board, table view) rather than another page of the shell. */
  screen?: boolean;
}

export interface NavGroup {
  label: string;
  places: NavPlace[];
}

export interface NavOptions {
  gameId: string;
  isGm: boolean;
  uid?: string;
  /** Whether players may open the Campaign library (game setting). */
  playersReadLibrary?: boolean;
  /** Whether this player has made a character yet. */
  hasCharacter?: boolean;
}

/** The rail's groups for a GM or a player. */
export function gameNav({ gameId, isGm, uid, playersReadLibrary, hasCharacter }: NavOptions): NavGroup[] {
  const g = `/games/${gameId}`;
  const at = (key: PlaceKey, href: string, screen?: boolean): NavPlace => ({ key, label: PLACE_NAMES[key], href, ...(screen ? { screen } : {}) });
  if (isGm) {
    return [
      { label: "Play", places: [at("overview", g), at("run", `${g}/gm`, true), at("board", `${g}/board`, true), at("remote", `${g}/remote`, true)] },
      {
        label: "Prep",
        places: [at("maps", `${g}/maps`), at("characters", `${g}/npcs`), at("items", `${g}/items`), at("equipment", `${g}/equipment`), at("pages", `${g}/pages`), at("effects", `${g}/effects`), at("vfx", `${g}/vfx`)],
      },
      { label: "Campaign", places: [at("library", `/library/${gameId}`)] },
      { label: "Game", places: [at("packages", `${g}/packages`), at("settings", `${g}/settings`)] },
    ];
  }
  const mine: NavPlace = { ...at("character", uid ? `${g}/characters/${uid}` : g), ...(hasCharacter === false ? { label: "Create my character" } : {}) };
  return [
    { label: "Play", places: [at("overview", g), at("play", `${g}/play`, true), at("board", `${g}/board`, true)] },
    { label: "Prep", places: [mine, at("items", `${g}/items`), at("effects", `${g}/effects`)] },
    ...(playersReadLibrary ? [{ label: "Campaign", places: [at("library", `/library/${gameId}`)] }] : []),
  ];
}

/** Which place a path belongs to, so the rail can mark it. Undefined for paths outside the rail. */
export function placeOfPath(path: string, gameId: string, uid?: string): PlaceKey | undefined {
  const g = `/games/${gameId}`;
  if (path === `/library/${gameId}` || path.startsWith(`/library/${gameId}/`)) return "library";
  if (path === g || path === `${g}/`) return "overview";
  if (!path.startsWith(`${g}/`)) return undefined;
  const rest = path.slice(g.length + 1).split("/");
  switch (rest[0]) {
    case "gm":
      return "run";
    case "board":
      return "board";
    case "remote":
      return "remote";
    case "play":
      return "play";
    case "maps":
      return "maps";
    case "npcs":
    case "enemies":
      return "characters";
    case "items":
      return "items";
    case "equipment":
      return "equipment";
    case "pages":
      return "pages";
    case "effects":
      return "effects";
    case "vfx":
      return "vfx";
    case "packages":
      return "packages";
    case "settings":
      return "settings";
    case "characters":
      // A GM looking at a player's sheet is still on Characters' side of the rail; a player on their own sheet is on "My character".
      return rest[1] && rest[1] === uid ? "character" : "overview";
    case "publish-character":
      return "character";
    default:
      return undefined;
  }
}

/** The same place in another game, for the rail's game switcher. A place you don't have there opens that game's overview. */
export function samePlaceIn(path: string, fromGame: string, toGame: string, gmThere: boolean, uid?: string): string {
  const key = placeOfPath(path, fromGame, uid);
  const g = `/games/${toGame}`;
  if (!key) return g;
  // Only places you have in the other game: a GM page in a game you play in opens its overview.
  const nav = gameNav({ gameId: toGame, isGm: gmThere, uid, playersReadLibrary: true });
  return nav.flatMap((n) => n.places).find((p) => p.key === key)?.href ?? g;
}
