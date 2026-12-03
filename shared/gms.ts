// Co-GMs: a game's owner (gmId, who made it or was handed it) can make players into GMs too. Every GM
// runs the table, edits the game's maps, characters, library and settings, and reads the GM's
// messages. Only the owner deletes the game, hands it over, appoints or removes GMs, and removes a GM
// from the game. Co-GMs are members whose role is "gm"; no existing game has any, so nothing changes
// for saved games. The security rules check the same thing (isGm in firestore.rules and storage.rules).
import type { GameRole } from "./types.ts";

type Members = Record<string, { displayName: string; role: GameRole }>;
type GameLike = { gmId: string; members: Members };

/** Is this person a GM of the game: its owner or a co-GM. */
export function isGameGm(game: GameLike | undefined | null, uid: string | undefined | null): boolean {
  if (!game || !uid) return false;
  return game.gmId === uid || game.members?.[uid]?.role === "gm";
}

/** Is this person the game's owner (the one GM who can delete it, hand it over and appoint GMs). */
export function isGameOwner(game: GameLike | undefined | null, uid: string | undefined | null): boolean {
  return !!game && !!uid && game.gmId === uid;
}

/** The game's co-GMs (every GM but the owner), by name. */
export function coGms(game: GameLike): [string, string][] {
  return Object.entries(game.members)
    .filter(([uid, m]) => m.role === "gm" && uid !== game.gmId)
    .map(([uid, m]): [string, string] => [uid, m.displayName])
    .sort((a, b) => a[1].localeCompare(b[1]));
}

/**
 * The game's members after `by` makes `uid` a GM or a player, or an error to show. The owner appoints
 * and removes co-GMs; a co-GM can step down to player. Nobody changes the owner's role this way
 * (handing the game over does that).
 */
export function withRole(game: GameLike, by: string, uid: string, role: GameRole): { members: Members } | { error: string } {
  const member = game.members[uid];
  if (!member) return { error: "No such player in this game." };
  if (uid === game.gmId) return { error: "Hand the game to someone else to stop being its GM." };
  if (role !== "gm" && role !== "player") return { error: "Pick GM or player." };
  const stepDown = by === uid && member.role === "gm" && role === "player";
  if (by !== game.gmId && !stepDown) return { error: "Only the game's owner can choose its GMs." };
  return { members: { ...game.members, [uid]: { ...member, role } } };
}
