import { useEffect, useRef, useState } from "react";
import { BookOpen, CircleHelp, Hammer, LogOut, Menu, Settings, X } from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { FindButton, gameOfPath } from "./library/quickFindShell.tsx";
import { useAuth } from "../api.ts";
import { logOut } from "../firebase.ts";
import { useThemeId } from "../theme.ts";
import { Logo } from "./Logo.tsx";

export function TopBar() {
  const { user } = useAuth();
  const theme = useThemeId();
  // On a game's pages, Quick find (Ctrl K) searches its library; this button opens it on touch screens.
  // The library's own header has a bigger one.
  const path = useLocation().pathname;
  const inGame = !!gameOfPath(path) && !path.startsWith("/library/");
  return (
    <header className="topbar">
      <Link to="/" className="brand" title={`SoLP ${__APP_RELEASE__} · build ${__APP_VERSION__}`}><Logo small />SoLP</Link>
      {theme === "reception" && <ConsoleClock />}
      <nav className="topbar-links" aria-label="Main">
        {user && (
          <>
            <NavLink to="/workshop" className="topbar-link" data-tour="nav-workshop">
              Workshop
            </NavLink>
            <NavLink to="/library" className="topbar-link" data-tour="nav-library">
              Library
            </NavLink>
          </>
        )}
        <NavLink to="/help" className="topbar-link" data-tour="nav-help">
          Help
        </NavLink>
      </nav>
      {user && inGame && <FindButton className="topbar-find" />}
      {user === null && (
        <Link to="/login" className="topbar-login">
          Log in
        </Link>
      )}
      {user && <PhoneMenu name={user.displayName} />}
      {user && (
        <span className="topbar-user">
          <span className="topbar-name">{user.displayName}</span>
          <Link to="/settings" className="topbar-settings" data-tour="nav-settings" aria-label="Account settings" title="Account settings">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </Link>
          <button
            className="link"
            onClick={() => void logOut("/")}
          >
            Log out
          </button>
        </span>
      )}
    </header>
  );
}

/** Reception's console clock in the top bar: the local time, ticking each second. Only that theme draws it. */
function ConsoleClock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setT(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <span className="topbar-clock" aria-hidden="true">
      <small>Local time</small>
      {pad(t.getHours())}:{pad(t.getMinutes())}:{pad(t.getSeconds())}
    </span>
  );
}

/** Phones: the links and the account in one menu, so the bar never wraps or pushes Log out off the screen. */
function PhoneMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const path = useLocation().pathname;
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => (document.removeEventListener("mousedown", close), document.removeEventListener("keydown", close));
  }, [open]);
  return (
    <div ref={box} className="topbar-menu-wrap">
      <button type="button" className="topbar-menu-btn quiet" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </button>
      {open && (
        <div className="topbar-menu" role="menu">
          <span className="muted small" style={{ padding: "6px 12px" }}>{name}</span>
          <Link to="/workshop" role="menuitem"><Hammer aria-hidden="true" />Workshop</Link>
          <Link to="/library" role="menuitem"><BookOpen aria-hidden="true" />Library</Link>
          <Link to="/help" role="menuitem"><CircleHelp aria-hidden="true" />Help</Link>
          <Link to="/settings" role="menuitem"><Settings aria-hidden="true" />Account settings</Link>
          <button type="button" role="menuitem" onClick={() => void logOut("/")}><LogOut aria-hidden="true" />Log out</button>
        </div>
      )}
    </div>
  );
}
