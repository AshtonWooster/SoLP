// The "Why?" button on a log line (shared/why.ts): opens the breakdown of what changed a die's
// Power or a hit's damage, effect by effect.
import { useState } from "react";
import type { WhyView } from "../../shared/why.ts";

export function WhyButton({ why, label = "Why?" }: { why: WhyView[]; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="why-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <div className="why-box">
          {why.map((w, i) => (
            <div key={i} className="why-one">
              <strong>{w.title}</strong>
              <ul className="plain">
                {w.parts.map((p, j) => (
                  <li key={j}>{p}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
