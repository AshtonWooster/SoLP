// Big table messages in parts. Browsers cap one data-channel message (Chrome at 256 KiB, Safari
// lower), and a GM's own copy of a big campaign (every saved map, with its enemies and their decks)
// can pass that: send() then throws and the second GM screen never updates. So the host cuts long
// messages into parts and devices put them back together. The channel is ordered and reliable, so
// parts arrive in order; a new message's parts replace any half-received older one.

/** Characters of the original per part: at most ~48 KB on the wire even for 4-byte characters. */
export const PART_CHARS = 12_000;

export interface Part {
  t: "part";
  /** Which message the part belongs to. */
  id: number;
  i: number;
  n: number;
  d: string;
}

/** The text to send: as it is when short, or as numbered parts. */
export function splitMessage(text: string, id: number, max = PART_CHARS): string[] {
  if (text.length <= max) return [text];
  const n = Math.ceil(text.length / max);
  return Array.from({ length: n }, (_, i) => JSON.stringify({ t: "part", id, i, n, d: text.slice(i * max, (i + 1) * max) } satisfies Part));
}

/** Puts parts back together. take() gives back a whole message's text, or undefined while one is incomplete. */
export class PartJoiner {
  private id = -1;
  private got: string[] = [];

  take(raw: string): string | undefined {
    if (!raw.startsWith('{"t":"part"')) return raw;
    let p: Part;
    try {
      p = JSON.parse(raw) as Part;
    } catch {
      return undefined;
    }
    if (p.id !== this.id) {
      this.id = p.id;
      this.got = [];
    }
    if (p.i !== this.got.length) return undefined; // Out of step: wait for the next message.
    this.got.push(p.d);
    if (this.got.length < p.n) return undefined;
    const whole = this.got.join("");
    this.got = [];
    this.id = -1;
    return whole;
  }
}
