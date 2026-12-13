// Quick emotes (shared/emotes.ts): reactions floating up from tokens, and the row of buttons that
// sends one. Each person hides them all with the "Show emotes" preference.
import type { Emote } from "../../../shared/emotes.ts";
import { EMOTES, emoteOf } from "../../../shared/emotes.ts";
import type { Token } from "../../../shared/types.ts";
import { usePrefs } from "../../prefs.ts";

/** The emotes over this map's tokens, each floating up from its token's tile. */
export function EmoteLayer({ emotes, tokens, width, height }: { emotes?: Emote[]; tokens: Record<string, Token>; width: number; height: number }) {
  const { showEmotes } = usePrefs();
  const shown = showEmotes ? (emotes ?? []).filter((e) => tokens[e.tokenId]) : [];
  if (!shown.length) return null;
  // Several from one token stack up instead of covering each other.
  const nth = new Map<string, number>();
  return (
    <div className="emote-layer" aria-live="polite">
      {shown.map((e) => {
        const t = tokens[e.tokenId];
        const def = emoteOf(e.emote)!;
        const n = nth.get(t.id) ?? 0;
        nth.set(t.id, n + 1);
        return (
          <span
            key={e.id}
            className="map-emote"
            role="status"
            aria-label={`${t.name}: ${def.label}`}
            style={{ left: `${((t.x + 0.5 + (n % 3) * 0.28 - 0.28) / Math.max(1, width)) * 100}%`, top: `${((t.y + 0.15) / Math.max(1, height)) * 100}%` }}
          >
            {def.emoji}
          </span>
        );
      })}
    </div>
  );
}

/** The emote buttons: tap one to float it over the token. */
export function EmotePicker({ onPick, className = "" }: { onPick: (key: string) => void; className?: string }) {
  return (
    <div className={"emote-picker " + className} role="group" aria-label="Emotes">
      {EMOTES.map((e) => (
        <button key={e.key} type="button" className="emote-button" aria-label={e.label} title={e.label} onClick={() => onPick(e.key)}>
          <span aria-hidden="true">{e.emoji}</span>
        </button>
      ))}
    </div>
  );
}
