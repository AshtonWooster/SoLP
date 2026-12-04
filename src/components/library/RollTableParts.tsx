// Random tables in the Campaign library (shared/randomTables.ts): the editor on the library page,
// the read view with Roll privately, and the GM screen's Roll for the table with loot handed out
// through popups (shared/rewards.ts).
import { Dices, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ItemTemplate } from "../../../shared/character.ts";
import type { LibraryEntry } from "../../../shared/library.ts";
import {
  cleanRollTable,
  dieLabel,
  dieMax,
  MAX_ROWS,
  newRow,
  rangeProblems,
  rollLines,
  rollLoot,
  rollOn,
  rowSummary,
  ROW_TEXT_MAX,
  spreadRows,
  STARTER_TABLES,
  starterTable,
  TABLE_DICE,
  type RollResult,
  type RollRow,
  type RollTable,
  type TableDie,
  type TableLookup,
} from "../../../shared/randomTables.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { useCollection } from "../../api.ts";
import { NumberInput } from "../Fields.tsx";
import type { Entries } from "./LibraryParts.tsx";
import { useLibraryCollection } from "../../hiddenLibrary.ts";

/** Looks tables up among library entries. */
export function libraryLookup(entries: Entries | undefined): TableLookup {
  return (id) => {
    const e = entries?.[id];
    return e?.kind === "table" && e.rolls ? { name: e.name, table: cleanRollTable(e.rolls) } : undefined;
  };
}

const entryNamer = (entries: Entries | undefined) => (id: string) => entries?.[id]?.name;

