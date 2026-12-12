import { ChevronDown, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface NewChoice {
  label: string;
  icon?: ReactNode;
  onPick: () => void;
}

/**
 * The page's main "New" button, gold, top right (design/cohesion-audit). With one kind it makes it
 * straight away; with several it opens a short menu of kinds ("New ▾").
 */
export function NewButton({ label, choices, disabled }: { label: string; choices: NewChoice[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => (document.removeEventListener("mousedown", close), document.removeEventListener("keydown", close));
  }, [open]);
  if (choices.length === 1) {
    return (
      <button type="button" className="go" onClick={choices[0].onPick} disabled={disabled}>
        <Plus aria-hidden="true" />
        {label}
      </button>
    );
  }
  return (
    <div className="new-menu" ref={box}>
      <button type="button" className="go" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" disabled={disabled}>
        <Plus aria-hidden="true" />
        {label}
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className="new-menu-list toolbar-dropdown" role="menu">
          {choices.map((c) => (
            <button
              key={c.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                c.onPick();
              }}
            >
              {c.icon}
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
