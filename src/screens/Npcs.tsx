import { ChevronDown, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { collection, deleteDoc, deleteField, doc, getDocs, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import type { Character, ItemTemplate, NpcTemplate } from "../../shared/character.ts";
import { blankNpc, normalizeNpc, NPC_SIDES, npcStats, RANKS } from "../../shared/ruleset.ts";
import { ARCHETYPES, type Archetype, enemyFromTemplate } from "../../shared/enemyTemplates.ts";
import { addNpcFolder, cleanNpcFolders, editNpcFolder, groupNpcs, inFolder, MAX_NPC_FOLDERS, type NpcFolders, removeNpcFolder } from "../../shared/npcFolders.ts";
import { newId } from "../../shared/id.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { FolderName } from "../components/maps/MapsList.tsx";
import type { GameDoc } from "../../shared/types.ts";
import { gameStatFormulas, type StatFormulas } from "../../shared/formulas.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { gearLibrary } from "../components/npc/GearLibrary.tsx";
import { NpcEditor } from "../components/npc/NpcEditor.tsx";
import { EffectLibraryContext, useLibraryValue } from "../components/effects/library.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { db, friendlyError } from "../firebase.ts";
import { PageLoader, InlineLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { useLibraryCollection } from "../hiddenLibrary.ts";

const EXPORT_FORMAT = "solp-characters";

const fileName = (s: string) => s.replace(/[^\w-]+/g, "_") || "characters";

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${fileName(name)}.json` });
  a.click();
  URL.revokeObjectURL(url);
}

/** Characters in an export file: one character, a list, or a full export. */
function charactersIn(data: unknown): NpcTemplate[] {
  const d = data as { characters?: unknown; format?: unknown } | unknown[] | null;
  const raw: unknown[] = Array.isArray(d) ? d : d && Array.isArray((d as { characters?: unknown }).characters) ? ((d as { characters: unknown[] }).characters) : d && typeof d === "object" && "name" in d ? [d] : [];
  return raw.filter((r) => r && typeof r === "object").map(fromElsewhere);
}

/** A character brought in from a file or another game: its folder belongs to that game, so it lands at the top level. */
function fromElsewhere(raw: unknown): NpcTemplate {
  const { folder: _folder, ...t } = normalizeNpc(raw);
  return { ...t, updatedAt: Date.now() };
}

const NPC_DRAG_TYPE = "application/x-solp-npc";

async function addAll(gameId: string, list: NpcTemplate[]) {
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    for (const t of list.slice(i, i + 400)) batch.set(doc(collection(db, "games", gameId, "enemies")), t);
    await batch.commit();
  }
}

/**
 * A character in the list on the left: portrait, name, Rank and Health. Characters made before the
 * GM stopped picking sides keep a badge when they're an ally or neutral, since that still counts in combat.
 */
function NpcPreview({ t, formulas, active, onClick, draggable }: { t: NpcTemplate; formulas: StatFormulas; active: boolean; onClick: () => void; draggable?: (e: React.DragEvent) => void }) {
  const side = t.side !== "enemy" ? NPC_SIDES.find((s) => s.value === t.side) : undefined;
  return (
    <button
      type="button"
      className={"npc-preview" + (active ? " active" : "")}
      onClick={onClick}
      style={{ "--npc-color": t.color } as React.CSSProperties}
      draggable={!!draggable}
      onDragStart={draggable}
      title={draggable ? "Click to edit, or drag into a folder" : undefined}
    >
      <span className="npc-portrait">{t.portrait ? <img src={t.portrait} alt="" /> : <span>{(t.name.trim() || "?")[0].toUpperCase()}</span>}</span>
      <span className="npc-preview-text">
        <strong>{t.name || "Unnamed"}</strong>
        <span className="muted small">
          {side && <span className={`side-badge ${t.side}`}>{side.label}</span>} Rank {t.rank} · {npcStats(t, formulas).maxHp} HP
        </span>
      </span>
    </button>
  );
}

/**
 * The list of characters, sorted into the GM's color-coded folders. New folders, renaming,
 * recoloring and deleting happen here; drag a character onto a folder to file it, or onto the
 * list's top level to take it out (the Folder menu on its Profile does the same).
 */
function NpcFolderList({
  list,
  folders,
  formulas,
  current,
  searching,
  onPick,
  onFolders,
  onMove,
  onDeleteFolder,
}: {
  list: [string, NpcTemplate][];
  folders: NpcFolders;
  formulas: StatFormulas;
  current: string | null;
  searching: boolean;
  onPick: (id: string) => void;
  onFolders: (next: NpcFolders) => void;
  onMove: (id: string, folderId: string | null) => void;
  onDeleteFolder: (folderId: string) => void;
}) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  // Where a dragged character would land: a folder's id, or "" for the top level.
  const [over, setOver] = useState<string | null>(null);
  const grouped = groupNpcs(list, folders, ([, t]) => inFolder(t, folders));
  const toggle = (fid: string) => setClosed((c) => (c.has(fid) ? new Set([...c].filter((x) => x !== fid)) : new Set([...c, fid])));

  const dropZone = (folderId: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(NPC_DRAG_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      setOver(folderId);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === folderId ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(NPC_DRAG_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      onMove(e.dataTransfer.getData(NPC_DRAG_TYPE), folderId || null);
      if (folderId && closed.has(folderId)) toggle(folderId);
    },
  });

  const preview = ([tid, t]: [string, NpcTemplate]) => (
    <NpcPreview
      key={tid}
      t={t}
      formulas={formulas}
      active={tid === current}
      onClick={() => onPick(tid)}
      draggable={(e) => {
        e.dataTransfer.setData(NPC_DRAG_TYPE, tid);
        e.dataTransfer.effectAllowed = "move";
      }}
    />
  );

  const count = Object.keys(folders).length;
  return (
    <div className={"npc-folder-list" + (over === "" ? " drop-here" : "")} {...dropZone("")} onDragEnd={() => setOver(null)}>
      <button
        type="button"
        className="map-folder-new"
        disabled={count >= MAX_NPC_FOLDERS}
        onClick={() => {
          const fid = newId();
          onFolders(addNpcFolder(folders, fid));
          setRenaming(fid);
        }}
      >
        + New folder
      </button>
      {grouped.folders
        .filter((g) => !searching || g.items.length > 0)
        .map(({ id: fid, folder, items }) => {
          const open = searching || !closed.has(fid);
          return (
            <section
              key={fid}
              className={"npc-folder" + (over === fid ? " drop-here" : "")}
              style={{ "--folder-color": folder.color } as React.CSSProperties}
              aria-label={`Folder ${folder.name}`}
              {...dropZone(fid)}
            >
              <div className="npc-folder-head">
                <label className="npc-folder-color" title="Folder color">
                  <input type="color" aria-label={`Color of ${folder.name}`} value={folder.color} onChange={(e) => onFolders(editNpcFolder(folders, fid, { color: e.target.value }))} />
                </label>
                {renaming === fid ? (
                  <FolderName
                    name={folder.name}
                    onDone={(name) => {
                      if (name !== folder.name) onFolders(editNpcFolder(folders, fid, { name }));
                      setRenaming(null);
                    }}
                  />
                ) : (
                  <button type="button" className="map-folder-toggle" aria-expanded={open} onClick={() => toggle(fid)}>
                    {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />} <span className="map-folder-name">{folder.name}</span> <span className="muted small">{items.length}</span>
                  </button>
                )}
                {renaming !== fid && (
                  <>
                    <button type="button" className="icon" aria-label={`Rename ${folder.name}`} title="Rename" onClick={() => setRenaming(fid)}>
                      <Pencil aria-hidden="true" />
                    </button>
                    <ConfirmButton
                      className="icon danger"
                      aria-label={`Delete ${folder.name}`}
                      title="Delete the folder (its characters stay)"
                      confirmLabel={<Trash2 aria-hidden="true" />}
                      confirmHint="Tap again to delete the folder. Its characters stay."
                      ms={3000}
                      onConfirm={() => onDeleteFolder(fid)}
                    >
                      <Trash2 aria-hidden="true" />
                    </ConfirmButton>
                  </>
                )}
              </div>
              {open && (items.length ? <div className="npc-folder-items">{items.map(preview)}</div> : <p className="muted small map-folder-empty">Empty. Drag characters here.</p>)}
            </section>
          );
        })}
      {grouped.loose.map(preview)}
      {count > 0 && <p className="muted small">Drag a character onto a folder to file it, or here to take it out.</p>}
    </div>
  );
}

/**
 * The GM's characters: enemies, allies and anyone else. Build one like a player's character (Rank,
 * Stats, Augment, Weapons, Armor, deck, inventory), reusing gear already made in the game, then
 * place copies from the GM screen. Characters can be exported, imported, and copied between games.
 */
export function Npcs() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const effects = useLibraryValue(isGm ? id : "", user?.id, isGm);
  const raw = useCollection<NpcTemplate>(isGm ? `games/${id}/enemies` : null);
  const players = useCollection<Character>(isGm ? `games/${id}/characters` : null);
  const items = useLibraryCollection<ItemTemplate>(isGm ? id : null, "items", true);
  const folderDoc = useDoc<{ folders?: unknown }>(isGm ? `games/${id}/gm/npcFolders` : null);
  const folders = useMemo(() => cleanNpcFolders(folderDoc.data), [folderDoc.data]);
  // ?open=<id> (from the Campaign library) opens that one straight away.
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("open"));
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [otherGames, setOtherGames] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (!user) return;
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", user.id)))
      .then((snap) => setOtherGames(snap.docs.filter((d) => d.id !== id && isGameGm(d.data() as GameDoc, user.id)).map((d) => ({ id: d.id, name: (d.data() as GameDoc).name }))))
      .catch(() => setOtherGames([]));
  }, [user, id]);

  const npcs = useMemo(() => Object.fromEntries(Object.entries(raw ?? {}).map(([k, v]) => [k, normalizeNpc(v)])), [raw]);
  const list = Object.entries(npcs)
    .filter(([, t]) => t.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const current = selected && npcs[selected] ? selected : null;
  // Gear from every other character in the game, to reuse.
  const gear = useMemo(
    () =>
      gearLibrary([
        ...Object.entries(npcs)
          .filter(([k]) => k !== current)
          .map(([, c]) => ({ from: c.name || "Unnamed", c })),
        ...Object.values(players ?? {}).map((c) => ({ from: c.name || "a player", c })),
      ]),
    [npcs, players, current],
  );

  if (game.loading) return <PageLoader />;
  if (!isGm) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only the GM can see these characters.</p>
          <Link to={`/games/${id}`}>Back to the game</Link>
        </main>
      </>
    );
  }

  const create = async (t: NpcTemplate) => {
    try {
      const ref = doc(collection(db, "games", id, "enemies"));
      await setDoc(ref, { ...t, updatedAt: Date.now() });
      setSelected(ref.id);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };
  const importFile = async (file: File) => {
    try {
      const found = charactersIn(JSON.parse(await file.text()));
      if (!found.length) return setMessage("No characters found in that file.");
      await addAll(id, found);
      setMessage(`Imported ${found.length} character${found.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setMessage(err instanceof SyntaxError ? "That file isn't a character export." : friendlyError(err));
    }
  };
  const copyFrom = async (gameId: string) => {
    if (!gameId) return;
    try {
      const snap = await getDocs(collection(db, "games", gameId, "enemies"));
      const found = snap.docs.map((d) => fromElsewhere(d.data()));
      if (!found.length) return setMessage("That game has no characters.");
      await addAll(id, found);
      setMessage(`Copied ${found.length} character${found.length === 1 ? "" : "s"} from ${otherGames.find((g) => g.id === gameId)?.name ?? "the other game"}.`);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };
  const saveFolders = (next: NpcFolders) => setDoc(doc(db, "games", id, "gm", "npcFolders"), { folders: next }).catch((err) => setMessage(friendlyError(err)));
  const moveTo = (tid: string, folderId: string | null) => {
    const t = npcs[tid];
    if (!t || (t.folder ?? null) === folderId) return;
    updateDoc(doc(db, "games", id, "enemies", tid), { folder: folderId ?? deleteField() }).catch((err) => setMessage(friendlyError(err)));
  };
  const deleteFolder = async (folderId: string) => {
    try {
      await saveFolders(removeNpcFolder(folders, folderId));
      // Its characters go back to the top level.
      const inIt = Object.entries(npcs).filter(([, t]) => t.folder === folderId);
      for (let i = 0; i < inIt.length; i += 400) {
        const batch = writeBatch(db);
        for (const [tid] of inIt.slice(i, i + 400)) batch.update(doc(db, "games", id, "enemies", tid), { folder: deleteField() });
        await batch.commit();
      }
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };
  const exportOne = (t: NpcTemplate) => download(t.name || "character", { format: EXPORT_FORMAT, version: 1, characters: [t] });
  const exportAll = () => download(`${game.data!.name}-characters`, { format: EXPORT_FORMAT, version: 1, game: game.data!.name, characters: Object.values(npcs) });

  return (
    <EffectLibraryContext.Provider value={effects}>
      <TopBar />
      <main className="npcs">
        <header className="sheet-header">
          <Link to={`/games/${id}`} className="muted">
            ← {game.data!.name}
          </Link>
          <h1>Characters</h1>
          <p className="muted">Enemies, allies and everyone else in your story. Build one once, then place as many copies as you need from the GM screen; each copy has its own Health, Light and deck.</p>
          <div className="row wrap items-actions">
            <button type="button" onClick={exportAll} disabled={list.length === 0}>
              Export all
            </button>
            <label className="button-like">
              Import
              <input type="file" accept="application/json,.json" hidden aria-label="Import characters file" onChange={(e) => (e.target.files?.[0] && importFile(e.target.files[0]), (e.target.value = ""))} />
            </label>
            {otherGames.length > 0 && (
              <select aria-label="Copy characters from another game" value="" onChange={(e) => copyFrom(e.target.value)}>
                <option value="">Copy characters from another game…</option>
                {otherGames.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
            {message && (
              <span className="muted" role="status">
                {message}
              </span>
            )}
          </div>
        </header>

        <aside className="npc-list" aria-label="Your characters">
          <button type="button" className="big-button" onClick={() => create({ ...blankNpc(), name: "New character" })}>
            + New character
          </button>
          <EnemyTemplatePicker onCreate={(t) => create(t)} />
          <input aria-label="Search characters" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
          {raw === undefined && <InlineLoader />}
          {raw && Object.keys(raw).length === 0 && <p className="muted small">No characters yet. Make one, or import some.</p>}
          {raw && (
            <NpcFolderList
              list={list}
              folders={folders}
              formulas={gameStatFormulas(game.data)}
              current={current}
              searching={!!search.trim()}
              onPick={setSelected}
              onFolders={saveFolders}
              onMove={moveTo}
              onDeleteFolder={deleteFolder}
            />
          )}
        </aside>

        <section className="npc-main">
          {current ? (
            <NpcEditor
              key={current}
              gameId={id}
              id={current}
              template={npcs[current]}
              folders={folders}
              gear={gear}
              items={items}
              onExport={exportOne}
              onDuplicate={(t) => create({ ...structuredClone(t), name: `${t.name || "Unnamed"} (copy)` })}
              onDelete={async () => {
                // Close the editor first, so its last save lands before the delete.
                setSelected(null);
                await new Promise((r) => setTimeout(r));
                await deleteDoc(doc(db, "games", id, "enemies", current)).catch((err) => setMessage(friendlyError(err)));
              }}
            />
          ) : (
            <p className="muted npc-empty">Pick a character on the left to edit it, or make a new one.</p>
          )}
        </section>
      </main>
    </EffectLibraryContext.Provider>
  );
}

/** "From a template": a Rank and an archetype make a ready-to-adjust character (shared/enemyTemplates.ts). */
function EnemyTemplatePicker({ onCreate }: { onCreate: (t: NpcTemplate) => void }) {
  const [rank, setRank] = useState(9);
  const [archetype, setArchetype] = useState<Archetype>("brute");
  const info = ARCHETYPES.find((a) => a.key === archetype)!;
  return (
    <details className="npc-template">
      <summary>From a template…</summary>
      <div className="npc-template-body">
        <div className="row wrap">
          <select aria-label="Template Rank" value={rank} onChange={(e) => setRank(Number(e.target.value))}>
            {RANKS.map((r) => (
              <option key={r} value={r}>
                Rank {r}
              </option>
            ))}
          </select>
          <select aria-label="Archetype" value={archetype} onChange={(e) => setArchetype(e.target.value as Archetype)}>
            {ARCHETYPES.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <p className="muted small">{info.blurb} Stats and Armor follow the ruleset's tables for its Rank; Page dice are house-rule starting numbers.</p>
        <button type="button" onClick={() => onCreate(enemyFromTemplate(rank, archetype))}>
          Make a Rank {rank} {info.label}
        </button>
      </div>
    </details>
  );
}
