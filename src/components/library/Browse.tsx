// The Campaign library's browsing parts (design/library-redesign in the project files): the rail of
// shelves and folders, the list and grid of entries, the reading drawer, the New menu and the tags
// field. src/screens/Library.tsx puts them together as the Shelves layout or the Card catalog.
import {
  Backpack,
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  Folder,
  FolderOpen,
  Layers,
  LayoutGrid,
  List,
  Map as MapIcon,
  Network,
  Pencil,
  Pin,
  PinOff,
  Plus,
  ScrollText,
  Shield,
  Sparkles,
  Tag,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { backlinks, folderPath, parentOf, sharingLabel, type LibraryEntry, type LibraryKind } from "../../../shared/library.ts";
import {
  ageLabel,
  allTags,
  CAMPAIGN_SHELVES,
  folderCount,
  snippet,
  type CampaignShelf,
  type LibraryPlace,
} from "../../../shared/libraryBrowse.ts";
import { ASSET_TYPES, type AssetRow, type AssetType } from "../../../shared/libraryAssets.ts";
import { EntryEditor, EntryView, KindIcon, kindLabel, type Entries, type PlayerName } from "./LibraryParts.tsx";

export const ASSET_ICONS: Record<AssetType, LucideIcon> = { map: MapIcon, character: Users, item: Backpack, equipment: Shield, page: Layers, effect: Sparkles, vfx: Flame };

export function AssetIcon({ type }: { type: AssetType }) {
  const Icon = ASSET_ICONS[type];
  return <Icon className={`kind-icon kind-${type}`} aria-hidden="true" />;
}

/** Whether the screen is phone-sized, following the window as it changes. */
export function useNarrow(px = 800): boolean {
  const query = `(max-width: ${px}px)`;
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    on();
    return () => m.removeEventListener("change", on);
  }, [query]);
  return narrow;
}

/** The list's layout on this device: rows or cards. */
export function useListView(): ["list" | "grid", (v: "list" | "grid") => void] {
  const [v, setV] = useState<"list" | "grid">(() => {
    try {
      return localStorage.getItem("solp-library-view") === "grid" ? "grid" : "list";
    } catch {
      return "list";
    }
  });
  return [
    v,
    (next) => {
      setV(next);
      try {
        localStorage.setItem("solp-library-view", next);
      } catch {
        // Storage refused: it lasts until the page closes.
      }
    },
  ];
}

// ---- Where an entry is ----

/** "Locations / Districts", or "" at the top level. */
export function pathLabel(entries: Entries, e: LibraryEntry): string {
  return folderPath(entries, parentOf(entries, e))
    .map((f) => f.name)
    .join(" / ");
}

/** A place's name, for headings and breadcrumbs. */
export function placeLabel(place: LibraryPlace, entries: Entries): string {
  switch (place.at) {
    case "shelf":
      return CAMPAIGN_SHELVES.find((s) => s.key === place.shelf)!.label;
    case "folder":
      return entries[place.id]?.name ?? "Folder";
    case "tag":
      return `#${place.tag}`;
    case "pinned":
      return "Pinned";
    case "quests":
      return "Quests";
    case "board":
      return "Relationship board";
    case "asset":
      return ASSET_TYPES.find((t) => t.key === place.type)!.plural;
  }
}

const same = (a: LibraryPlace, b: LibraryPlace) => JSON.stringify(a) === JSON.stringify(b);

/** Who can read an entry, as a small badge. */
export function SharedBadge({ entry, names }: { entry: LibraryEntry; names?: Record<string, string> }) {
  if (entry.kind === "folder") return null;
  if (entry.kind === "encounter") return <span className="lib-badge me">GM only</span>;
  if (entry.visibility === "all") return <span className="lib-badge all">Everyone</span>;
  if (entry.visibility === "some" && entry.sharedWith?.length) return <span className="lib-badge some">{names ? sharingLabel(entry, names) : `${entry.sharedWith.length} players`}</span>;
  return <span className="lib-badge me">Only me</span>;
}

