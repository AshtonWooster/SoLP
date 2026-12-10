// Quick find's always-loaded part: the keyboard shortcut, the Find button, and the entries the
// library page hands over. The search itself (QuickFind.tsx) loads the first time it opens.
import { Search } from "lucide-react";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import type { LibraryEntry } from "../../../shared/library.ts";
import { useAuth } from "../../api.ts";

type Entries = Record<string, LibraryEntry>;
const QuickFindLoader = lazy(() => import("./QuickFind.tsx").then((m) => ({ default: m.QuickFindLoader })));

// ---- What the library page already has ----

let provided: { gameId: string; entries: Entries } | null = null;
const providers = new Set<() => void>();
const notify = () => providers.forEach((l) => l());

/** The library page hands Quick find the entries it already loaded, so searching reads nothing. */
export function useProvideQuickFind(gameId: string, entries: Entries | undefined) {
  useEffect(() => {
    if (!entries) return;
    provided = { gameId, entries };
    notify();
    return () => {
      if (provided?.entries === entries) provided = null;
      notify();
    };
  }, [gameId, entries]);
}

export function useProvided(gameId: string): Entries | undefined {
  const p = useSyncExternalStore(
    (l) => {
      providers.add(l);
      return () => void providers.delete(l);
    },
    () => provided,
    () => null,
  );
  return p?.gameId === gameId ? p.entries : undefined;
}

/** Opens Quick find from a button. */
export function openQuickFind() {
  window.dispatchEvent(new Event("solp-quickfind"));
}

/** The game a page belongs to, from its address: /games/<id>/… or /library/<id>. */
export function gameOfPath(path: string): string {
  return path.match(/^\/(?:games|library)\/([^/?#]+)/)?.[1] ?? "";
}

/** Whether a key press opens Quick find: Ctrl K, or ⌘K on a Mac. */
export function isFindKey(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
}

/** Quick find, on every page of a game. Mounted once, beside the routes. */
export function QuickFindHost() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const gameId = gameOfPath(pathname);
  const [open, setOpen] = useState(false);
  // Once opened on a game, its library stays loaded while you stay in that game.
  const [armed, setArmed] = useState("");
  useEffect(() => {
    if (!gameId || !user) return;
    const key = (e: KeyboardEvent) => {
      if (!isFindKey(e)) return;
      e.preventDefault();
      setOpen((o) => !o);
      setArmed(gameId);
    };
    const button = () => {
      setOpen(true);
      setArmed(gameId);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("solp-quickfind", button);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("solp-quickfind", button);
    };
  }, [gameId, user]);
  useEffect(() => setOpen(false), [pathname]);
  if (!gameId || !user || armed !== gameId) return null;
  return (
    <Suspense fallback={null}>
      <QuickFindLoader gameId={gameId} uid={user.id} open={open} onClose={() => setOpen(false)} />
    </Suspense>
  );
}

/** A Find button for top bars and headers: opens Quick find. */
export function FindButton({ className = "" }: { className?: string }) {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <button type="button" className={"lib-find " + className} onClick={openQuickFind} aria-keyshortcuts="Control+K Meta+K" title="Quick find">
      <Search aria-hidden="true" />
      <span className="lib-find-label">Find anything</span>
      <kbd className="lib-kbd">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

