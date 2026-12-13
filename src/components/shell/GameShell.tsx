import {
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Flame,
  House,
  Layers,
  Library as LibraryIcon,
  Map as MapIcon,
  Menu,
  MonitorPlay,
  Package,
  Play,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  UserPen,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { gameNav, placeOfPath, PLACE_NAMES, samePlaceIn, type NavGroup, type PlaceKey } from "../../../shared/gameNav.ts";
import { isGameGm } from "../../../shared/gms.ts";
import { playersCanReadLibrary, type GameDoc } from "../../../shared/types.ts";
import { useAuth, useDoc } from "../../api.ts";
import { useLibraryGames } from "../library/LibrarySwitcher.tsx";
import { TopBar } from "../TopBar.tsx";

const ICONS: Record<PlaceKey, LucideIcon> = {
  overview: House,
  run: Play,
  board: MonitorPlay,
  remote: Smartphone,
  play: Smartphone,
  character: UserPen,
  maps: MapIcon,
  characters: Users,
  items: Package,
  equipment: Shield,
  pages: Layers,
  effects: Sparkles,
  vfx: Flame,
  library: LibraryIcon,
  packages: ArrowLeftRight,
  settings: Settings,
};

const COLLAPSED_KEY = "solp.railCollapsed";

/**
 * Below this window width the game rail starts folded to icons, so the page beside it keeps room for
 * its editors; opening it there lasts until you leave the page. Phones (760px and less) use the tab bar.
 */
export const RAIL_FOLD_WIDTH = 1200;
const NARROW_QUERY = `(max-width: ${RAIL_FOLD_WIDTH - 1}px)`;

function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(NARROW_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW_QUERY);
    if (!mq) return;
    const change = () => setNarrow(mq.matches);
    change();
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, []);
  return narrow;
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Every page of a game, in one frame (design/cohesion-audit): the top bar, the game rail on the left
 * (a bar along the bottom on phones) and the page. `width="reading"` keeps forms and text to a
 * comfortable line length; `workspace` (the default) uses the whole width for lists and editors.
 *
 * The rail's game document comes from the same live listener the page already has (Firestore shares
 * one listener per document), so it costs no extra reads. The game switcher reads your games once,
 * only when you open it.
 */
export function GameShell({
  gameId,
  width = "workspace",
  iconRail = false,
  className = "",
  children,
}: {
  gameId: string;
  width?: "workspace" | "reading";
  /** For pages with a side rail of their own (the Library's shelves): the game rail starts folded to icons, and opening it lasts until you leave. */
  iconRail?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const game = useDoc<GameDoc>(gameId ? `games/${gameId}` : null);
  const isGm = isGameGm(game.data, user?.id);
  const groups = game.data ? gameNav({ gameId, isGm, uid: user?.id, playersReadLibrary: playersCanReadLibrary(game.data) }) : [];
  const [saved, setCollapsed] = useState(() => iconRail || readCollapsed());
  const narrow = useNarrowWindow();
  const [openWhileNarrow, setOpenWhileNarrow] = useState(false);
  const collapsed = narrow ? !openWhileNarrow : saved;
  const toggle = () => {
    if (narrow) return setOpenWhileNarrow((o) => !o);
    setCollapsed((c) => {
      if (iconRail) return !c;
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        // Blocked storage: the rail just opens again next time.
      }
      return !c;
    });
  };
  return (
    <>
      <TopBar />
      <div className={`shell ${collapsed ? "rail-collapsed" : ""}`}>
        {game.data && (
          <GameRail gameId={gameId} name={game.data.name} isGm={isGm} groups={groups} collapsed={collapsed} onToggle={toggle} />
        )}
        <div className={`shell-content ${width} ${className}`}>{children}</div>
      </div>
      {game.data && <GameTabBar gameId={gameId} isGm={isGm} groups={groups} />}
    </>
  );
}

