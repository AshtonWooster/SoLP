// Quick find (Ctrl K or ⌘K, or the Find button): one search box over a game's Campaign library from
// any of the game's pages, with filters (`kind:person in:Lore tag:clue shared:everyone edited:week`).
// The GM can include the game's other assets (maps, characters, items, equipment, Pages, effects,
// VFX); that switch starts off, because it reads those collections, once per visit.
//
// Reads: none on the library page, which hands over the entries it already has. Elsewhere, the
// library and the game's document are read the first time Quick find opens on that page, and kept
// while you stay, so opening it again reads nothing new.
import { CornerDownLeft, Plus, Search, X } from "lucide-react";
import { useProvided } from "./quickFindShell.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isGameGm } from "../../../shared/gms.ts";
import type { LibraryEntry } from "../../../shared/library.ts";
import { FIND_HINTS, findAssets, findEntries, parseFind } from "../../../shared/libraryBrowse.ts";
import { ASSET_TYPES, type AssetRow } from "../../../shared/libraryAssets.ts";
import { type GameDoc, playersCanReadLibrary } from "../../../shared/types.ts";
import { useDoc } from "../../api.ts";
import { friendlyError } from "../../firebase.ts";
import { useAllAssetRows } from "./AssetParts.tsx";
import { AssetIcon } from "./Browse.tsx";
import { createEntry, KindIcon, kindLabel, useGmLibrary, usePlayerLibrary } from "./LibraryParts.tsx";

type Entries = Record<string, LibraryEntry>;

export function QuickFindLoader({ gameId, uid, open, onClose }: { gameId: string; uid: string; open: boolean; onClose: () => void }) {
  const game = useDoc<GameDoc>(`games/${gameId}`);
  const isGm = isGameGm(game.data, uid);
  const member = !!game.data?.memberIds?.includes(uid);
  const fromPage = useProvided(gameId);
  const gmEntries = useGmLibrary(!fromPage && isGm ? gameId : null);
  const playerOn = !fromPage && member && !isGm && !!game.data && playersCanReadLibrary(game.data);
  const player = usePlayerLibrary(gameId, uid, playerOn);
  if (!open || game.loading) return null;
  const entries = fromPage ?? (isGm ? gmEntries : player.entries);
  const note = !member ? "Only people in this game can search its library." : !isGm && !playersCanReadLibrary(game.data!) ? "Your GM hasn't opened the library to players." : player.error;
  return <QuickFindDialog gameId={gameId} entries={entries} gm={isGm} note={note} onClose={onClose} />;
}

let rememberAssets = false;

