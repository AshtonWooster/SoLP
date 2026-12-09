// An automated effect's name on a Page that tells what the effect does: hover it (or tap or focus it on a
// phone) and its rules show in a small card beside it. The card is drawn over everything, kept on screen.
import { useState, type FocusEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import type { EffectDef } from "../../../shared/effects.ts";
import { effectText } from "./EffectBuilder.tsx";
import { TIP_WIDTH, tipPosition } from "./tipPosition.ts";

/** What an effect does, in words: its rules, or the note its maker wrote when it has none. */
export function effectSummary(def: EffectDef, library: Record<string, EffectDef>): string {
  return effectText(def, library).trim() || def.note?.trim() || "No rules written for it yet.";
}

export function EffectTip({ def, library }: { def: EffectDef; library: Record<string, EffectDef> }) {
  const [at, setAt] = useState<ReturnType<typeof tipPosition> | null>(null);
  const show = (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => setAt(tipPosition(e.currentTarget.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }));
  const hide = () => setAt(null);
  const text = effectSummary(def, library);
  return (
    <>
      <span
        className="effect-tip"
        tabIndex={0}
        aria-label={`${def.name}: ${text}`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        // A tap inside a Page that can be picked shouldn't also pick it.
        onClick={(e) => e.stopPropagation()}
      >
        {def.name}
      </span>
      {at &&
        createPortal(
          <span className="effect-tip-card" role="tooltip" style={{ ...at, width: TIP_WIDTH }}>
            <strong>{def.name}</strong>
            <span className="pre">{text}</span>
          </span>,
          document.body,
        )}
    </>
  );
}
