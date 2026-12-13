// Roll your own dice: a player who'd rather roll real dice (Account settings, "I roll my own dice")
// types the faces into their phone, and the host uses them for their character's next rolls.
//
// The phone asks just before the action that needs them: the dice of a Page as it's slotted (each
// keyed by its die's id, so they're used when that Page resolves, even at the end of the round),
// and the d20 of a Story Roll (Panic and Knocked Out recovery too). The host keeps them in its own
// memory, never in the table, so nothing is saved or sent to anyone else, and the GM can't see a
// Page's roll before it resolves. What's left over is dropped when the round or the combat ends.
// A roll the phone didn't ask for (Speed, the extra die of Advantage, a reroll on the Min, a Page
// whose die grew) is rolled by the app as usual. The log marks each roll made by hand.
import type { RollPurpose } from "./combat.ts";

export interface HandDie {
  /** "die": a Page's die (with `key`, its id). "story": a Story Roll's d20. */
  purpose: "die" | "story";
  /** How many sides the player rolled. */
  sides: number;
  face: number;
  /** A Page die's id. */
  key?: string;
}

/** At most this many waiting per character; older ones are dropped first. */
export const HAND_DICE_MAX = 24;
const MAX_SIDES = 100;

/** Dice from a phone made safe: whole faces from 1 to the die's sides, at most HAND_DICE_MAX. */
export function cleanHandDice(raw: unknown): HandDie[] {
  if (!Array.isArray(raw)) return [];
  const out: HandDie[] = [];
  for (const d of raw.slice(0, HAND_DICE_MAX)) {
    if (!d || typeof d !== "object") continue;
    const v = d as Record<string, unknown>;
    const purpose = v.purpose === "story" ? "story" : v.purpose === "die" ? "die" : null;
    const sides = Math.round(Number(v.sides));
    const face = Math.round(Number(v.face));
    if (!purpose || !Number.isFinite(sides) || sides < 1 || sides > MAX_SIDES || !Number.isFinite(face) || face < 1 || face > sides) continue;
    const key = typeof v.key === "string" && v.key ? v.key.slice(0, 64) : undefined;
    out.push({ purpose, sides, face, ...(key ? { key } : {}) });
  }
  return out;
}

/** Whether a face typed on the phone can be sent for a die of this many sides. */
export const faceOk = (face: number | undefined, sides: number) => face !== undefined && Number.isInteger(face) && face >= 1 && face <= sides;

/** The dice waiting on the host, by token id. */
export class HandDice {
  private byToken = new Map<string, HandDie[]>();

  add(tokenId: string, dice: HandDie[]) {
    if (!dice.length) return;
    const list = [...(this.byToken.get(tokenId) ?? []), ...dice];
    this.byToken.set(tokenId, list.slice(-HAND_DICE_MAX));
  }

  /**
   * The face for a roll, taken off the list, or undefined to roll it as usual. A Page die finds its
   * own (by id) first, then any of the same size; a Story Roll takes the oldest d20 waiting.
   */
  take(tokenId: string, purpose: RollPurpose, sides: number, key?: string): number | undefined {
    const list = this.byToken.get(tokenId);
    if (!list?.length || (purpose !== "die" && purpose !== "story")) return undefined;
    let i = purpose === "die" && key ? list.findIndex((d) => d.purpose === "die" && d.key === key) : -1;
    if (i < 0 && purpose === "die") i = list.findIndex((d) => d.purpose === "die" && !d.key && d.sides === sides);
    if (i < 0 && purpose === "story") i = list.findIndex((d) => d.purpose === "story");
    if (i < 0) return undefined;
    const [d] = list.splice(i, 1);
    return Math.max(1, Math.min(Math.max(1, sides), d.face));
  }

  /** Drops what's waiting: one kind for one character, everything of one character, or everyone's. */
  clear(tokenId?: string, purpose?: HandDie["purpose"]) {
    if (tokenId === undefined) return this.byToken.clear();
    if (!purpose) return void this.byToken.delete(tokenId);
    const list = this.byToken.get(tokenId);
    if (list) this.byToken.set(tokenId, list.filter((d) => d.purpose !== purpose));
  }

  /** How many are waiting for a character (tests and the phone's hint). */
  count(tokenId: string): number {
    return this.byToken.get(tokenId)?.length ?? 0;
  }
}

/** The log line that marks rolls made by hand: "Rook rolled by hand: 6, 3." */
export function handRollLine(name: string, faces: number[]): string {
  return `  ${name} rolled by hand: ${faces.join(", ")}.`;
}