/** The Quick find box and its results. */
export function QuickFindDialog({ gameId, entries, gm, note, onClose }: { gameId: string; entries: Entries | undefined; gm: boolean; note?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [withAssets, setWithAssets] = useState(gm && rememberAssets);
  const [at, setAt] = useState(0);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const assets = useAllAssetRows(gameId, gm && withAssets);
  const q = useMemo(() => parseFind(text), [text]);
  const found = useMemo(() => (entries ? findEntries(entries, q) : []), [entries, q]);
  const foundAssets = useMemo(() => (assets && (q.words || q.kind) ? findAssets(assets, q) : []), [assets, q]);
  type Hit = { key: string; go: () => void | Promise<void> };
  const hits: Hit[] = [
    ...found.map((f) => ({ key: `e:${f.id}`, go: () => navigate(f.entry.kind === "folder" ? `/library/${gameId}?in=${encodeURIComponent(`folder:${f.id}`)}` : `/library/${gameId}?entry=${encodeURIComponent(f.id)}`) })),
    ...foundAssets.map((r) => ({ key: `a:${r.type}:${r.id}`, go: () => navigate(r.href) })),
    ...(gm && q.words
      ? [
          {
            key: "new",
            go: async () => {
              try {
                const id = await createEntry(gameId, "doc", { name: q.words, now: Date.now() });
                navigate(`/library/${gameId}?entry=${encodeURIComponent(id)}&edit=1`);
              } catch (err) {
                setError(friendlyError(err));
              }
            },
          },
        ]
      : []),
  ];
  useEffect(() => setAt(0), [text, withAssets]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    document.querySelector(".qf-hit.on")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const go = async (i: number) => {
    const h = hits[i];
    if (!h) return;
    await h.go();
    onClose();
  };
  const addHint = (hint: string) => {
    setText((t) => (t.trim() ? `${hint} ${t.trim()}` : `${hint.replace(/:.*/, ":")}`));
    input.current?.focus();
  };
  let n = -1;
  const row = (key: string, content: React.ReactNode) => {
    n++;
    const i = n;
    return (
      <button key={key} type="button" role="option" aria-selected={at === i} className={"qf-hit" + (at === i ? " on" : "")} onMouseMove={() => setAt(i)} onClick={() => void go(i)}>
        {content}
        {at === i && (
          <span className="qf-enter muted small" aria-hidden="true">
            <CornerDownLeft /> open
          </span>
        )}
      </button>
    );
  };
  return (
    <div className="qf-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="qf panel" role="dialog" aria-modal="true" aria-label="Quick find">
        <div className="qf-box">
          <Search aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="qf-list"
            aria-label="Find anything in this game"
            placeholder={gm ? "Find anything in this game…" : "Find in the library…"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((a) => Math.min(hits.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                void go(at);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <button type="button" className="lib-icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="qf-hints muted small">
          Narrow it:
          {FIND_HINTS.filter((h) => gm || !h.startsWith("in:")).map((h) => (
            <button key={h} type="button" className="qf-token" onClick={() => addHint(h)}>
              {h}
            </button>
          ))}
        </div>
        <div className="qf-list" id="qf-list" role="listbox" aria-label="Results">
          {note && <p className="muted small qf-note">{note}</p>}
          {!entries && !note && <p className="muted small qf-note">Loading the library…</p>}
          {entries && (
            <>
              <h3 className="lib-rail-head">
                {q.words || q.kind || q.tag || q.folder || q.shared || q.days ? "Campaign library" : "Recently edited"}
                <span className="lib-count-n">{found.length}</span>
              </h3>
              {found.length === 0 && <p className="muted small qf-note">Nothing in the library matches.</p>}
              {found.map((f) =>
                row(
                  `e:${f.id}`,
                  <>
                    <KindIcon kind={f.entry.kind} />
                    <b className="qf-name">{f.entry.name}</b>
                    <span className="muted small qf-path">{f.path || kindLabel(f.entry.kind)}</span>
                    {f.context && <span className="muted small qf-context">{f.context}</span>}
                  </>,
                ),
              )}
            </>
          )}
          {gm && withAssets && (
            <>
              <h3 className="lib-rail-head">
                Game assets <span className="lib-count-n">{assets ? foundAssets.length : "…"}</span>
              </h3>
              {!assets && <p className="muted small qf-note">Loading the game's assets…</p>}
              {assets && !q.words && !q.kind && <p className="muted small qf-note">Type a name, or kind:map, kind:item…</p>}
              {foundAssets.map((r: AssetRow) =>
                row(
                  `a:${r.type}:${r.id}`,
                  <>
                    <AssetIcon type={r.type} />
                    <b className="qf-name">{r.name}</b>
                    <span className="muted small qf-path">
                      {assetLine(r)}
                    </span>
                  </>,
                ),
              )}
            </>
          )}
          {gm && q.words && (
            <>
              <h3 className="lib-rail-head">Actions</h3>
              {row(
                "new",
                <>
                  <Plus className="kind-icon" aria-hidden="true" />
                  <span>New document named “{q.words}”</span>
                </>,
              )}
            </>
          )}
          {error && <p className="error small qf-note">{error}</p>}
        </div>
        <div className="qf-foot muted small">
          {gm && (
            <label className="qf-switch">
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={withAssets}
                onChange={(e) => {
                  setWithAssets(e.target.checked);
                  rememberAssets = e.target.checked;
                }}
              />
              Include game assets
              <span className="qf-cost">reads maps, characters, items, equipment, Pages, effects and VFX once while you stay</span>
            </label>
          )}
          <span className="grow" />
          <span>↑↓ move · Enter open · Esc close</span>
        </div>
      </div>
    </div>
  );
}

/** "Character · Enemy · Rank 8": the asset's kind, then its details, without saying the kind twice. */
function assetLine(r: AssetRow): string {
  const label = ASSET_TYPES.find((t) => t.key === r.type)?.label ?? "";
  return r.detail.startsWith(label) || r.detail.startsWith(r.group) ? r.detail : `${label} · ${r.detail}`;
}
