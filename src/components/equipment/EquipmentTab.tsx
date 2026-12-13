import { createPortal } from "react-dom";
import { Download, Shield, Sword, Upload } from "lucide-react";
import { NewButton } from "../shell/NewButton.tsx";
import type { MoreItem } from "../shell/MoreMenu.tsx";
// The Equipment library's Weapons and Armor tab (shared/equipmentLibrary.ts): every Weapon and Armor
// in the game, the library's own and those on characters, each edited in place; plus import and export.
import { useEffect, useMemo, useRef, useState } from "react";
import { deleteDoc, doc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";
import type { Armor, Character, NpcTemplate, Weapon } from "../../../shared/character.ts";
import {
  type EquipmentEntry,
  type EquipmentFilter,
  type EquipmentWhere,
  type FoundEquipment,
  cleanLibraryEquipment,
  equipmentExport,
  equipmentFromLibrary,
  equipmentInPackage,
  equipmentSummary,
  equipmentToLibrary,
  filterEquipment,
  gameEquipment,
  isEquipmentFile,
  isWeapon,
  type LibraryEquipment,
  prepareImport,
  readEquipmentFile,
  replaceOnCharacter,
} from "../../../shared/equipmentLibrary.ts";
import { newId } from "../../../shared/id.ts";
import { FILE_REF, importPath, swapStrings } from "../../../shared/packages.ts";
import { type PackedFile, unpackZip } from "../../../shared/packageZip.ts";
import { blankArmor, blankWeapon } from "../../../shared/ruleset.ts";
import { armorByRankOn, type GameDoc, weaponPropertiesOn } from "../../../shared/types.ts";
import { useCollection } from "../../api.ts";
import { db, friendlyError, storage } from "../../firebase.ts";
import { uploadFile } from "../../verify.ts";
import { EquipmentStudio } from "../EquipmentEditor.tsx";
import { useLibrary } from "../effects/library.tsx";
import { IMAGE_CACHE_CONTROL } from "../ImageUpload.tsx";

const SAVE_DELAY_MS = 500;

/** Where an entry lives, for its card and the editor's header. */
const whereLabel = (e: EquipmentEntry) => (e.owner.kind === "library" ? "Library" : `${e.owner.kind === "player" ? "Player" : "GM"} · ${e.owner.name}`);

/** One Weapon or Armor, edited in place: saves shortly after each change, to the library or its character. */
function EntryEditor({
  entry,
  save,
  remove,
  game,
  gameId,
  where,
  headActions,
  menu,
}: {
  gameId: string;
  /** The nameplate's eyebrow, its actions beside ⋯, and its ⋯ items (design/item-editors). */
  where: string;
  headActions?: React.ReactNode;
  menu: MoreItem[];
  entry: EquipmentEntry;
  save: (item: Weapon | Armor) => Promise<void>;
  remove: () => Promise<void>;
  game: GameDoc;
}) {
  const [item, setItem] = useState(entry.item);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  // Follow changes from elsewhere (the character's sheet, another tab) unless there are unsaved edits.
  useEffect(() => {
    if (!dirty.current) setItem(entry.item);
  }, [entry.item]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = (next: Weapon | Armor) => {
    setItem(next);
    dirty.current = true;
    setStatus("Saving…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await save(next);
        dirty.current = false;
        setStatus("Saved");
      } catch (err) {
        setStatus(friendlyError(err));
      }
    }, SAVE_DELAY_MS);
  };
  const removeNow = async () => {
    clearTimeout(timer.current);
    try {
      await remove();
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  const weapon = isWeapon(item);
  return (
    <div className="equipment-entry-editor">
      <EquipmentStudio
        where={where}
        status={status}
        headActions={headActions}
        menu={menu}
        weapons={weapon ? [item] : []}
        armor={weapon ? null : item}
        characterRank={entry.owner.kind === "library" ? (item.rank ?? 9) : entry.owner.rank}
        artFolder={`games/${gameId}/assets/pages`}
        canAddWeapon={false}
        hideAdd
        weaponProperties={weaponPropertiesOn(game)}
        armorByRank={armorByRankOn(game)}
        onWeapons={(ws) => (ws[0] ? change(ws[0]) : void removeNow())}
        onArmor={(a) => (a ? change(a) : void removeNow())}
      />
    </div>
  );
}

/** One entry in the list. */
function EntryCard({ entry, selected, onPick }: { entry: EquipmentEntry; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`gear-card ${entry.kind} equipment-card${selected ? " selected" : ""}`} aria-pressed={selected} onClick={onPick}>
      <span className="gear-card-head">
        <span className="gear-kind">{entry.kind === "weapon" ? "Weapon" : "Armor"}</span>
        <span className="muted small equipment-where">{whereLabel(entry)}</span>
      </span>
      <strong className="gear-name">{entry.item.name || (entry.kind === "weapon" ? "Unnamed weapon" : "Unnamed armor")}</strong>
      <span className="muted small">{equipmentSummary(entry.item)}</span>
      {entry.kind === "weapon" && entry.item.pages.some((p) => p.name.trim()) && (
        <span className="small equipment-pages">
          {entry.item.pages
            .map((p) => p.name.trim())
            .filter(Boolean)
            .join(", ")}
        </span>
      )}
    </button>
  );
}

/** What a picked file holds, with ticks for what to add. */
interface Opened {
  fileName: string;
  found: FoundEquipment[];
  files: Record<string, PackedFile>;
  picked: Set<number>;
}

export function EquipmentTab({ gameId, game, actionsSlot }: { gameId: string; game: GameDoc; /** The page header's actions, where New, Import and Export go (design/cohesion-audit). */ actionsSlot?: HTMLElement | null }) {
  const lib = useLibrary();
  const library = useCollection<LibraryEquipment>(`games/${gameId}/equipment`);
  const npcs = useCollection<NpcTemplate>(`games/${gameId}/enemies`);
  const players = useCollection<Character>(`games/${gameId}/characters`);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<EquipmentFilter>("all");
  const [where, setWhere] = useState<EquipmentWhere>("all");
  // ?open=lib:<id> (from the Campaign library) opens that one straight away.
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("open"));
  const [message, setMessage] = useState("");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [busy, setBusy] = useState("");
  const [giveTo, setGiveTo] = useState("");

  const all = useMemo(() => gameEquipment(library, npcs, players), [library, npcs, players]);
  const list = useMemo(() => filterEquipment(all, search, kind, where), [all, search, kind, where]);
  const current = all.find((e) => e.key === selected);
  const loading = !library || !npcs || !players;

  const create = async (k: "weapon" | "armor") => {
    const base = k === "weapon" ? blankWeapon() : blankArmor();
    const le = cleanLibraryEquipment({ ...base, name: k === "weapon" ? "New weapon" : "New armor" });
    try {
      await setDoc(doc(db, "games", gameId, "equipment", le.id), le);
      setSelected(`lib:${le.id}`);
      setWhere((w) => (w === "characters" ? "all" : w));
      setMessage("");
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  /** Writes an edit where the entry lives: its library doc, or the fields that changed on its character. */
  const saver = (e: EquipmentEntry) => async (item: Weapon | Armor) => {
    if (e.owner.kind === "library") {
      await setDoc(doc(db, "games", gameId, "equipment", e.item.id), cleanLibraryEquipment({ ...item, id: e.item.id, credit: e.credit }));
      return;
    }
    const c = e.owner.kind === "npc" ? npcs?.[e.owner.id] : players?.[e.owner.id];
    if (!c) throw new Error("That character is gone.");
    const fields = replaceOnCharacter(c, item, e.item.id);
    await updateDoc(doc(db, "games", gameId, e.owner.kind === "npc" ? "enemies" : "characters", e.owner.id), e.owner.kind === "npc" ? { ...fields, updatedAt: Date.now() } : fields);
  };
  const remover = (e: EquipmentEntry) => async () => {
    if (e.owner.kind === "library") await deleteDoc(doc(db, "games", gameId, "equipment", e.item.id));
    else {
      const c = e.owner.kind === "npc" ? npcs?.[e.owner.id] : players?.[e.owner.id];
      if (!c) return;
      const fields = replaceOnCharacter(c, null, e.item.id);
      await updateDoc(doc(db, "games", gameId, e.owner.kind === "npc" ? "enemies" : "characters", e.owner.id), e.owner.kind === "npc" ? { ...fields, updatedAt: Date.now() } : fields);
    }
    setSelected(null);
    setMessage(`Removed ${e.item.name || "it"}${e.owner.kind === "library" ? " from the library" : ` from ${e.owner.name}`}.`);
  };

  const copyToLibrary = async (e: EquipmentEntry) => {
    const le = equipmentToLibrary(e.item);
    try {
      await setDoc(doc(db, "games", gameId, "equipment", le.id), le);
      setMessage(`Copied ${le.name || "it"} to the library.`);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  /** A copy of a library piece, next to it in the library, opened. */
  const duplicate = async (e: EquipmentEntry) => {
    const le = equipmentToLibrary({ ...e.item, name: `${e.item.name || "Unnamed"} (copy)` });
    try {
      await setDoc(doc(db, "games", gameId, "equipment", le.id), le);
      setSelected(`lib:${le.id}`);
      setMessage(`Duplicated ${e.item.name || "it"}.`);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  /** Downloads one piece as a file another game can import. */
  const exportOne = (e: EquipmentEntry) => {
    const data = equipmentExport([e.item], game.name, e.credit ? { [e.item.id]: e.credit } : {});
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${(e.item.name || "equipment").replace(/[^\w-]+/g, "_")}.json` });
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Downloaded ${e.item.name || "it"}.`);
  };

  /** Gives a copy of library equipment to a character: a Weapon joins theirs, Armor replaces theirs. */
  const give = async (e: EquipmentEntry, target: string) => {
    setGiveTo("");
    const [k, cid] = target.split(":") as ["npc" | "player", string];
    const c = k === "npc" ? npcs?.[cid] : players?.[cid];
    if (!c || !library?.[e.item.id]) return;
    const copy = equipmentFromLibrary(library[e.item.id]);
    const fields = isWeapon(copy) ? { weapons: [...(c.weapons ?? []), copy] } : { armor: copy };
    try {
      await updateDoc(doc(db, "games", gameId, k === "npc" ? "enemies" : "characters", cid), k === "npc" ? { ...fields, updatedAt: Date.now() } : fields);
      setMessage(`Gave ${copy.name || "it"} to ${c.name || "them"}${isWeapon(copy) ? "" : " (it replaces their armor)"}.`);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  const exportShown = () => {
    const credits = Object.fromEntries(list.filter((e) => e.credit).map((e) => [e.item.id, e.credit!]));
    const data = equipmentExport(
      list.map((e) => e.item),
      game.name,
      credits,
    );
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${game.name.replace(/[^\w-]+/g, "_") || "game"}-equipment.json` });
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Downloaded ${list.length} piece${list.length === 1 ? "" : "s"} of equipment.`);
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let found: FoundEquipment[];
      let files: Record<string, PackedFile> = {};
      let json: unknown = undefined;
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        try {
          json = JSON.parse(new TextDecoder().decode(bytes));
        } catch {
          throw new Error("That file isn't an equipment file or a SoLP package.");
        }
      }
      if (json !== undefined && isEquipmentFile(json)) found = readEquipmentFile(json);
      else {
        const got = unpackZip(bytes);
        files = got.files;
        found = equipmentInPackage(got.pkg);
      }
      if (!found.length) {
        setOpened(null);
        setMessage("There are no Weapons or Armor in that file.");
        return;
      }
      setOpened({ fileName: file.name, found, files, picked: new Set(found.map((_, i) => i)) });
      setSelected(null);
    } catch (err) {
      setOpened(null);
      setMessage(err instanceof Error ? err.message : friendlyError(err));
    }
  };

  const importNow = async () => {
    if (!opened) return;
    const chosen = opened.found.filter((_, i) => opened.picked.has(i));
    if (!chosen.length) return;
    try {
      // Art inside a .solp file: upload only what the chosen equipment uses, then point at the copy.
      const refs = [...new Set(JSON.stringify(chosen).match(new RegExp(`${FILE_REF}files/[\\w.]+`, "g")) ?? [])];
      const to: Record<string, string> = {};
      for (const [i, r] of refs.entries()) {
        const name = r.slice(FILE_REF.length);
        const f = opened.files[name];
        const path = importPath(gameId, name, newId());
        to[r] = "";
        if (!f || !path) continue;
        setBusy(`Uploading art (${i + 1} of ${refs.length})…`);
        const sref = ref(storage, path);
        await uploadFile(sref, f.bytes, { contentType: f.contentType, cacheControl: IMAGE_CACHE_CONTROL });
        to[r] = await getDownloadURL(sref);
      }
      setBusy("Saving…");
      const effectIds = new Set(Object.keys(lib?.library ?? {}));
      const docs = chosen.map((f) => prepareImport(swapStrings(f.item, to), effectIds));
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of docs.slice(i, i + 400)) batch.set(doc(db, "games", gameId, "equipment", d.id), d);
        await batch.commit();
      }
      setMessage(`Added ${docs.length} piece${docs.length === 1 ? "" : "s"} of equipment to the library.`);
      setOpened(null);
      setWhere("library");
    } catch (err) {
      setMessage(friendlyError(err));
    }
    setBusy("");
  };

  const characters = [
    ...Object.entries(npcs ?? {}).map(([cid, c]) => ({ value: `npc:${cid}`, label: c.name || "Unnamed character", group: "Your characters" })),
    ...Object.entries(players ?? {}).map(([cid, c]) => ({ value: `player:${cid}`, label: c.name || "A player's character", group: "Players' characters" })),
  ].sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));

  return (
    <div className="equipment-library">
      {actionsSlot &&
        createPortal(
          <>
            <label className="button-like quiet">
              <Upload aria-hidden="true" />
              Import
              <input type="file" accept=".solp,.json,application/zip,application/json" hidden aria-label="Import weapons and armor" onChange={(e) => (void pickFile(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
            <button type="button" className="quiet" onClick={exportShown} disabled={!list.length} title="Download what's shown as a file another game can import">
              <Download aria-hidden="true" />
              Export shown
            </button>
            <NewButton
              label="New"
              choices={[
                { label: "Weapon", icon: <Sword aria-hidden="true" />, onPick: () => void create("weapon") },
                { label: "Armor", icon: <Shield aria-hidden="true" />, onPick: () => void create("armor") },
              ]}
            />
          </>,
          actionsSlot,
        )}
      {(message || busy) && (
        <p className="muted" role="status">
          {busy || message}
        </p>
      )}

      <div className="equipment-layout">
        <div className="equipment-list">
          <div className="row wrap library-filters">
            <input type="search" aria-label="Search weapons and armor" placeholder="Search names, Pages, Passives" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="row wrap library-filters" role="group" aria-label="Show">
            {(
              [
                ["all", "All"],
                ["weapon", "Weapons"],
                ["armor", "Armor"],
              ] as [EquipmentFilter, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" className={"chip" + (kind === k ? " active" : "")} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {label}
              </button>
            ))}
            <select aria-label="Where" value={where} onChange={(e) => setWhere(e.target.value as EquipmentWhere)}>
              <option value="all">Everywhere</option>
              <option value="library">Library only</option>
              <option value="characters">On characters</option>
            </select>
          </div>
          {loading ? (
            <p className="muted small">Loading…</p>
          ) : list.length === 0 ? (
            <p className="muted small">{all.length ? "Nothing matches." : "No Weapons or Armor yet. Make one, import a file, or build them on your characters: they show up here."}</p>
          ) : (
            <div className="gear-grid equipment-scroll">
              {list.map((e) => (
                <EntryCard key={e.key} entry={e} selected={e.key === selected && !opened} onPick={() => (setSelected(e.key), setOpened(null))} />
              ))}
            </div>
          )}
          <p className="muted small">
            {all.length} in all: {all.filter((e) => e.owner.kind === "library").length} in the library, {all.filter((e) => e.owner.kind !== "library").length} on characters.
          </p>
        </div>

        <div className="equipment-main">
          {opened ? (
            <section className="panel stack equipment-import" aria-label="Import weapons and armor">
              <h2>Import from {opened.fileName}</h2>
              <p className="muted small">Tick what to add to the library. Each comes in as a new copy; links to effects this game doesn't have are dropped, and their text stays.</p>
              <div className="row wrap">
                <button type="button" className="link" onClick={() => setOpened({ ...opened, picked: new Set(opened.found.map((_, i) => i)) })}>
                  Tick all
                </button>
                <button type="button" className="link" onClick={() => setOpened({ ...opened, picked: new Set() })}>
                  Untick all
                </button>
              </div>
              <ul className="plain equipment-import-list">
                {opened.found.map((f, i) => (
                  <li key={i}>
                    <label className="equipment-import-row">
                      <input
                        type="checkbox"
                        checked={opened.picked.has(i)}
                        onChange={(ev) => {
                          const picked = new Set(opened.picked);
                          if (ev.target.checked) picked.add(i);
                          else picked.delete(i);
                          setOpened({ ...opened, picked });
                        }}
                      />
                      <span className={`gear-kind ${f.item.kind}`}>{f.item.kind === "weapon" ? "Weapon" : "Armor"}</span>
                      <strong>{f.item.name || "Unnamed"}</strong>
                      <span className="muted small">
                        {equipmentSummary(f.item)} · from {f.from}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="row wrap">
                <button type="button" className="go" disabled={!opened.picked.size || !!busy} onClick={importNow}>
                  Add {opened.picked.size} to the library
                </button>
                <button type="button" className="link" onClick={() => setOpened(null)}>
                  Cancel
                </button>
              </div>
            </section>
          ) : current ? (
            <>
              {current.owner.kind !== "library" && <p className="muted small">Changes here save straight to {current.owner.name}'s sheet.</p>}
              {current.credit && <p className="muted small">{current.credit}</p>}
              <EntryEditor
                key={current.key}
                entry={current}
                gameId={gameId}
                game={game}
                save={saver(current)}
                remove={remover(current)}
                where={current.owner.kind === "library" ? "in the library" : `${current.owner.name}'s${current.owner.kind === "player" ? " (a player's)" : ""}`}
                headActions={
                  current.owner.kind === "library" ? (
                    <select aria-label="Give a copy to a character" value={giveTo} onChange={(ev) => ev.target.value && give(current, ev.target.value)}>
                      <option value="">Give a copy to…</option>
                      {["Your characters", "Players' characters"].map((g) => (
                        <optgroup key={g} label={g}>
                          {characters
                            .filter((c) => c.group === g)
                            .map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  ) : (
                    <button type="button" onClick={() => copyToLibrary(current)}>
                      Copy to the library
                    </button>
                  )
                }
                menu={[
                  ...(current.owner.kind === "library" ? [{ label: "Duplicate", onPick: () => void duplicate(current) }] : []),
                  { label: "Export to a file", onPick: () => exportOne(current) },
                  ...(current.owner.kind === "library"
                    ? [{ label: "Export to the Workshop…", to: `/games/${gameId}/packages?pick=${encodeURIComponent(`equipment:${current.item.id}`)}&publish=1` }]
                    : []),
                ]}
              />
            </>
          ) : (
            <p className="muted equip-empty">Pick a Weapon or Armor to edit it, or make a new one.</p>
          )}
        </div>
      </div>
    </div>
  );
}
