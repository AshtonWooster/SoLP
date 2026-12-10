/** Random id that also works on plain-http LAN pages, where crypto.randomUUID is unavailable. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Rolls made while planning (shared/autopilot.ts) come from here instead: a seeded stand-in. */
let rollOverride: ((sides: number) => number) | undefined;

/**
 * Runs `fn` with every rollDie answered by `roll`, so a plan's practice rolls are seeded and never
 * use the table's real dice.
 */
export function withRolls<T>(roll: (sides: number) => number, fn: () => T): T {
  const before = rollOverride;
  rollOverride = roll;
  try {
    return fn();
  } finally {
    rollOverride = before;
  }
}

/** A fair roll of one die with the given number of sides. */
export function rollDie(sides: number): number {
  if (rollOverride) return Math.max(1, Math.min(sides, rollOverride(sides)));
  // Reject the top sliver of values so every face is equally likely.
  const limit = Math.floor(0x100000000 / sides) * sides;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return 1 + (buf[0] % sides);
}
