import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { collection, doc, writeBatch } from "firebase/firestore";
import type { ItemTemplate, NpcTemplate } from "../../shared/character.ts";
import { CSV_KINDS, CSV_MAX_BYTES, type CsvKind, type CsvResult, csvTemplate, readCsv } from "../../shared/csvImport.ts";
import type { LibraryPage } from "../../shared/pageLibrary.ts";
import { db, friendlyError } from "../firebase.ts";

type Value = LibraryPage | ItemTemplate | NpcTemplate;

/** Where each kind of row is written in the game. */
const COLLECTION: Record<CsvKind, string> = { enemies: "enemies", items: "items", pages: "pages" };

/** Write the rows in batches of 400 (Firestore's limit is 500 writes a batch). Pages go under their own ids. */
async function writeAll(gameId: string, kind: CsvKind, values: Value[]) {
  for (let i = 0; i < values.length; i += 400) {
    const batch = writeBatch(db);
    for (const v of values.slice(i, i + 400)) {
      const ref = kind === "pages" ? doc(db, "games", gameId, "pages", (v as LibraryPage).id) : doc(collection(db, "games", gameId, COLLECTION[kind]));
      batch.set(ref, { ...v, updatedAt: Date.now() });
    }
    await batch.commit();
  }
}

/**
 * Import from a spreadsheet: pick what the rows are, paste the table (or open a .csv), check the
 * preview, then add them all. Enemies can list Pages from the Page library by name.
 */
export function CsvImport({ gameId, pages, initialKind = "pages" }: { gameId: string; pages: Record<string, LibraryPage> | undefined; initialKind?: CsvKind }) {
  const [kind, setKind] = useState<CsvKind>(initialKind);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const byName = new Map(Object.values(pages ?? {}).map((p) => [p.name.trim().toLowerCase(), p]));
  const result: CsvResult<Value> | undefined = text.trim() ? readCsv(kind, text, byName) : undefined;
  const good = result?.rows.filter((r) => r.value).map((r) => r.value!) ?? [];
  const bad = result?.rows.filter((r) => r.problem) ?? [];
  const noun = (n: number) => ({ enemies: ["character", "characters"], items: ["item", "items"], pages: ["Page", "Pages"] })[kind][n === 1 ? 0 : 1];

  const download = () => {
    const url = URL.createObjectURL(new Blob([csvTemplate(kind)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `solp-${kind}-template.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };
  const add = async () => {
    setBusy(true);
    setMessage("");
    try {
      await writeAll(gameId, kind, good);
      setMessage(`Added ${good.length} ${noun(good.length)}.`);
      setText("");
    } catch (e) {
      setMessage(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="csv-import panel">
      <h2>
        <FileSpreadsheet aria-hidden="true" /> Import from a spreadsheet
      </h2>
      <p className="muted small">
        Paste rows from a spreadsheet, or open a .csv. The first row names the columns; start from the template to see which ones SoLP reads. Dice are written like
        “Slash d6+2; Block d4”.
      </p>
      <div className="row wrap">
        <select aria-label="What the rows are" value={kind} onChange={(e) => setKind(e.target.value as CsvKind)}>
          {CSV_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
        <button type="button" onClick={download}>
          Download the template
        </button>
        <label className="button-like">
          Open a .csv
          <input
            type="file"
            accept=".csv,.tsv,text/csv,text/plain"
            className="sr-only"
            aria-label="Open a CSV file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > CSV_MAX_BYTES) return setMessage("That file is over 2 MB.");
              setText(await f.text());
            }}
          />
        </label>
      </div>
      <textarea className="csv-paste" aria-label="Spreadsheet rows" placeholder={csvTemplate(kind)} value={text} onChange={(e) => setText(e.target.value)} />
      {result?.error && <p className="error small">{result.error}</p>}
      {result && !result.error && (
        <>
          <p className="small">
            <strong>{good.length}</strong> ready to add{bad.length ? `, ${bad.length} with problems (left out)` : ""}.
            {result.unused.length > 0 && <span className="muted"> Columns not used: {result.unused.join(", ")}.</span>}
          </p>
          {bad.length > 0 && (
            <ul className="csv-problems small">
              {bad.slice(0, 20).map((r) => (
                <li key={r.line}>
                  Row {r.line}: {r.problem}
                </li>
              ))}
              {bad.length > 20 && <li>…and {bad.length - 20} more.</li>}
            </ul>
          )}
          {good.length > 0 && (
            <p className="muted small csv-names">
              {good
                .slice(0, 30)
                .map((v) => v.name)
                .join(", ")}
              {good.length > 30 ? ` and ${good.length - 30} more` : ""}
            </p>
          )}
        </>
      )}
      <div className="row">
        <button className="big-button" disabled={busy || !good.length || !!result?.error} onClick={add}>
          {busy ? "Adding…" : `Add ${good.length || ""} ${noun(good.length)}`}
        </button>
        {message && (
          <span className="muted" role="status">
            {message}
          </span>
        )}
      </div>
    </section>
  );
}
