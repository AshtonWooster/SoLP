// Combat teams: the GM puts characters on teams and says which teams fight which, so the Enemy
// autopilot, effects ("my allies" / "my enemies"), guarding, calming and reviving all know who's
// on whose side in, say, a three-way fight with an allied group of NPCs.
//
// Everything is optional. A table with no `teams` and tokens with no `team` work exactly as sides
// always have: players and old "ally" characters are the Party, everyone else the Enemies, and old
// "neutral" characters fight everyone. Two built-in teams always exist ("party" and "enemies");
// the GM may rename and recolour them, make peace between them, but not delete them. A team the GM
// adds fights every other team until the GM makes peace (stored as `peace`, both ways).
//
// Players see a team only when the GM shares it (`shown`): `teamsForPlayers` takes the rest out.
// No imports beyond types, so anything can use it.
import type { Side, TableState, Token } from "./types.ts";

export interface Team {
  id: string;
  name: string;
  color: string;
  /** Teams this one doesn't fight, by id. Kept the same both ways. Missing: it fights everyone. */
  peace?: string[];
  /** The GM shared it with players: they see its name and colour on its characters. */
  shown?: boolean;
}

export const PARTY = "party";
export const ENEMIES = "enemies";
/** Old "neutral" characters with no team: they fight everyone, and nobody helps them. */
export const NEUTRAL = "neutral";
export const MAX_TEAMS = 12;
export const TEAM_NAME_MAX = 40;

export const BUILT_IN_TEAMS: Team[] = [
  { id: PARTY, name: "Party", color: "#5f9fd9" },
  { id: ENEMIES, name: "Enemies", color: "#c8483d" },
];

/** Colours offered for new teams, in order. */
export const TEAM_COLORS = ["#8fb35a", "#a77bd6", "#d9b13f", "#4fb3bf", "#d97a3f", "#c95f9b", "#7f8c99", "#5fbf8a"];

type Teams = Pick<TableState, "teams">;

/** Every team on the table: the two built-in ones first (with the GM's changes), then the GM's. */
export function teamList(table: Teams): Team[] {
  const stored = table.teams ?? [];
  const builtIn = BUILT_IN_TEAMS.map((b) => ({ ...b, ...stored.find((t) => t.id === b.id) }));
  return [...builtIn, ...stored.filter((t) => t.id !== PARTY && t.id !== ENEMIES)];
}

export function findTeam(table: Teams, id: string | undefined): Team | undefined {
  return id ? teamList(table).find((t) => t.id === id) : undefined;
}

const sideTeam = (side: Side) => (side === "player" || side === "ally" ? PARTY : side === "neutral" ? NEUTRAL : ENEMIES);

/** The team a character is on: the one the GM put it on, if that team still exists, else its side's. */
export function teamOf(table: Teams, t: Pick<Token, "side" | "team">): string {
  if (t.team && (t.team === PARTY || t.team === ENEMIES || table.teams?.some((x) => x.id === t.team))) return t.team;
  return sideTeam(t.side);
}

/** Whether two teams fight. A team never fights itself; "neutral" fights every other team. */
export function teamsFight(table: Teams, a: string, b: string): boolean {
  if (a === b) return false;
  if (a === NEUTRAL || b === NEUTRAL) return true;
  const peace = (x: string, y: string) => !!table.teams?.find((t) => t.id === x)?.peace?.includes(y);
  return !peace(a, b) && !peace(b, a);
}

/** Whether two characters are on teams that fight each other. */
export function hostile(table: Teams, a: Pick<Token, "side" | "team">, b: Pick<Token, "side" | "team">): boolean {
  return teamsFight(table, teamOf(table, a), teamOf(table, b));
}

/** Whether `b` is on `a`'s side, so `a` may help it (calm, revive, guard, heal). Neutral characters have no allies. */
export function allied(table: Teams, a: Pick<Token, "side" | "team">, b: Pick<Token, "side" | "team">): boolean {
  const ta = teamOf(table, a);
  const tb = teamOf(table, b);
  return ta !== NEUTRAL && tb !== NEUTRAL && !teamsFight(table, ta, tb);
}

/** The ids of the teams `team` fights, in list order. */
export function foesOf(table: Teams, team: string): string[] {
  return teamList(table)
    .map((t) => t.id)
    .filter((id) => teamsFight(table, team, id));
}

/** Whether the GM has set up teams of their own, or changed the built-in ones. */
export function usesTeams(table: Teams): boolean {
  return (table.teams?.length ?? 0) > 0;
}

// ---- Changes (GM only; shared/engine.ts checks the role) ----

export type TeamOp =
  | { op: "add"; id: string; name: string; color?: string }
  | { op: "rename"; id: string; name: string }
  | { op: "color"; id: string; color: string }
  | { op: "remove"; id: string }
  | { op: "fight"; a: string; b: string; fight: boolean }
  | { op: "share"; id: string; shown: boolean };

const cleanName = (s: unknown) => String(s ?? "").trim().slice(0, TEAM_NAME_MAX);
const isColor = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);

