// "Let them choose" (an Effect action): the Effect asks its character's player, or the GM, to pick
// one of 2 or 3 choices. The pick waits on table.combat.choices, so combat never stops for it: if
// nobody picks before the turn (or the round) moves on, the Effect's fallback choice happens. The
// choices ride in the table document the host already saves, so they cost no extra reads or writes.
import { effectOps } from "./combat.ts";
import { ActionError, log, type Actor } from "./core.ts";
import { runChoice } from "./effects.ts";
import type { PendingChoice, TableState } from "./types.ts";

/** Runs one waiting choice: the one picked, or its fallback. */
function resolve(table: TableState, p: PendingChoice, index: number, picked: boolean) {
  const holder = table.tokens[p.tokenId];
  const choice = p.choices[index] ?? p.choices[p.fallback];
  if (!holder || !choice) return;
  log(table, `${holder.name}'s ${p.name}: ${choice.label}${picked ? "" : " (nobody picked)"}.`);
  runChoice(effectOps(table), holder, p.otherId ? table.tokens[p.otherId] : undefined, p.defId, choice.actions, p.stacks);
}

/** The chooseEffect action: the character's player or the GM picks. */
export function chooseEffect(table: TableState, choiceId: string, index: number, actor: Actor): boolean {
  const c = table.combat;
  const p = c?.choices?.find((x) => x.id === choiceId);
  if (!c || !p) throw new ActionError("That choice was already made.");
  const token = table.tokens[p.tokenId];
  if (actor.role !== "gm" && token?.ownerId !== actor.uid) throw new ActionError("That choice isn't yours to make.");
  if (!Number.isInteger(index) || index < 0 || index >= p.choices.length) throw new ActionError("Pick one of the choices.");
  c.choices = c.choices!.filter((x) => x !== p);
  if (!c.choices.length) delete c.choices;
  resolve(table, p, index, true);
  return true;
}

/**
 * After every action: choices asked on an earlier turn or round take their fallback, and with combat
 * over nothing waits. Returns whether anything changed.
 */
export function choicesAfter(table: TableState): boolean {
  const c = table.combat;
  if (!c?.choices?.length) return false;
  const stale = c.choices.filter((p) => p.round !== c.round || p.turn !== c.turn || !table.tokens[p.tokenId]);
  if (!stale.length) return false;
  c.choices = c.choices.filter((p) => !stale.includes(p));
  if (!c.choices.length) delete c.choices;
  for (const p of stale) resolve(table, p, p.fallback, false);
  return true;
}
