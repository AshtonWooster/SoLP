import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { FindButton, gameOfPath } from "./library/quickFindShell.tsx";
import { useAuth } from "../api.ts";
import { logOut } from "../firebase.ts";
import { useThemeId } from "../theme.ts";

export function TopBar() {
  const { user } = useAuth();
  const theme = useThemeId();
  // On a game's pages, Quick find (Ctrl K) searches its library; this button opens it on touch screens.
  // The library's own header has a bigger one.
  const path = useLocation().pathname;
  const inGame = !!gameOfPath(path) && !path.startsWith("/library/");
  return (
    <header className="topbar">
      <Link to="/" className="brand" title={`SoLP ${__APP_RELEASE__} · build ${__APP_VERSION__}`}>SoLP</Link>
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
