// Starting kits (shared/kits.ts): the GM saves a sheet's build as a kit from any character sheet;
// a new player picks one on "Create your character". Kits are read only while one of these is open.
import { deleteDoc, doc, setDoc } from "firebase/firestore";
import { Backpack, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Character } from "../../../shared/character.ts";
import { newId } from "../../../shared/id.ts";
import { kitFromCharacter, kitSummary, MAX_KITS, KIT_NAME_MAX, KIT_TEXT_MAX, type StartingKit } from "../../../shared/kits.ts";
import { useCollection } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { toast } from "../feedback/toastStore.ts";
import { useDialogFocus } from "../useDialogFocus.ts";

const sorted = (kits: Record<string, StartingKit> | undefined) => Object.entries(kits ?? {}).sort(([, a], [, b]) => a.createdAt - b.createdAt);

/** GM only: the game's starting kits, and saving this sheet as one. */
export function KitsButton({ gameId, c }: { gameId: string; c: Character }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="small kits-btn" onClick={() => setOpen(true)}>
        <Backpack aria-hidden="true" /> Starting kits
      </button>
      {open && <KitsDialog gameId={gameId} c={c} onClose={() => setOpen(false)} />}
    </>
  );
}

function KitsDialog({ gameId, c, onClose }: { gameId: string; c: Character; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const kits = useCollection<StartingKit>(`games/${gameId}/kits`);
  const list = sorted(kits);
  const [name, setName] = useState(c.name);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await setDoc(doc(db, "games", gameId, "kits", newId()), kitFromCharacter(c, name, description));
      toast(`Saved "${name.trim() || c.name}" as a starting kit.`, "ok");
      setDescription("");
    } catch (err) {
      toast(friendlyError(err), "bad");
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Starting kits">
      <div ref={ref} className="overlay-box kits-dialog">
        <div className="overlay-head">
          <h2>Starting kits</h2>
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body">
          <p className="muted small">New players pick a kit on "Create your character" and get its Stats, Weapons, Armor, Combat Deck, Augment, Proficiencies and E.G.O.; they keep their own name, story and inventory, and can change anything after.</p>
          {kits === undefined ? (
            <p className="muted">Loading…</p>
          ) : list.length ? (
            <ul className="kit-list">
              {list.map(([id, k]) => (
                <li key={id}>
                  <div>
                    <strong>{k.name}</strong>
                    {k.description && <div className="small">{k.description}</div>}
                    <div className="muted small">{kitSummary(k)}</div>
                  </div>
                  <ConfirmButton className="small" confirmLabel="Delete kit?" onConfirm={() => void deleteDoc(doc(db, "games", gameId, "kits", id)).catch((err) => toast(friendlyError(err), "bad"))}>
                    Delete
                  </ConfirmButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No kits yet. Players see the kit picker once there's at least one.</p>
          )}
          <h3>Save this sheet as a kit</h3>
          {list.length >= MAX_KITS ? (
            <p className="muted small">A game keeps up to {MAX_KITS} kits. Delete one to save another.</p>
          ) : (
            <form
              className="kit-form"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <label>
                Name <input value={name} maxLength={KIT_NAME_MAX} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                One line about it <input value={description} maxLength={KIT_TEXT_MAX} placeholder="Quick blade, light armour" onChange={(e) => setDescription(e.target.value)} />
              </label>
              <button type="submit" className="primary" disabled={busy}>
                Save as a kit
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** "Create your character": a blank start, or one of the GM's kits. Shows only the blank start without kits. */
export function KitPicker({ gameId, onStart }: { gameId: string; onStart: (kit?: StartingKit) => void }) {
  const kits = useCollection<StartingKit>(`games/${gameId}/kits`);
  const list = sorted(kits);
  if (!list.length)
    return (
      <button className="big-button" onClick={() => onStart()}>
        Start
      </button>
    );
  return (
    <div className="kit-picker">
      <p>Your GM made a few starting kits. Pick one to start playing right away; you can change anything after.</p>
      <div className="kit-cards">
        {list.map(([id, k]) => (
          <button key={id} type="button" className="big-button kit-card" onClick={() => onStart(k)}>
            {k.name}
            {k.description && <small>{k.description}</small>}
            <small>{kitSummary(k)}</small>
          </button>
        ))}
        <button type="button" className="big-button secondary kit-card" onClick={() => onStart()}>
          Start from scratch
          <small>Build everything yourself, step by step.</small>
        </button>
      </div>
    </div>
  );
}
