import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

export type MoreItem = { label: string; icon?: ReactNode; danger?: boolean } & ({ onPick: () => void } | { to: string });

/** "⋯": the page's or editor's less-used actions in one menu, always in the same place (design/cohesion-audit). */
export function MoreMenu({ items, label = "More actions" }: { items: MoreItem[]; label?: string }) {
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
  if (!items.length) return null;
  return (
    <div className="new-menu" ref={box}>
      <button type="button" className="icon" aria-label={label} title={label} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal aria-hidden="true" />
      </button>
      {open && (
        <div className="new-menu-list toolbar-dropdown" role="menu">
          {items.map((it) =>
            "to" in it ? (
              <Link key={it.label} to={it.to} role="menuitem" className="new-menu-link">
                {it.icon}
                {it.label}
              </Link>
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                className={it.danger ? "danger" : undefined}
                onClick={() => {
                  setOpen(false);
                  it.onPick();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
