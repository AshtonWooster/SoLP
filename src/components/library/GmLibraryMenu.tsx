import { useState } from "react";
import { canPopup, entryPopup, folderPath, parentOf, searchLibrary } from "../../../shared/library.ts";
import type { PlayerListEntry } from "../../../shared/players.ts";
import { POPUP_TEXT_MAX } from "../../../shared/popups.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { EntryList, EntryView, KIND_ICON, LibraryTree, useGmLibrary } from "./LibraryParts.tsx";
import { usePersonNpc } from "./PeopleParts.tsx";
import { GmTableRoller } from "./RollTableParts.tsx";
import { GmEncounterPlacer } from "./EncounterParts.tsx";
import type { NpcTemplate } from "../../../shared/character.ts";

/**
 * The Campaign library on the GM screen, while the game runs: find an entry, read it, and show it
 * to players as a popup. Editing happens on the library page, which opens in a new tab.
 */
export function GmLibraryMenu({
  gameId,
  players,
  act,
  onPlace,
  encounters,
}: {
  gameId: string;
  players: PlayerListEntry[];
  act: (a: TableAction) => boolean;
  /** Places a character on the map, as the Characters menu does; false if it's gone. */
  onPlace?: (templateId: string) => boolean;
  /** What placing a prepared encounter needs: the live table, the GM's characters, and the party's Ranks for the guide. */
  encounters?: { table: TableState; templates: Record<string, NpcTemplate> | undefined; party: { rank: number }[] };
}) {
  const entries = useGmLibrary(gameId);
  const [selected, setSelected] = useState<string>();
  const npc = usePersonNpc(gameId, selected, !!selected && entries?.[selected]?.kind === "person");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [to, setTo] = useState<string[]>([]);
  const [sent, setSent] = useState("");
  const pageHref = (entryId?: string) => `/games/${gameId}/library${entryId ? `?entry=${encodeURIComponent(entryId)}` : ""}`;

  if (!entries) return <p className="muted">Loading the library…</p>;
  if (!Object.keys(entries).length) {
    return (
      <div className="lib-menu">
        <p className="muted">Your library is empty.</p>
        <a href={pageHref()} target="_blank" rel="noreferrer">
          Open the library to add documents and files
        </a>
      </div>
    );
  }

  const entry = selected ? entries[selected] : undefined;
  if (entry && selected && entry.kind !== "folder") {
    const crumbs = folderPath(entries, parentOf(entries, entry));
    const show = () => {
      const p = entryPopup(entry, POPUP_TEXT_MAX);
      if (act({ type: "sendPopup", title: p.title, text: p.text, ...(p.image ? { image: p.image } : {}), ...(to.length ? { to } : {}) })) {
        setSent(to.length ? `Shown to ${to.length} player${to.length === 1 ? "" : "s"}.` : "Shown to every player.");
      }
    };
    return (
      <div className="lib-menu">
        <div className="row-between">
          <button type="button" className="link" onClick={() => (setSelected(undefined), setSent(""))}>
            ← Library
          </button>
          <a href={pageHref(selected)} target="_blank" rel="noreferrer" className="small">
            Edit in the library
          </a>
        </div>
        {crumbs.length > 0 && <p className="muted small">{crumbs.map((c) => c.name).join(" / ")}</p>}
        <h3>
          <span aria-hidden>{KIND_ICON[entry.kind]}</span> {entry.name}
        </h3>
        <div className="lib-menu-view">
          <EntryView entry={entry} entries={entries} onOpen={(i) => (setSelected(i), setSent(""))} gm gameId={gameId} id={selected} />
        </div>
        {npc && onPlace && (
          <button
            type="button"
            className="big-button"
            onClick={() => {
              if (!onPlace(npc)) setSent("Their character was deleted. Pick another on the library page.");
            }}
          >
            Place {entry.name} on the map
          </button>
        )}
        {entry.kind === "encounter" ? (
          encounters ? (
            <GmEncounterPlacer gameId={gameId} id={selected} entry={entry} entries={entries} table={encounters.table} templates={encounters.templates} party={encounters.party} act={act} />
          ) : null
        ) : entry.kind === "table" ? (
          <GmTableRoller
            id={selected}
            entries={entries}
            players={players.map((p) => ({ uid: p.uid, name: p.character?.name || p.username }))}
            act={act}
            onOpen={(i) => (setSelected(i), setSent(""))}
          />
        ) : canPopup(entry) ? (
          <div className="lib-show">
            <div className="row wrap">
              <span className="muted small">Show to</span>
              <button type="button" className={"chip" + (!to.length ? " active" : "")} onClick={() => setTo([])}>
                Everyone
              </button>
              {players.map((p) => (
                <button
                  key={p.uid}
                  type="button"
                  className={"chip" + (to.includes(p.uid) ? " active" : "")}
                  onClick={() => setTo(to.includes(p.uid) ? to.filter((u) => u !== p.uid) : [...to, p.uid])}
                >
                  {p.character?.name || p.username}
                </button>
              ))}
            </div>
            <button type="button" className="big-button" onClick={show}>
              Show to players
            </button>
            {sent && (
              <p className="muted small" role="status">
                {sent} It's in the Popups menu, where you can take it down.
              </p>
            )}
          </div>
        ) : (
          <p className="muted small">PDFs and audio can't go in a popup. Share them from the library so players can open them in their Library.</p>
        )}
      </div>
    );
  }

  const results = search.trim() ? searchLibrary(entries, search) : undefined;
  return (
    <div className="lib-menu">
      <div className="row-between">
        <input type="search" className="lib-search" placeholder="Search the library" aria-label="Search the library" value={search} onChange={(e) => setSearch(e.target.value)} />
        <a href={pageHref()} target="_blank" rel="noreferrer" className="small">
          Open library
        </a>
      </div>
      <div className="lib-menu-list">
        {results ? (
          results.length ? (
            <EntryList list={results} entries={entries} onSelect={setSelected} />
          ) : (
            <p className="muted small">Nothing matches.</p>
          )
        ) : (
          <LibraryTree entries={entries} onSelect={(i) => entries[i]?.kind !== "folder" && setSelected(i)} open={open} setOpen={setOpen} />
        )}
      </div>
    </div>
  );
}