/** Apply one change to the table's teams. Returns an error message, or "" when it went through. */
export function changeTeams(table: TableState, op: TeamOp): string {
  const list = (table.teams ??= []);
  // A built-in team gets a stored entry the first time the GM changes it.
  const entry = (id: string): Team | undefined => {
    let t = list.find((x) => x.id === id);
    if (!t) {
      const b = BUILT_IN_TEAMS.find((x) => x.id === id);
      if (!b) return undefined;
      t = { ...b };
      list.push(t);
    }
    return t;
  };
  switch (op.op) {
    case "add": {
      const name = cleanName(op.name);
      if (!name) return "Give the team a name.";
      if (teamList(table).length >= MAX_TEAMS) return `At most ${MAX_TEAMS} teams.`;
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(op.id) || teamList(table).some((t) => t.id === op.id) || op.id === NEUTRAL) return "That team already exists.";
      const used = new Set(teamList(table).map((t) => t.color));
      list.push({ id: op.id, name, color: isColor(op.color) ? op.color : (TEAM_COLORS.find((c) => !used.has(c)) ?? TEAM_COLORS[0]) });
      return "";
    }
    case "rename": {
      const name = cleanName(op.name);
      if (!name) return "Give the team a name.";
      const t = entry(op.id);
      if (!t) return "No such team.";
      t.name = name;
      tidy(table);
      return "";
    }
    case "color": {
      if (!isColor(op.color)) return "Pick a colour.";
      const t = entry(op.id);
      if (!t) return "No such team.";
      t.color = op.color;
      tidy(table);
      return "";
    }
    case "share": {
      const t = entry(op.id);
      if (!t) return "No such team.";
      if (op.shown) t.shown = true;
      else delete t.shown;
      tidy(table);
      return "";
    }
    case "remove": {
      if (op.id === PARTY || op.id === ENEMIES) return "The Party and Enemies teams can't be removed.";
      const i = list.findIndex((t) => t.id === op.id);
      if (i < 0) return "No such team.";
      list.splice(i, 1);
      for (const t of list) if (t.peace?.includes(op.id)) setPeace(t, t.peace.filter((x) => x !== op.id));
      // Its characters go back to their side's team.
      for (const tok of Object.values(table.tokens)) if (tok.team === op.id) delete tok.team;
      for (const m of Object.values(table.maps ?? {})) for (const tok of Object.values(m.tokens ?? {})) if (tok.team === op.id) delete tok.team;
      tidy(table);
      return "";
    }
    case "fight": {
      if (op.a === op.b) return "A team never fights itself.";
      const a = entry(op.a);
      const b = entry(op.b);
      if (!a || !b) return "No such team.";
      setPeace(a, op.fight ? (a.peace ?? []).filter((x) => x !== b.id) : [...new Set([...(a.peace ?? []), b.id])]);
      setPeace(b, op.fight ? (b.peace ?? []).filter((x) => x !== a.id) : [...new Set([...(b.peace ?? []), a.id])]);
      tidy(table);
      return "";
    }
  }
}

function setPeace(t: Team, peace: string[]) {
  if (peace.length) t.peace = peace;
  else delete t.peace;
}

/** Built-in teams left exactly as they started aren't stored, so an untouched table has no `teams`. */
function tidy(table: TableState) {
  const list = (table.teams ?? []).filter((t) => {
    const b = BUILT_IN_TEAMS.find((x) => x.id === t.id);
    return !b || t.name !== b.name || t.color !== b.color || !!t.peace?.length || !!t.shown;
  });
  if (list.length) table.teams = list;
  else delete table.teams;
}

/** The team called `name` (any case); with `create`, a new one that fights everyone when there's none. */
export function teamByName(table: TableState, name: string, create: boolean, makeId: () => string): string | undefined {
  const n = cleanName(name);
  if (!n) return undefined;
  const have = teamList(table).find((t) => t.name.toLowerCase() === n.toLowerCase());
  if (have || !create) return have?.id;
  const id = makeId();
  return changeTeams(table, { op: "add", id, name: n }) ? undefined : id;
}

/** Put a character on a team; "" (or its side's own team) takes it off any team the GM set. */
export function setTeam(table: TableState, token: Token, team: string): string {
  if (!team) {
    delete token.team;
    return "";
  }
  if (!findTeam(table, team)) return "No such team.";
  if (team === sideTeam(token.side)) delete token.team;
  else token.team = team;
  return "";
}

/**
 * What players get: only the teams the GM shared, and a character's team only when it's one of
 * those. A character on an unshared team shows nothing about it.
 */
export function teamsForPlayers(table: TableState) {
  const visible = (id: string) => id === PARTY || id === ENEMIES || !!table.teams?.some((x) => x.id === id && x.shown);
  const shown = (table.teams ?? [])
    .filter((t) => t.shown)
    .map(({ peace, ...t }) => {
      const keep = (peace ?? []).filter(visible);
      return keep.length ? { ...t, peace: keep } : t;
    });
  if (shown.length) table.teams = shown;
  else delete table.teams;
  const ok = new Set(shown.map((t) => t.id));
  for (const [id, t] of Object.entries(table.tokens)) {
    if (t.team && !ok.has(t.team)) {
      const { team: _team, ...rest } = t;
      table.tokens[id] = rest;
    }
  }
}

/** Whether players can see this character's team. */
export function teamShown(table: Teams, t: Pick<Token, "side" | "team">): Team | undefined {
  const team = findTeam(table, teamOf(table, t));
  return team?.shown ? team : undefined;
}
