import { X, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePrefs } from "../prefs.ts";
import { useDrag } from "./drag.ts";
import { useDialogFocus } from "./useDialogFocus.ts";
import { railFitColumns, railPopupShift } from "./gmScreen.ts";

/**
 * The GM's icon rail down the left of the map (Game Mode and Edit Mode). Each tool's name shows
 * beside it on hover, or under every icon when the GM turns on "Labels under the GM tools" in
 * their account settings. When the window is too short for one column of tools (most laptops), the
 * rail turns into two columns, so every tool stays on screen and one click away.
 */
export function Rail({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const { railLabels } = usePrefs();
  const ref = useRef<HTMLElement>(null);
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const rail = ref.current;
    const room = rail?.parentElement;
    if (!rail || !room) return;
    const measure = () => {
      // Only for the column beside the map: on a narrow screen the rail is a row that wraps.
      if (window.matchMedia("(max-width: 800px)").matches) return setColumns(1);
      const style = getComputedStyle(rail);
      const px = (v: string) => parseFloat(v) || 0;
      const items = [...rail.children].map((n) => {
        const s = getComputedStyle(n);
        return { height: (n as HTMLElement).offsetHeight + px(s.marginTop) + px(s.marginBottom), sep: n.classList.contains("rail-sep") };
      });
      const chrome = px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth);
      // Two columns on most laptops, three on a short window, so no tool runs off the bottom.
      setColumns(railFitColumns(items, px(style.rowGap), chrome, room.clientHeight));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(room);
    return () => watch.disconnect();
  }, [railLabels]);
  return (
    <nav
      ref={ref}
      className={"gm-toolbar" + (railLabels ? " labelled" : "") + (columns >= 2 ? " two-col" : "") + (columns >= 3 ? " three-col" : "") + (className ? ` ${className}` : "")}
      aria-label={label}
    >
      {children}
    </nav>
  );
}

/** A plain rail button: a tool to pick, a switch to flip, or an action. */
export function RailButton({
  icon: Icon,
  label,
  ariaLabel,
  pressed,
  disabled,
  title,
  onClick,
}: {
  icon: LucideIcon;
  /** Its short name, shown on hover or under the icon. */
  label: string;
  /** A fuller name for screen readers, when the short one isn't clear on its own. */
  ariaLabel?: string;
  /** For a tool or switch: whether it's on. Leave out for a one-off action like Undo. */
  pressed?: boolean;
  disabled?: boolean;
  /** A longer explanation shown by the browser on hover (shortcuts, what it does). */
  title?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="rail-btn" aria-label={ariaLabel ?? label} aria-pressed={pressed} disabled={disabled} title={title} onClick={onClick}>
      <Icon aria-hidden="true" />
      <span className="rail-tip" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

/** A button on the rail that opens a menu beside it; clicking outside closes it. */
export function ToolbarMenu({
  icon: Icon,
  title,
  label,
  badge,
  wide,
  disabled,
  disabledTitle,
  children,
}: {
  /** Its icon on the rail beside the map; the label shows beside it on hover. */
  icon: LucideIcon;
  title: string;
  label: ReactNode;
  /** A count or mark on the button's corner (popups up, unread messages). */
  badge?: ReactNode;
  wide?: boolean;
  disabled?: boolean;
  disabledTitle?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useDrag<HTMLDivElement>();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.(".overlay") && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="toolbar-menu" ref={ref}>
      <button className={"rail-btn" + (open ? " on" : "")} aria-expanded={open} aria-label={title} disabled={disabled} title={disabled ? disabledTitle : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon aria-hidden="true" />
        <span className="rail-tip" aria-hidden="true">
          {label}
        </span>
        {badge}
      </button>
      {open && !disabled && (
        <ToolbarDropdown wide={wide} title={title} drag={drag}>
          <header className="popup-head" {...drag.handle}>
            <strong>{title}</strong>
            <button type="button" className="icon" aria-label="Close" onClick={() => setOpen(false)}>
              <X aria-hidden="true" />
            </button>
          </header>
          <div className="popup-body">{children(() => setOpen(false))}</div>
        </ToolbarDropdown>
      )}
    </div>
  );
}

/**
 * A rail menu's box. It opens level with its button, moved up just enough to end inside the
 * window, so the GM never scrolls the page to reach it. Focus moves into it when it opens and back
 * to its button when it closes; Tab isn't trapped, since the map stays usable beside it.
 */
function ToolbarDropdown({ wide, title, drag, children }: { wide?: boolean; title: string; drag: ReturnType<typeof useDrag<HTMLDivElement>>; children: ReactNode }) {
  useDialogFocus(drag.ref, false);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const box = drag.ref.current;
    const anchor = box?.parentElement;
    if (!box || !anchor) return;
    const place = () => {
      // Only beside the rail: on a narrow screen the menu drops below a row of buttons instead.
      const beside = getComputedStyle(box).left !== "0px";
      setShift(beside ? railPopupShift(anchor.getBoundingClientRect().top, box.offsetHeight, window.innerHeight) : 0);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    window.addEventListener("resize", place);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [drag.ref]);
  return (
    <div
      className={"toolbar-dropdown" + (wide ? " wide" : "")}
      role="dialog"
      aria-label={title}
      ref={drag.ref}
      style={{ ...drag.style, ...(shift ? { top: `${shift}px` } : null) }}
      tabIndex={-1}
    >
      {children}
    </div>
  );
}