// ---- The rail ----

interface RailProps {
  entries: Entries;
  place: LibraryPlace;
  onPlace: (p: LibraryPlace) => void;
  pins: string[];
  onOpen: (id: string) => void;
  /** The GM's rail: folders, and the game's other assets. */
  gm?: boolean;
  questsOn?: boolean;
  /** Drag an entry onto a folder to file it (the GM only). */
  onMove?: (id: string, folderId: string) => void;
}

/** The left rail: Pinned, the library's shelves with counts, Quests, Game assets, Tags and Folders. */
export function LibraryRail({ entries, place, onPlace, pins, onOpen, gm, questsOn, onMove }: RailProps) {
  const counts = useMemo(() => {
    const out = {} as Record<CampaignShelf, number>;
    for (const s of CAMPAIGN_SHELVES) out[s.key] = Object.values(entries).filter((e) => s.kinds.includes(e.kind)).length;
    return out;
  }, [entries]);
  const tags = useMemo(() => allTags(entries), [entries]);
  const hasPeople = counts.people > 0;
  const pinned = pins.filter((id) => entries[id]);
  const item = (p: LibraryPlace, icon: ReactNode, label: string, count?: number) => (
    <button key={label} type="button" className={"lib-rail-item" + (same(place, p) ? " on" : "")} aria-current={same(place, p) ? "page" : undefined} onClick={() => onPlace(p)}>
      {icon}
      <span className="lib-rail-label">{label}</span>
      {count !== undefined && <span className="lib-count-n">{count}</span>}
    </button>
  );
  return (
    <nav className="lib-rail" aria-label="Library">
      {pinned.length > 0 && (
        <>
          <h3 className="lib-rail-head">
            <Pin aria-hidden="true" /> Pinned
          </h3>
          {pinned.slice(0, 6).map((id) => (
            <button key={id} type="button" className="lib-rail-item" onClick={() => onOpen(id)}>
              <KindIcon kind={entries[id].kind} />
              <span className="lib-rail-label">{entries[id].name}</span>
            </button>
          ))}
          {pinned.length > 6 && item({ at: "pinned" }, <Pin className="kind-icon" aria-hidden="true" />, "All pinned", pinned.length)}
        </>
      )}
      <h3 className="lib-rail-head">Campaign</h3>
      {CAMPAIGN_SHELVES.filter((s) => gm || s.key === "all" || counts[s.key] > 0).map((s) =>
        item({ at: "shelf", shelf: s.key }, <KindIcon kind={SHELF_ICON[s.key]} />, s.label, counts[s.key]),
      )}
      {(gm || questsOn) && item({ at: "quests" }, <ScrollText className="kind-icon kind-quest" aria-hidden="true" />, "Quests")}
      {hasPeople && item({ at: "board" }, <Network className="kind-icon kind-faction" aria-hidden="true" />, "Relationship board")}
      {gm && (
        <>
          <h3 className="lib-rail-head">Game assets</h3>
          {ASSET_TYPES.map((t) => item({ at: "asset", type: t.key }, <AssetIcon type={t.key} />, t.plural))}
        </>
      )}
      {tags.length > 0 && (
        <>
          <h3 className="lib-rail-head">
            <Tag aria-hidden="true" /> Tags
          </h3>
          <div className="lib-rail-tags">
            {tags.slice(0, 24).map((t) => (
              <button
                key={t.tag}
                type="button"
                className={"lib-tag" + (place.at === "tag" && place.tag.toLowerCase() === t.tag.toLowerCase() ? " on" : "")}
                onClick={() => onPlace({ at: "tag", tag: t.tag })}
              >
                #{t.tag} <span className="lib-count-n">{t.count}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {gm && <RailFolders entries={entries} place={place} onPlace={onPlace} onMove={onMove} />}
    </nav>
  );
}

const SHELF_ICON: Record<CampaignShelf, LibraryKind> = { all: "doc", docs: "doc", people: "person", tables: "table", media: "image" };

/** The folder tree in the rail: left-aligned, opening and closing, and a drop target for filing. */
function RailFolders({ entries, place, onPlace, onMove }: Pick<RailProps, "entries" | "place" | "onPlace" | "onMove">) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(place.at === "folder" ? folderPath(entries, place.id).map((f) => f.id) : []));
  const [dropOn, setDropOn] = useState<string | null>(null);
  // Opening a folder from elsewhere (a breadcrumb, Quick find) shows it in the tree.
  const placeId = place.at === "folder" ? place.id : "";
  useEffect(() => {
    if (!placeId) return;
    setOpen((o) => {
      const path = folderPath(entries, placeId).map((f) => f.id);
      return path.every((id) => o.has(id)) ? o : new Set([...o, ...path]);
    });
  }, [placeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const drop = (folderId: string) =>
    onMove && {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes("text/x-library-entry")) return;
        e.preventDefault();
        setDropOn(folderId);
      },
      onDragLeave: () => setDropOn((d) => (d === folderId ? null : d)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        setDropOn(null);
        const id = e.dataTransfer.getData("text/x-library-entry");
        if (id && id !== folderId) onMove(id, folderId);
      },
    };
  const folders = (parent: string) =>
    Object.entries(entries)
      .filter(([, e]) => e.kind === "folder" && parentOf(entries, e) === parent)
      .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const tree = (parent: string, depth: number): ReactNode =>
    folders(parent).map(([id, f]) => {
      const kids = folders(id).length > 0;
      const isOpen = open.has(id);
      const on = place.at === "folder" && place.id === id;
      return (
        <div key={id} role="none">
          <div
            className={"lib-rail-item lib-rail-folder" + (on ? " on" : "") + (dropOn === id ? " drop" : "")}
            style={{ paddingLeft: `${0.35 + depth * 0.95}rem` }}
            draggable={!!onMove}
            onDragStart={(ev) => {
              ev.dataTransfer.setData("text/x-library-entry", id);
              ev.dataTransfer.effectAllowed = "move";
            }}
            {...drop(id)}
          >
            {kids ? (
              <button
                type="button"
                className="lib-twisty"
                aria-label={isOpen ? `Close ${f.name}` : `Open ${f.name}`}
                aria-expanded={isOpen}
                onClick={() => setOpen((o) => (o.has(id) ? new Set([...o].filter((x) => x !== id)) : new Set([...o, id])))}
              >
                {isOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              </button>
            ) : (
              <span className="lib-twisty" aria-hidden />
            )}
            <button type="button" className="lib-rail-name" aria-current={on ? "page" : undefined} onClick={() => onPlace({ at: "folder", id })}>
              {on || isOpen ? <FolderOpen className="kind-icon kind-folder" aria-hidden="true" /> : <Folder className="kind-icon kind-folder" aria-hidden="true" />}
              <span className="lib-rail-label">{f.name}</span>
              <span className="lib-count-n">{folderCount(entries, id)}</span>
            </button>
          </div>
          {kids && isOpen && tree(id, depth + 1)}
        </div>
      );
    });
  const top = folders("");
  return (
    <>
      <h3 className={"lib-rail-head" + (dropOn === "" ? " drop" : "")} {...drop("")} title={onMove ? "Drop an entry here to take it out of its folder" : undefined}>
        <Folder aria-hidden="true" /> Folders
      </h3>
      {top.length ? tree("", 0) : <p className="muted small lib-rail-empty">No folders yet. New ▸ Folder makes one.</p>}
    </>
  );
}

// ---- Lists ----

/** The toolbar's view switch: rows or cards. */
export function ViewSwitch({ view, onView }: { view: "list" | "grid"; onView: (v: "list" | "grid") => void }) {
  return (
    <span className="lib-viewswitch" role="group" aria-label="Show as">
      <button type="button" aria-pressed={view === "list"} className={view === "list" ? "on" : ""} title="List" aria-label="List" onClick={() => onView("list")}>
        <List aria-hidden="true" />
      </button>
      <button type="button" aria-pressed={view === "grid"} className={view === "grid" ? "on" : ""} title="Cards" aria-label="Cards" onClick={() => onView("grid")}>
        <LayoutGrid aria-hidden="true" />
      </button>
    </span>
  );
}

interface ListProps {
  list: [string, LibraryEntry][];
  entries: Entries;
  selected?: string;
  onSelect: (id: string) => void;
  /** Player names by uid, for "who can read it". */
  names?: Record<string, string>;
  /** Links in, per entry (inboundCounts). */
  links?: Record<string, number>;
  /** Rows can be dragged onto a folder in the rail. */
  draggable?: boolean;
  /** Show each entry's folder (a shelf or tag lists entries from every folder). */
  showPath?: boolean;
  pins?: string[];
}

/** Entries as rows: name and tags, kind, who can read it, links in, and when it was edited. */
export function EntryRows({ list, entries, selected, onSelect, names, links, draggable, showPath, pins = [] }: ListProps) {
  return (
    <div className="lib-rows" role="table" aria-label="Entries">
      <div className="lib-rows-head" role="row">
        <span role="columnheader" aria-label="Icon" />
        <span role="columnheader">Name</span>
        <span role="columnheader" className="lib-col-kind">
          Kind
        </span>
        <span role="columnheader" className="lib-col-shared">
          Who can read
        </span>
        <span role="columnheader" className="lib-col-links">
          Links in
        </span>
        <span role="columnheader" className="lib-col-edited">
          Edited
        </span>
      </div>
      {list.map(([id, e]) => (
        <div
          key={id}
          role="row"
          className={"lib-rows-row" + (selected === id ? " on" : "")}
          draggable={draggable}
          onDragStart={(ev) => {
            ev.dataTransfer.setData("text/x-library-entry", id);
            ev.dataTransfer.effectAllowed = "move";
          }}
        >
          <span role="cell" aria-hidden="true">
            <KindIcon kind={e.kind} />
          </span>
          <span role="cell" className="lib-rows-name">
            <button type="button" className="lib-rows-open" aria-current={selected === id ? "true" : undefined} onClick={() => onSelect(id)}>
              {e.name}
            </button>
            {pins.includes(id) && <Pin className="lib-pin-mark" aria-label="Pinned" />}
            {showPath && pathLabel(entries, e) && <span className="muted small lib-rows-path">{pathLabel(entries, e)}</span>}
            {(e.tags ?? []).slice(0, 3).map((t) => (
              <span key={t} className="lib-tag small">
                #{t}
              </span>
            ))}
          </span>
          <span role="cell" className="muted small lib-col-kind">
            {e.kind === "folder" ? `Folder · ${folderCount(entries, id)}` : kindLabel(e.kind)}
          </span>
          <span role="cell" className="lib-col-shared">
            <SharedBadge entry={e} names={names} />
          </span>
          <span role="cell" className="muted small lib-col-links">
            {links?.[id] ? `${links[id]} in` : ""}
          </span>
          <span role="cell" className="muted small lib-col-edited">
            {ageLabel(e.updatedAt)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** An entry as a card: a picture, a few words of its text, or its icon; then its name and details. */
export function EntryCard({ id, entry, entries, on, onSelect, names, pinned, compact }: { id: string; entry: LibraryEntry; entries: Entries; on?: boolean; onSelect: (id: string) => void; names?: Record<string, string>; pinned?: boolean; compact?: boolean }) {
  const words = entry.kind === "doc" || entry.kind === "person" || entry.kind === "faction" ? snippet(entry.body, compact ? 70 : 150) : "";
  const rows = entry.kind === "table" ? entry.rolls?.rows.slice(0, 4).map((r) => r.text).filter(Boolean) : undefined;
  return (
    <button type="button" className={"lib-card" + (on ? " on" : "") + ` kind-${entry.kind}`} aria-current={on ? "true" : undefined} onClick={() => onSelect(id)} title={entry.name}>
      <span className={"lib-card-thumb" + (compact ? " compact" : "")} aria-hidden="true">
        {entry.kind === "image" && entry.url ? (
          <img src={entry.url} alt="" loading="lazy" />
        ) : words ? (
          <span className="lib-card-text">
            {words}
          </span>
        ) : rows?.length ? (
          <span className="lib-card-text">
            {rows.map((r, i) => (
              <span key={i} className="lib-card-line">
                {i + 1}. {r}
              </span>
            ))}
          </span>
        ) : entry.kind === "folder" ? (
          <span className="lib-card-icon">
            <Folder className="kind-icon kind-folder" />
          </span>
        ) : (
          <span className="lib-card-icon">
            <KindIcon kind={entry.kind} />
          </span>
        )}
      </span>
      <span className="lib-card-name">
        <KindIcon kind={entry.kind} />
        <span>{entry.name}</span>
        {pinned && <Pin className="lib-pin-mark" aria-label="Pinned" />}
      </span>
      <span className="lib-card-meta muted small">
        {entry.kind === "folder" ? `${folderCount(entries, id)} inside` : <SharedBadge entry={entry} names={names} />}
        <span>{entry.kind === "folder" ? "" : pathLabel(entries, entry) || kindLabel(entry.kind)}</span>
      </span>
    </button>
  );
}

export function EntryGrid({ list, entries, selected, onSelect, names, pins = [] }: ListProps) {
  return (
    <div className="lib-grid">
      {list.map(([id, e]) => (
        <EntryCard key={id} id={id} entry={e} entries={entries} on={selected === id} onSelect={onSelect} names={names} pinned={pins.includes(id)} />
      ))}
    </div>
  );
}

/** A game asset as a row or card. */
export function AssetRows({ rows, selected, onSelect, view }: { rows: AssetRow[]; selected?: string; onSelect: (id: string) => void; view: "list" | "grid" }) {
  if (view === "grid")
    return (
      <div className="lib-grid">
        {rows.map((r) => (
          <button key={r.id} type="button" className={"lib-card" + (selected === r.id ? " on" : "")} aria-current={selected === r.id ? "true" : undefined} onClick={() => onSelect(r.id)}>
            <span className="lib-card-thumb" aria-hidden="true">
              {r.image ? (
                <img src={r.image} alt="" loading="lazy" />
              ) : r.text ? (
                <span className="lib-card-text">
                  {snippet(r.text, 140)}
                </span>
              ) : (
                <span className="lib-card-icon">
                  <AssetIcon type={r.type} />
                </span>
              )}
            </span>
            <span className="lib-card-name">
              <AssetIcon type={r.type} />
              <span>{r.name}</span>
            </span>
            <span className="lib-card-meta muted small">{[r.group, r.detail].filter(Boolean).join(" · ")}</span>
          </button>
        ))}
      </div>
    );
  return (
    <div className="lib-rows lib-rows-assets" role="table" aria-label="Assets">
      <div className="lib-rows-head" role="row">
        <span role="columnheader" aria-label="Icon" />
        <span role="columnheader">Name</span>
        <span role="columnheader" className="lib-col-kind">
          Folder
        </span>
        <span role="columnheader" className="lib-col-shared">
          Details
        </span>
      </div>
      {rows.map((r) => (
        <div key={r.id} role="row" className={"lib-rows-row" + (selected === r.id ? " on" : "")}>
          <span role="cell" aria-hidden="true">
            <AssetIcon type={r.type} />
          </span>
          <span role="cell" className="lib-rows-name">
            <button type="button" className="lib-rows-open" aria-current={selected === r.id ? "true" : undefined} onClick={() => onSelect(r.id)}>
              {r.name}
            </button>
          </span>
          <span role="cell" className="muted small lib-col-kind">
            {r.group}
          </span>
          <span role="cell" className="muted small lib-col-shared">
            {r.detail}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---- The drawer ----

interface DrawerProps {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  /** The GM: every detail, and Edit on everything. */
  gm?: boolean;
  /** A player who may edit this entry (shared party notes): their uid. */
  editor?: string;
  players: PlayerName[];
  nameOf: Record<string, string>;
  editing: boolean;
  setEditing: (on: boolean) => void;
  onOpen: (id: string) => void;
  onPlace: (p: LibraryPlace) => void;
  onClose: () => void;
  onDeleted: () => void;
  pinned: boolean;
  onPin: () => void;
  showRep?: boolean;
  extraActions?: ReactNode;
}

/**
 * The entry that's open: read first, with Edit to change it. Editing uses the same editor as before
 * the redesign (EntryEditor), with Done to go back to reading.
 */
export function EntryDrawer(p: DrawerProps) {
  const { gameId, id, entry, entries, gm, editor, editing, setEditing } = p;
  const canEdit = gm || !!editor;
  const path = folderPath(entries, parentOf(entries, entry));
  const links = useMemo(() => (entry.kind !== "folder" ? backlinks(entries, id) : []), [entries, id, entry.kind]);
  const [allLinks, setAllLinks] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  // Opening another entry moves the reader's focus to it, for keyboards and screen readers.
  useEffect(() => {
    if (!editing) head.current?.focus({ preventScroll: true });
  }, [id, editing]);
  return (
    <article className={"lib-drawer-body" + (editing ? " editing" : "")} aria-label={entry.name}>
      <div className="lib-drawer-top">
        <KindIcon kind={entry.kind} />
        <span className="muted small lib-drawer-where">
          {kindLabel(entry.kind)}
          {path.length > 0 && " · "}
          {path.map((f, i) => (
            <span key={f.id}>
              {i > 0 && " / "}
              <button type="button" className="link" onClick={() => p.onPlace({ at: "folder", id: f.id })}>
                {f.name}
              </button>
            </span>
          ))}
        </span>
        <span className="grow" />
        <button type="button" className="lib-icon-btn" aria-pressed={p.pinned} title={p.pinned ? "Unpin (this device)" : "Pin to the top (this device)"} aria-label={p.pinned ? "Unpin" : "Pin"} onClick={p.onPin}>
          {p.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        </button>
        <button type="button" className="lib-icon-btn" title="Close" aria-label="Close" onClick={p.onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      {editing ? (
        <>
          <div className="row lib-drawer-actions">
            <button type="button" className="small" onClick={() => setEditing(false)}>
              <Check aria-hidden="true" /> Done
            </button>
          </div>
          <EntryEditor
            key={id}
            gameId={gameId}
            id={id}
            entry={entry}
            entries={entries}
            players={p.players}
            nameOf={p.nameOf}
            player={gm ? undefined : editor}
            onOpen={p.onOpen}
            onDeleted={p.onDeleted}
            extraActions={p.extraActions}
          />
        </>
      ) : (
        <>
          <h2 ref={head} tabIndex={-1} className="lib-drawer-title">
            {entry.name}
          </h2>
          <div className="row wrap lib-drawer-actions">
            {canEdit && entry.kind !== "folder" && (
              <button type="button" className="primary small" onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" /> Edit
              </button>
            )}
            {gm && entry.kind === "folder" && (
              <button type="button" className="small" onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" /> Rename or move
              </button>
            )}
            {gm && <SharedBadge entry={entry} names={p.nameOf} />}
            {!editing && p.extraActions}
          </div>
          {(entry.tags ?? []).length > 0 && (
            <div className="row wrap lib-drawer-tags">
              {(entry.tags ?? []).map((t) => (
                <button key={t} type="button" className="lib-tag" onClick={() => p.onPlace({ at: "tag", tag: t })}>
                  #{t}
                </button>
              ))}
            </div>
          )}
          {entry.kind === "folder" ? (
            <p className="muted">
              {folderCount(entries, id)} {folderCount(entries, id) === 1 ? "entry" : "entries"} inside.{" "}
              <button type="button" className="link" onClick={() => p.onPlace({ at: "folder", id })}>
                Open the folder
              </button>
            </p>
          ) : (
            <div className="lib-drawer-read">
              <EntryView entry={entry} entries={entries} onOpen={p.onOpen} gm={gm} gameId={gameId} id={id} showRep={p.showRep} />
              {!entry.body && (entry.kind === "doc" || entry.kind === "person" || entry.kind === "faction") && <p className="muted small">Nothing written yet.{canEdit ? " Edit to write it." : ""}</p>}
            </div>
          )}
          {links.length > 0 && (
            <section className="lib-drawer-links">
              <h3 className="lib-rail-head">
                Linked from {links.length}
              </h3>
              {(allLinks ? links : links.slice(0, 5)).map(([lid, l]) => (
                <button key={lid} type="button" className="lib-rail-item" onClick={() => p.onOpen(lid)}>
                  <KindIcon kind={l.kind} />
                  <span className="lib-rail-label">{l.name}</span>
                  <span className="muted small">{pathLabel(entries, l)}</span>
                </button>
              ))}
              {links.length > 5 && !allLinks && (
                <button type="button" className="link small" onClick={() => setAllLinks(true)}>
                  + {links.length - 5} more
                </button>
              )}
            </section>
          )}
        </>
      )}
    </article>
  );
}

// ---- New ----

export type NewKind = "doc" | "person" | "faction" | "quest" | "table" | "encounter" | "folder" | "audio";
const NEW_GROUPS: { label: string; items: [NewKind, string][] }[] = [
  {
    label: "Write",
    items: [
      ["doc", "Document"],
      ["person", "Person"],
      ["faction", "Faction"],
      ["quest", "Quest"],
    ],
  },
  {
    label: "Prepare",
    items: [
      ["table", "Random table"],
      ["encounter", "Encounter"],
    ],
  },
  {
    label: "Organise",
    items: [
      ["folder", "Folder"],
      ["audio", "Audio link"],
    ],
  },
];
const NEW_ICON: Record<NewKind, ReactNode> = {
  doc: <KindIcon kind="doc" />,
  person: <KindIcon kind="person" />,
  faction: <KindIcon kind="faction" />,
  quest: <ScrollText className="kind-icon kind-quest" aria-hidden="true" />,
  table: <KindIcon kind="table" />,
  encounter: <KindIcon kind="encounter" />,
  folder: <KindIcon kind="folder" />,
  audio: <KindIcon kind="audio" />,
};

/**
 * One New menu in place of a row of buttons. `kinds` limits it (a player's party notes); `where`
 * says which folder new things go in.
 */
export function NewMenu({ onPick, disabled, kinds, where, fab }: { onPick: (k: NewKind) => void; disabled?: boolean; kinds?: NewKind[]; where?: string; fab?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const groups = NEW_GROUPS.map((g) => ({ ...g, items: g.items.filter(([k]) => !kinds || kinds.includes(k)) })).filter((g) => g.items.length);
  return (
    <div className={"lib-new" + (fab ? " fab" : "")} ref={box}>
      <button type="button" className={fab ? "lib-fab" : "primary"} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)} aria-label={fab ? "New" : undefined}>
        <Plus aria-hidden="true" />
        {!fab && (
          <>
            New <ChevronDown aria-hidden="true" />
          </>
        )}
      </button>
      {open && (
        <div className="lib-new-menu panel" role="menu">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <h4 className="lib-rail-head">{g.label}</h4>
              {g.items.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="menuitem"
                  className="lib-rail-item"
                  onClick={() => {
                    setOpen(false);
                    onPick(k);
                  }}
                >
                  {NEW_ICON[k]}
                  <span className="lib-rail-label">{kinds?.length === 3 && k === "doc" ? "Note" : label}</span>
                  {where && k !== "quest" && k !== "audio" && <span className="muted small">in {where}</span>}
                  {k === "audio" && <span className="muted small">free to play</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
