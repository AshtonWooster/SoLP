// Loading gear onto a player's sheet (shared/loadGear.ts): copies of the GM's Weapons, Armor and
// Pages from the Equipment and Page libraries (when the GM allows it), or one Weapon, Armor or
// Augment from a Workshop listing. Libraries and listings are read only while this is open.
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { Library, PackageOpen, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import type { Character, Page } from "../../../shared/character.ts";
import type { LibraryEquipment } from "../../../shared/equipmentLibrary.ts";
import { gearFromLibrary, gearProblem, type GearPiece, type GearPieceKind, putGear, putPage } from "../../../shared/loadGear.ts";
import { searchWord, type Listing, type WorkshopType } from "../../../shared/workshop.ts";
import { addToGameFn, db, friendlyError } from "../../firebase.ts";
import { toast } from "../feedback/toastStore.ts";
import { type GearEntry, type GearKind, GearLibrary } from "../npc/GearLibrary.tsx";
import { useDialogFocus } from "../useDialogFocus.ts";

type Source = "library" | "workshop";
type Row = Listing & { id: string };

/** What the dialog loads: Weapons, Armor and Pages (Equipment & Decks), or an Augment. */
export type LoadFor = "equipment" | "augment";

const WORKSHOP_KINDS: { key: WorkshopType; label: string }[] = [
  { key: "equipment", label: "Weapons & Armor" },
  { key: "character", label: "Characters" },
  { key: "npc", label: "NPCs" },
];

const KIND_LABEL: Record<GearPieceKind, string> = { weapon: "Weapon", armor: "Armor", augment: "Augment" };

/** The button that opens it. */
export function LoadGearButton(props: Omit<DialogProps, "onClose">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="small load-gear-btn" onClick={() => setOpen(true)}>
        <PackageOpen aria-hidden="true" /> {props.loadFor === "augment" ? "Load an Augment" : "Load gear"}
      </button>
      {open && <LoadGearDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

interface DialogProps {
  gameId: string;
  /** The sheet's player. */
  uid: string;
  isGm: boolean;
  /** The sheet as its player sees it (their changes waiting for approval in place). */
  c: Character;
  update: (fn: (d: Character) => void) => void;
  loadFor: LoadFor;
  /** Game setting "Load gear from your libraries" (always true for the GM). */
  library: boolean;
  onClose: () => void;
}

function LoadGearDialog({ gameId, uid, isGm, c, update, loadFor, library, onClose }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // The GM's libraries hold no Augments, so an Augment comes from the Workshop.
  const hasLibrary = library && loadFor === "equipment";
  const [source, setSource] = useState<Source>(hasLibrary ? "library" : "workshop");
  const [note, setNote] = useState("");
  const said = (msg: string) => {
    setNote(msg);
    toast(msg, "ok");
  };
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label={loadFor === "augment" ? "Load an Augment" : "Load gear"}>
      <div ref={ref} className="overlay-box wide load-gear">
        <div className="overlay-head">
          <h2>{loadFor === "augment" ? "Load an Augment" : "Load gear"}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body">
          <p className="muted small">
            {loadFor === "augment"
              ? "Take an Augment from a character or NPC in the Workshop. It replaces the one on your sheet; what it uses from the effect library comes along."
              : "Copy a Weapon, Armor or Page onto this sheet. It's a copy: editing it changes only yours. Armor takes the place of what you wear now."}
            {!isGm && " Your GM's approvals apply as with any change you make."}
          </p>
          {hasLibrary && (
            <div className="row tabs" role="tablist" aria-label="Where from">
              <button type="button" role="tab" aria-selected={source === "library"} className={source === "library" ? "on" : ""} onClick={() => (setSource("library"), setNote(""))}>
                <Library aria-hidden="true" /> {isGm ? "Your libraries" : "Your GM's libraries"}
              </button>
              <button type="button" role="tab" aria-selected={source === "workshop"} className={source === "workshop" ? "on" : ""} onClick={() => (setSource("workshop"), setNote(""))}>
                <PackageOpen aria-hidden="true" /> Workshop
              </button>
            </div>
          )}
          {note && (
            <p className="notice small" role="status">
              {note}
            </p>
          )}
          {source === "library" && hasLibrary ? (
            <FromLibrary gameId={gameId} c={c} update={update} onDone={said} onProblem={setNote} />
          ) : (
            <FromWorkshop gameId={gameId} uid={uid} isGm={isGm} c={c} loadFor={loadFor} onDone={said} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The GM's Equipment and Page libraries, read once when opened. */
function FromLibrary({ gameId, c, update, onDone, onProblem }: { gameId: string; c: Character; update: DialogProps["update"]; onDone: (m: string) => void; onProblem: (m: string) => void }) {
  const [entries, setEntries] = useState<GearEntry[] | null>(null);
  const [error, setError] = useState("");
  const [weaponId, setWeaponId] = useState(c.weapons[0]?.id ?? "");
  useEffect(() => {
    Promise.all([getDocs(collection(db, "games", gameId, "equipment")), getDocs(collection(db, "games", gameId, "pages"))]).then(
      ([eq, pages]) => {
        const out: GearEntry[] = [];
        for (const d of eq.docs) {
          const le = { ...(d.data() as LibraryEquipment), id: d.id };
          const from = le.credit ? "Library (Workshop)" : "Library";
          if (le.kind === "armor") out.push({ kind: "armor", key: d.id, name: le.name || "Unnamed Armor", from, item: le as never });
          else out.push({ kind: "weapon", key: d.id, name: le.name || "Unnamed Weapon", from, item: le as never });
        }
        for (const d of pages.docs) {
          const p = { ...(d.data() as Page), id: d.id };
          out.push({ kind: "page", key: d.id, name: p.name || "Unnamed Page", from: "Page library", page: p });
        }
        setEntries(out.sort((a, b) => a.name.localeCompare(b.name)));
      },
      (err) => setError(friendlyError(err)),
    );
  }, [gameId]);
  const weapon = c.weapons.find((w) => w.id === weaponId) ?? c.weapons[0];
  const kinds: GearKind[] = ["weapon", "armor", "page"];
  const pick = (e: GearEntry) => {
    if (e.kind === "page") {
      if (!weapon) return onProblem("Pages go on a Weapon: load or make a Weapon first.");
      let msg: string | undefined;
      update((d) => void (msg = putPage(d, weapon.id, e.page)));
      if (msg) onDone(msg);
      return;
    }
    if (e.kind === "augment") return;
    const g = gearFromLibrary(e.item as unknown as LibraryEquipment);
    const problem = gearProblem(c, g);
    if (problem) return onProblem(problem);
    let msg = "";
    update((d) => void (msg = putGear(d, g)));
    onDone(msg);
  };
  if (error) return <p className="error">{error}</p>;
  if (!entries) return <p className="muted">Loading…</p>;
  return (
    <div className="stack">
      {c.weapons.length > 1 && (
        <label className="row small">
          Pages go on
          <select value={weapon?.id} onChange={(e) => setWeaponId(e.target.value)} aria-label="Weapon that gets Pages">
            {c.weapons.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name || "Unnamed Weapon"}
              </option>
            ))}
          </select>
        </label>
      )}
      <GearLibrary title="Weapons, Armor and Pages" entries={entries} kinds={kinds} onPick={pick} empty="Nothing in the Equipment or Page library yet." />
    </div>
  );
}

/** Workshop listings that hold gear: popular first, or by a word. Picking one lists what's in it. */
function FromWorkshop({ gameId, uid, isGm, c, loadFor, onDone }: { gameId: string; uid: string; isGm: boolean; c: Character; loadFor: LoadFor; onDone: (m: string) => void }) {
  const [kind, setKind] = useState<WorkshopType>(loadFor === "augment" ? "character" : "equipment");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [list, setList] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Row | null>(null);
  useEffect(() => {
    setList(null);
    setError("");
    const word = searchWord(search);
    const parts = word ? [where("listed", "==", true), where("words", "array-contains", word), orderBy("updatedAt", "desc"), limit(60)] : [where("listed", "==", true), where("type", "==", kind), orderBy("adds", "desc"), limit(40)];
    getDocs(query(collection(db, "workshop"), ...parts)).then(
      (snap) => setList(snap.docs.map((d) => ({ ...(d.data() as Listing), id: d.id })).filter((l) => l.type === kind)),
      (err) => setError(friendlyError(err)),
    );
  }, [kind, search]);
  if (open) return <ListingGear gameId={gameId} forUid={uid} isGm={isGm} c={c} listing={open} loadFor={loadFor} onBack={() => setOpen(null)} onDone={onDone} />;
  const go = (e: FormEvent) => {
    e.preventDefault();
    setSearch(q);
  };
  return (
    <div className="stack">
      <div className="row wrap" role="group" aria-label="Kinds of listing">
        {WORKSHOP_KINDS.filter((k) => loadFor === "equipment" || k.key !== "equipment").map((k) => (
          <button key={k.key} type="button" className={"chip" + (kind === k.key ? " active" : "")} aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
            {k.label}
          </button>
        ))}
      </div>
      <form className="row" onSubmit={go}>
        <input className="grow" aria-label="Search the Workshop" placeholder="Search the Workshop" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit">Search</button>
      </form>
      {error ? (
        <p className="error">{error}</p>
      ) : !list ? (
        <p className="muted">Loading…</p>
      ) : !list.length ? (
        <p className="muted small">Nothing here{search ? " by that word" : " yet"}.</p>
      ) : (
        <ul className="plain load-gear-listings">
          {list.map((l) => (
            <li key={l.id}>
              <button type="button" className="load-gear-listing" onClick={() => setOpen(l)}>
                <strong>{l.title}</strong>
                <span className="muted small">
                  by {l.creatorName} · {l.adds ?? 0} adds
                </span>
                {l.description && <span className="small load-gear-desc">{l.description}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One listing's Weapons, Armor and Augments, each loaded with one click. Also on the Workshop
 * listing page, for a game where the person plays.
 */
export function ListingGear({
  gameId,
  forUid,
  isGm,
  c,
  listing,
  loadFor,
  onBack,
  onDone,
}: {
  gameId: string;
  forUid: string;
  isGm: boolean;
  /** The sheet, to say which Weapons won't fit; unknown on the listing page (the server checks). */
  c?: Pick<Character, "weapons">;
  listing: { id: string; title: string };
  loadFor?: LoadFor;
  onBack?: () => void;
  onDone?: (m: string) => void;
}) {
  const [gear, setGear] = useState<GearPiece[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState("");
  useEffect(() => {
    setGear(null);
    setError("");
    addToGameFn({ listingId: listing.id, gameId, gear: "*", dryRun: true, ...(isGm ? { forUid } : {}) }).then(
      ({ data }) => setGear(data.gear ?? []),
      (err) => setError(friendlyError(err)),
    );
  }, [listing.id, gameId, forUid, isGm]);
  const shown = useMemo(() => (gear ?? []).filter((g) => !loadFor || (loadFor === "augment" ? g.kind === "augment" : g.kind !== "augment")), [gear, loadFor]);
  const load = async (g: GearPiece) => {
    setBusy(g.key);
    setError("");
    try {
      const { data } = await addToGameFn({ listingId: listing.id, gameId, gear: g.key, ...(isGm ? { forUid } : {}) });
      const msg = data.loaded ?? `${g.name} is on the sheet.`;
      setDone(msg);
      onDone?.(msg);
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy("");
  };
  const hands = c ? c.weapons.reduce((n, w) => n + w.hands, 0) : 0;
  return (
    <div className="stack listing-gear">
      {onBack && (
        <div className="row">
          <button type="button" className="link small" onClick={onBack}>
            ← All listings
          </button>
          <strong className="grow">{listing.title}</strong>
          <Link className="small" to={`/workshop/${listing.id}`} target="_blank">
            Open listing
          </Link>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
      {done && !onDone && (
        <p className="notice small" role="status">
          {done}
        </p>
      )}
      {!gear && !error ? (
        <p className="muted">Looking inside…</p>
      ) : gear && !shown.length ? (
        <p className="muted small">{loadFor === "augment" ? "No Augments in this listing." : "No Weapons or Armor in this listing."}</p>
      ) : (
        <div className="gear-grid">
          {shown.map((g) => {
            const tooMany = g.kind === "weapon" && !!c && hands + (g.hands ?? 1) > 2;
            return (
              <div key={g.key} className={`gear-card ${g.kind}`}>
                <div className="gear-card-head">
                  <span className="gear-kind">{KIND_LABEL[g.kind]}</span>
                  <span className="muted small">{g.summary}</span>
                </div>
                <strong className="gear-name">{g.name}</strong>
                <span className="small">{g.passives.length ? `Passives: ${g.passives.join(", ")}` : <span className="muted">No Passives</span>}</span>
                {g.pages.length > 0 && <span className="muted small">Pages: {g.pages.join(", ")}</span>}
                <div className="gear-card-foot">
                  <span className="muted small">{tooMany ? "Needs a free hand" : `from ${g.from}`}</span>
                  <button type="button" className="small" aria-label={`Load ${g.name}`} disabled={!!busy || !!tooMany} onClick={() => void load(g)}>
                    {busy === g.key ? "Loading…" : "Load"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