function GameRail({ gameId, name, isGm, groups, collapsed, onToggle }: { gameId: string; name: string; isGm: boolean; groups: NavGroup[]; collapsed: boolean; onToggle: () => void }) {
  const { user } = useAuth();
  const path = useLocation().pathname;
  const here = placeOfPath(path, gameId, user?.id);
  return (
    <nav className="game-rail" aria-label={`${name}: pages`}>
      <GameSwitcher gameId={gameId} name={name} isGm={isGm} collapsed={collapsed} />
      {groups.map((g) => (
        <div key={g.label} className="game-rail-group">
          <span className="game-rail-head">{g.label}</span>
          {g.places.map((p) => {
            const Icon = ICONS[p.key];
            return (
              <Link key={p.key} to={p.href} className={`game-rail-link${p.key === here ? " on" : ""}`} aria-current={p.key === here ? "page" : undefined} title={collapsed ? p.label : undefined} data-place={p.key}>
                <Icon aria-hidden="true" />
                <span className="game-rail-label">{p.label}</span>
                {p.screen && <span className="game-rail-screen" aria-hidden="true" title="Full screen" />}
              </Link>
            );
          })}
        </div>
      ))}
      <button type="button" className="game-rail-toggle" onClick={onToggle} aria-label={collapsed ? "Show the page names" : "Hide the page names"} title={collapsed ? "Show the page names" : "Hide the page names"}>
        {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
        <span className="game-rail-label">Hide names</span>
      </button>
    </nav>
  );
}

/** The game's name at the top of the rail, opening a list of your other games (read once, when opened). */
function GameSwitcher({ gameId, name, isGm, collapsed }: { gameId: string; name: string; isGm: boolean; collapsed: boolean }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const { games, error } = useLibraryGames(user?.id, open);
  const path = useLocation().pathname;
  const box = useRef<HTMLDivElement>(null);
  const crest = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The list is wider than the rail, and the rail scrolls (so it clips what spills out of it) and is
  // its own layer: the list goes on the page's top level instead, under the game's name, and follows it.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return setAt(null);
    const place = () => {
      const r = crest.current?.getBoundingClientRect();
      if (r) setAt({ top: r.bottom + 4, left: r.left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, collapsed]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => (document.removeEventListener("mousedown", close), document.removeEventListener("keydown", close));
  }, [open]);
  useEffect(() => setOpen(false), [gameId]);
  return (
    <div className="game-rail-switch" ref={box}>
      <button type="button" className="game-rail-crest" ref={crest} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" title={collapsed ? `${name}: switch game` : "Switch game"}>
        <span className="game-rail-seal" aria-hidden="true">{(name || "?").charAt(0).toUpperCase()}</span>
        <span className="game-rail-label game-rail-name">
          <strong>{name || "Untitled game"}</strong>
          <small>{isGm ? "You run this game" : "You play in this game"}</small>
        </span>
        <ChevronDown className="game-rail-label" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div className="game-rail-menu toolbar-dropdown" role="menu" ref={list} style={at ? { top: at.top, left: at.left } : { visibility: "hidden" }}>
            <Link to="/" className="game-rail-menu-item" role="menuitem">
              All your games
            </Link>
            {error && <p className="error small">{error}</p>}
            {!games && !error && <p className="muted small">Loading your games…</p>}
            {games
              ?.filter((g) => g.id !== gameId)
              .map((g) => (
                <Link key={g.id} to={samePlaceIn(path, gameId, g.id, g.role === "gm", user?.id)} className="game-rail-menu-item" role="menuitem">
                  <span>{g.name}</span>
                  <small className="muted">{g.role === "gm" ? "GM" : "Player"}</small>
                </Link>
              ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Phones: four places along the bottom, and More for the rest of the rail. */
function GameTabBar({ gameId, isGm, groups }: { gameId: string; isGm: boolean; groups: NavGroup[] }) {
  const { user } = useAuth();
  const path = useLocation().pathname;
  const here = placeOfPath(path, gameId, user?.id);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const all = groups.flatMap((g) => g.places);
  const pick: PlaceKey[] = isGm ? ["overview", "run", "characters", "library"] : ["play", "character", "items", "overview"];
  const short: Partial<Record<PlaceKey, string>> = { overview: "Game", run: "Run", play: "Table", character: "Character" };
  const tabs = pick.map((k) => all.find((p) => p.key === k)).filter((p) => !!p);
  return (
    <>
      <nav className="game-tabbar" aria-label="Game pages">
        {tabs.map((p) => {
          const Icon = ICONS[p.key];
          return (
            <NavLink key={p.key} to={p.href} end className={p.key === here ? "on" : undefined} aria-current={p.key === here ? "page" : undefined}>
              <Icon aria-hidden="true" />
              <span>{short[p.key] ?? p.label}</span>
            </NavLink>
          );
        })}
        <button type="button" className={more ? "on" : undefined} onClick={() => setMore((m) => !m)} aria-expanded={more}>
          {more ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          <span>More</span>
        </button>
      </nav>
      {more && (
        <div className="game-tabbar-sheet" role="dialog" aria-label="All of this game's pages">
          {groups.map((g) => (
            <div key={g.label} className="game-rail-group">
              <span className="game-rail-head">{g.label}</span>
              {g.places.map((p) => {
                const Icon = ICONS[p.key];
                return (
                  <Link key={p.key} to={p.href} className={`game-rail-link${p.key === here ? " on" : ""}`} aria-current={p.key === here ? "page" : undefined} onClick={() => setMore(false)}>
                    <Icon aria-hidden="true" />
                    <span className="game-rail-label">{p.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
          <Link to="/" className="game-rail-link">
            <BookOpen aria-hidden="true" />
            <span className="game-rail-label">All your games</span>
          </Link>
        </div>
      )}
    </>
  );
}

/**
 * The same header on every page (design/cohesion-audit): where you are, the title, one line on what the
 * page is for, and the page's actions on the right, with the main one in gold. Each theme adds its own
 * flourish under it (themes-menus.css, .page-head::after).
 */
export function PageHeader({
  crumbs,
  title,
  description,
  actions,
  children,
  className = "",
}: {
  crumbs?: { label: string; to?: string }[];
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`page-head ${className}`}>
      {crumbs && crumbs.length > 0 && (
        <nav className="page-crumbs" aria-label="You are here">
          {crumbs.map((c, i) => (
            <span key={i}>
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
              <span className="page-crumb-sep" aria-hidden="true">
                ›
              </span>
            </span>
          ))}
        </nav>
      )}
      <div className="page-head-row">
        <div className="page-head-text">
          <h1>{title}</h1>
          {description && <p className="page-head-desc">{description}</p>}
        </div>
        {actions && <div className="page-head-actions">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** Breadcrumbs for a page of a game: the game's name, then the rail group the page sits in. */
export function gameCrumbs(gameId: string, gameName: string | undefined, group?: string): { label: string; to?: string }[] {
  return [{ label: gameName || "Game", to: `/games/${gameId}` }, ...(group ? [{ label: group }] : [])];
}

export { PLACE_NAMES };