/** The GM's editor for a table's die and rows. Saves through `onChange` (the entry editor debounces). */
export function RollTableEditor({
  gameId,
  id,
  entry,
  entries,
  onChange,
  onOpen,
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  onChange: (rolls: RollTable) => void;
  onOpen: (id: string) => void;
}) {
  const [t, setT] = useState<RollTable>(() => cleanRollTable(entry.rolls));
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setT(cleanRollTable(entry.rolls)), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useLibraryCollection<ItemTemplate>(gameId, "items", true);
  const update = (next: RollTable) => {
    setT(next);
    onChange(next);
  };
  const setRow = (rowId: string, patch: Partial<RollRow>) => update({ ...t, rows: t.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)) });
  const problems = rangeProblems(t);
  const blank = t.rows.every((r) => !r.text.trim() && !r.itemId && !r.ahn && !r.tableId);
  const tables = Object.entries(entries)
    .filter(([eid, e]) => e.kind === "table" && eid !== id)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const docs = Object.entries(entries)
    .filter(([, e]) => e.kind !== "folder" && e.kind !== "table")
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const itemList = Object.entries(items ?? {})
    .filter(([, it]) => !it.pending)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));

  return (
    <div className="rt-editor">
      <div className="row wrap rt-head">
        <label className="inline">
          Roll
          <select
            aria-label="Die"
            value={String(t.die)}
            onChange={(e) => {
              const die = (e.target.value === "weighted" ? "weighted" : Number(e.target.value)) as TableDie;
              update({ ...t, die, rows: spreadRows(die, t.rows) });
            }}
          >
            {TABLE_DICE.map((d) => (
              <option key={d} value={d}>
                d{d}
              </option>
            ))}
            <option value="weighted">Weighted rows</option>
          </select>
        </label>
        <button type="button" onClick={() => update({ ...t, rows: spreadRows(t.die, t.rows) })} title="Split the die evenly between the rows, in order">
          Spread evenly
        </button>
        <label className="inline small rt-players" title="With the Game setting on and the table shared with them, players can roll on it from their phone">
          <input type="checkbox" checked={!!t.playersRoll} onChange={(e) => update({ ...t, playersRoll: e.target.checked || undefined })} />
          Players can roll on it
        </label>
      </div>

      {blank && (
        <div className="row wrap rt-starters">
          <span className="muted small">Start from an example:</span>
          {STARTER_TABLES.map((s) => (
            <button key={s.name} type="button" className="chip" onClick={() => update(starterTable(s.name)!)}>
              {s.name}
            </button>
          ))}
        </div>
      )}

      <ol className="plain rt-rows">
        {t.rows.map((r) => (
          <li key={r.id} className="rt-row">
            <div className="row rt-row-main">
              {t.die === "weighted" ? (
                <label className="rt-range" title="Weight: how likely this row is against the others">
                  <NumberInput label="Weight" value={r.weight} min={0} max={1000} onChange={(n) => setRow(r.id, { weight: Math.max(0, Math.min(1000, Math.round(n))) })} />
                  <span className="muted small">×</span>
                </label>
              ) : (
                <span className="rt-range">
                  <NumberInput label="From" value={r.from} min={1} max={t.die} onChange={(n) => setRow(r.id, { from: Math.max(1, Math.min(t.die as number, Math.round(n))) })} />
                  <span className="muted">–</span>
                  <NumberInput label="To" value={r.to} min={1} max={t.die} onChange={(n) => setRow(r.id, { to: Math.max(1, Math.min(t.die as number, Math.round(n))) })} />
                </span>
              )}
              <input aria-label="Result" className="rt-text" value={r.text} maxLength={ROW_TEXT_MAX} placeholder="What happens" onChange={(e) => setRow(r.id, { text: e.target.value })} />
              <button type="button" className={"icon" + (open === r.id ? " on" : "")} aria-expanded={open === r.id} title="Item, Ahn, a library entry or another table" onClick={() => setOpen(open === r.id ? null : r.id)}>
                {r.itemId || r.ahn || r.entryId || r.tableId ? "◆" : "+"}
              </button>
              <button type="button" className="icon danger" aria-label="Remove row" onClick={() => update({ ...t, rows: t.rows.filter((x) => x.id !== r.id) })}>
                <X aria-hidden="true" />
              </button>
            </div>
            {open !== r.id && (r.itemId || r.ahn || r.entryId || r.tableId) ? (
              <p className="muted small rt-extra">
                {[r.itemId && `${r.count ?? 1} ${r.itemName}`, r.ahn && `${r.ahn} Ahn`, r.entryId && `see ${entries[r.entryId]?.name ?? "a deleted entry"}`, r.tableId && `then roll on ${entries[r.tableId]?.name ?? "a deleted table"}`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
            {open === r.id && (
              <div className="rt-details">
                <label className="inline small">
                  Item
                  <select
                    value={r.itemId ?? ""}
                    onChange={(e) => {
                      const it = items?.[e.target.value];
                      setRow(r.id, it ? { itemId: e.target.value, itemName: it.name, count: r.count ?? 1 } : { itemId: undefined, itemName: undefined, count: undefined });
                    }}
                  >
                    <option value="">None</option>
                    {r.itemId && !items?.[r.itemId] && <option value={r.itemId}>{r.itemName} (deleted)</option>}
                    {itemList.map(([iid, it]) => (
                      <option key={iid} value={iid}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                  {r.itemId && (
                    <>
                      ×<NumberInput label="Count" value={r.count ?? 1} min={1} max={99} onChange={(n) => setRow(r.id, { count: Math.max(1, Math.min(99, Math.round(n))) })} />
                    </>
                  )}
                </label>
                <label className="inline small">
                  Ahn
                  <NumberInput label="Ahn" value={r.ahn ?? 0} min={0} onChange={(n) => setRow(r.id, { ahn: Math.max(0, Math.round(n)) || undefined })} />
                </label>
                <label className="inline small">
                  Entry
                  <select value={r.entryId ?? ""} onChange={(e) => setRow(r.id, { entryId: e.target.value || undefined })}>
                    <option value="">None</option>
                    {docs.map(([eid, e]) => (
                      <option key={eid} value={eid}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                  {r.entryId && entries[r.entryId] && (
                    <button type="button" className="link small" onClick={() => onOpen(r.entryId!)}>
                      Open
                    </button>
                  )}
                </label>
                <label className="inline small">
                  Then roll on
                  <select value={r.tableId ?? ""} onChange={(e) => setRow(r.id, { tableId: e.target.value || undefined })}>
                    <option value="">Nothing</option>
                    {tables.map(([eid, e]) => (
                      <option key={eid} value={eid}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="row wrap">
        {t.rows.length < MAX_ROWS && (
          <button
            type="button"
            onClick={() => {
              const last = t.rows.at(-1);
              const from = Math.min(t.die === "weighted" ? 1 : t.die, (last?.to ?? 0) + 1);
              update({ ...t, rows: [...t.rows, newRow({ from, to: from })] });
            }}
          >
            + Row
          </button>
        )}
        <span className="muted small">
          {t.rows.length} row{t.rows.length === 1 ? "" : "s"} · {t.die === "weighted" ? `total weight ${dieMax(t)}` : dieLabel(t.die)}
        </span>
      </div>
      {problems.length > 0 && (
        <ul className="rt-problems small" role="status">
          {problems.map((p) => (
            <li key={p}><TriangleAlert aria-hidden="true" /> {p}</li>
          ))}
        </ul>
      )}
      <RollPanel id={id} entries={entries} />
    </div>
  );
}

/** A roll's lines, as the log will read them. */
export function RollResultView({ result, entries, onOpen }: { result: RollResult; entries?: Entries; onOpen?: (id: string) => void }) {
  const lines = rollLines(result, entryNamer(entries));
  const links: string[] = [];
  const walk = (r: RollResult) => {
    if (r.row?.entryId && entries?.[r.row.entryId]) links.push(r.row.entryId);
    r.nested.forEach(walk);
  };
  walk(result);
  return (
    <div className="rt-result" role="status">
      <p className="rt-result-head">
        <Dices aria-hidden="true" /> <strong className="num">{result.roll || "–"}</strong> {lines[0].replace(/^.*?→ /, "→ ")}
      </p>
      {lines.slice(1).map((l, i) => (
        <p key={i} className="muted small">
          {l}
        </p>
      ))}
      {onOpen && links.length > 0 && (
        <div className="row wrap">
          {links.map((eid) => (
            <button key={eid} type="button" className="link small" onClick={() => onOpen(eid)}>
              Open {entries![eid].name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Roll privately: the result shows here and goes nowhere else. */
function RollPanel({ id, entries }: { id: string; entries: Entries }) {
  const [result, setResult] = useState<RollResult | null>(null);
  return (
    <div className="rt-roll">
      <button type="button" className="big-button" onClick={() => setResult(rollOn(libraryLookup(entries), id))}>
        Roll privately
      </button>
      <p className="muted small">Only you see a private roll. Roll for the table from the Library menu while you run the game.</p>
      {result && <RollResultView result={result} entries={entries} />}
    </div>
  );
}

/** A table's rows, read-only: the range (or chance) and the result. */
export function RollTableView({ entry, entries, onOpen }: { entry: LibraryEntry; entries?: Entries; onOpen?: (id: string) => void }) {
  const t = cleanRollTable(entry.rolls);
  const total = dieMax(t);
  return (
    <table className="rt-view">
      <thead>
        <tr>
          <th scope="col">{t.die === "weighted" ? "Chance" : dieLabel(t.die)}</th>
          <th scope="col">Result</th>
        </tr>
      </thead>
      <tbody>
        {t.rows.map((r) => (
          <tr key={r.id}>
            <td className="num">{t.die === "weighted" ? (total ? `${Math.round((Math.max(0, r.weight) / total) * 100)}%` : "–") : r.from === r.to ? r.from : `${r.from}–${r.to}`}</td>
            <td>
              {rowSummary(r, entryNamer(entries))}
              {r.tableId && <span className="muted"> · then roll on {entries?.[r.tableId]?.name ?? "another table"}</span>}
              {onOpen && r.entryId && entries?.[r.entryId] && (
                <>
                  {" "}
                  <button type="button" className="link small" onClick={() => onOpen(r.entryId!)}>
                    Open
                  </button>
                </>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * On the GM screen: roll privately or for the table, then hand any loot the roll turned up to
 * players as a reward popup (the same code as popup rewards).
 */
export function GmTableRoller({
  id,
  entries,
  players,
  act,
  onOpen,
}: {
  id: string;
  entries: Entries;
  players: { uid: string; name: string }[];
  act: (a: TableAction) => boolean;
  onOpen: (id: string) => void;
}) {
  const [result, setResult] = useState<RollResult | null>(null);
  const [posted, setPosted] = useState(false);
  const [to, setTo] = useState<string[]>([]);
  const [given, setGiven] = useState("");
  const roll = (forTable: boolean) => {
    const r = rollOn(libraryLookup(entries), id);
    setResult(r);
    setGiven("");
    setPosted(forTable && act({ type: "tableRoll", lines: rollLines(r, entryNamer(entries)) }));
  };
  const loot = result ? rollLoot(result) : undefined;
  const give = () => {
    if (!loot) return;
    const target = to.length ? { to } : {};
    const title = `${entries[id]?.name ?? "Loot"}`;
    let ok = true;
    // One popup per item (a popup deal holds one item); the Ahn rides on the first.
    const deals = loot.items.length ? loot.items.map((it, i) => ({ ...it, ahn: i === 0 ? loot.ahn : 0 })) : [{ itemId: undefined, itemName: undefined, count: undefined, ahn: loot.ahn }];
    for (const d of deals) {
      ok =
        act({
          type: "sendPopup",
          title,
          text: rowSummaryText(result!),
          ...target,
          deal: { kind: "reward", when: "now", ...(d.itemId ? { itemId: d.itemId, itemName: d.itemName, count: d.count } : {}), ...(d.ahn ? { ahn: d.ahn } : {}) },
        }) && ok;
    }
    if (ok) setGiven(to.length ? `Given to ${to.length} player${to.length === 1 ? "" : "s"}.` : "Given to every player.");
  };
  return (
    <div className="rt-roll">
      <div className="row wrap">
        <button type="button" className="big-button" onClick={() => roll(true)}>
          Roll for the table
        </button>
        <button type="button" onClick={() => roll(false)}>
          Roll privately
        </button>
      </div>
      {result && (
        <>
          <p className="muted small">{posted ? "In the log and on the board." : "Only you see this roll."}</p>
          <RollResultView result={result} entries={entries} onOpen={onOpen} />
        </>
      )}
      {loot && (loot.items.length > 0 || loot.ahn > 0) && (
        <div className="lib-show rt-loot">
          <div className="row wrap">
            <span className="muted small">Give it to</span>
            <button type="button" className={"chip" + (!to.length ? " active" : "")} onClick={() => setTo([])}>
              Everyone
            </button>
            {players.map((p) => (
              <button key={p.uid} type="button" className={"chip" + (to.includes(p.uid) ? " active" : "")} onClick={() => setTo(to.includes(p.uid) ? to.filter((u) => u !== p.uid) : [...to, p.uid])}>
                {p.name}
              </button>
            ))}
          </div>
          <button type="button" onClick={give} disabled={!!given}>
            Give {[...loot.items.map((i) => `${i.count} ${i.itemName}`), loot.ahn ? `${loot.ahn} Ahn` : ""].filter(Boolean).join(" and ")}
          </button>
          {given && <p className="muted small">{given} It's in the Popups menu.</p>}
        </div>
      )}
    </div>
  );
}

function rowSummaryText(r: RollResult): string {
  const parts: string[] = [];
  const walk = (x: RollResult) => {
    if (x.row?.text.trim()) parts.push(x.row.text.trim());
    x.nested.forEach(walk);
  };
  walk(r);
  return parts.join("\n\n");
}

/** On the board: the latest roll for the table, for a few seconds after it lands. */
export function TableRollCard({ table }: { table: TableState }) {
  const roll = table.tableRoll;
  const [seen, setSeen] = useState(roll?.id);
  const [showing, setShowing] = useState<string | undefined>();
  useEffect(() => {
    if (!roll || roll.id === seen) return;
    setSeen(roll.id);
    setShowing(roll.id);
    const t = setTimeout(() => setShowing(undefined), 12_000);
    return () => clearTimeout(t);
  }, [roll, seen]);
  if (!roll || showing !== roll.id) return null;
  return (
    <aside className="table-roll-card" role="status" onClick={() => setShowing(undefined)}>
      <p className="muted small">{roll.by} rolled</p>
      <p className="rt-result-head"><Dices aria-hidden="true" /> {roll.lines[0]}</p>
      {roll.lines.slice(1).map((l, i) => (
        <p key={i} className="muted small">
          {l}
        </p>
      ))}
    </aside>
  );
}
