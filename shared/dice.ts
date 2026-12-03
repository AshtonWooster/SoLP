// The GM's free-form dice roller (usability 9C): "2d6+1", "d20 - 2", "3d8 + 1d4 + 2".
import { rollDie } from "./id.ts";

export interface DiceTerm {
  sign: 1 | -1;
  count: number;
  sides: number; // 0 for a flat number
  value: number; // the number, for a flat term
}

const MAX_DICE = 100;
const MAX_SIDES = 1000;

/** Reads a dice expression; null if it isn't one (or asks for more than 100 dice or d1000). */
export function parseDice(input: string): DiceTerm[] | null {
  const text = String(input ?? "").toLowerCase().replace(/\s+/g, "");
  if (!text || text.length > 60 || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(text)) return null;
  const terms: DiceTerm[] = [];
  let dice = 0;
  for (const m of text.matchAll(/([+-]?)(\d*d\d+|\d+)/g)) {
    const sign = m[1] === "-" ? -1 : 1;
    if (m[2].includes("d")) {
      const [c, s] = m[2].split("d");
      const count = c ? Number(c) : 1;
      const sides = Number(s);
      if (count < 1 || sides < 2 || sides > MAX_SIDES) return null;
      dice += count;
      terms.push({ sign, count, sides, value: 0 });
    } else {
      terms.push({ sign, count: 0, sides: 0, value: Number(m[2]) });
    }
  }
  return dice > MAX_DICE || !terms.length ? null : terms;
}

export interface DiceResult {
  expr: string;
  /** Each die's face, per dice term, in order. */
  rolls: number[][];
  total: number;
  /** "2d6+1: 4 + 2 + 1 = 7" */
  text: string;
}

/** Rolls a parsed expression; `roll` is swappable for tests. */
export function rollDice(terms: DiceTerm[], roll: (sides: number) => number = rollDie): DiceResult {
  const rolls: number[][] = [];
  const parts: string[] = [];
  let total = 0;
  terms.forEach((t, i) => {
    const op = i === 0 ? (t.sign < 0 ? "-" : "") : t.sign < 0 ? " - " : " + ";
    if (t.sides) {
      const faces = Array.from({ length: t.count }, () => roll(t.sides));
      rolls.push(faces);
      total += t.sign * faces.reduce((a, b) => a + b, 0);
      parts.push(op + (faces.length > 1 ? `(${faces.join(" + ")})` : String(faces[0])));
    } else {
      total += t.sign * t.value;
      parts.push(op + t.value);
    }
  });
  const expr = terms.map((t, i) => (i === 0 ? (t.sign < 0 ? "-" : "") : t.sign < 0 ? "-" : "+") + (t.sides ? `${t.count}d${t.sides}` : t.value)).join("");
  const simple = terms.length === 1 && terms[0].count === 1;
  return { expr, rolls, total, text: simple ? `${expr}: ${total}` : `${expr}: ${parts.join("")} = ${total}` };
}
