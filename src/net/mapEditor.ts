// The standalone Map editor's table (shared/mapEditor.ts). Unlike the GM screen it doesn't host the
// live game: no WebRTC, no session document for phones and the board to connect to, and no listeners
// on characters, items or effects. It reads the saved table once, applies the GM's map edits here, and
// saves only the parts that changed. Reads: the session document (one listener, to step aside if a GM
// screen opens the game meanwhile) and the table, once.
import { deleteDoc, deleteField, doc, getDoc, onSnapshot, setDoc, updateDoc } from "firebase/firestore";
import { applyAction, newTable, type Actor } from "../../shared/engine.ts";
import { CLOSE_LIVE_WAIT_MS, editorGate, hasChanges, liveGameStarted, MAP_EDITOR_SAVE_DELAY_MS, savedParts, tableChanges, upgradeTable, type SavedParts } from "../../shared/mapEditor.ts";
import { tableForGm } from "../../shared/secrets.ts";
import type { SessionDoc, TableAction, TableState } from "../../shared/types.ts";
import { db } from "../firebase.ts";

export interface MapEditorSnapshot {
  /**
   * checking: reading whether a GM screen runs the game. ask: one may be; the GM picks.
   * loading: reading the table. editing: ready. live: a GM screen opened the game, so edits stopped here.
   */
  status: "checking" | "ask" | "loading" | "editing" | "live" | "error";
  error?: string;
  /** ask: when that GM screen opened. */
  since?: number;
  table?: TableState;
  /** Edits waiting to save, or saving now. */
  saving: boolean;
}

export class MapEditorTable {
  private table?: TableState;
  /** Whether the table document exists yet (a game whose table was never saved gets one on the first save). */
  private exists = false;
  private saved: SavedParts = {};
  private saveTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;
  private stopped = false;
  private unsubSession?: () => void;
  private snapshot: MapEditorSnapshot = { status: "checking", saving: false };
  private listeners = new Set<(s: MapEditorSnapshot) => void>();

  constructor(
    private gameId: string,
    private me: Actor,
  ) {}

  subscribe(fn: (s: MapEditorSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  start() {
    let first = true;
    this.unsubSession = onSnapshot(
      this.sessionRef(),
      (snap) => {
        if (this.stopped) return;
        const session = snap.data() as SessionDoc | undefined;
        if (first) {
          first = false;
          const gate = editorGate(session);
          if (gate.status === "edit") void this.load();
          else this.update({ status: "ask", since: gate.since });
          return;
        }
        // A GM screen started hosting while maps were open here: it loaded the table, and would save
        // over edits made here from now on. Save what's pending and hand over.
        // The GM screen it asked about closed properly: nothing to ask any more.
        if (this.snapshot.status === "ask" && !session) return void this.load();
        if (this.snapshot.status === "editing" && liveGameStarted(session)) {
          void this.flush();
          this.update({ status: "live" });
        }
      },
      (err) => this.update({ status: "error", error: err.message }),
    );
  }

  /**
   * The GM chose to edit here although a GM screen may be running the game: remove its session, so
   * that screen saves and stops (src/net/host.ts), and phones and the board wait for the GM. Then read
   * the table, after giving that screen a moment to save.
   */
  async closeLiveAndEdit() {
    if (this.snapshot.status !== "ask") return;
    this.update({ status: "loading" });
    try {
      await deleteDoc(this.sessionRef());
      await new Promise((r) => setTimeout(r, CLOSE_LIVE_WAIT_MS));
      await this.load();
    } catch (err) {
      this.update({ status: "error", error: (err as Error).message });
    }
  }

  /** Applies a map edit. Throws ActionError if not allowed. */
  act(action: TableAction): boolean {
    if (!this.table || this.snapshot.status !== "editing") throw new Error("The maps aren't open for editing here.");
    const changed = applyAction(this.table, action, this.me, { loadout: () => undefined });
    if (changed) {
      this.dirty = true;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => void this.flush(), MAP_EDITOR_SAVE_DELAY_MS);
      this.update({ table: structuredClone(tableForGm(this.table)), saving: true });
    }
    return changed;
  }

  /** Saves pending edits now: only the parts of the table that changed. */
  async flush() {
    clearTimeout(this.saveTimer);
    if (!this.dirty || !this.table) return;
    this.dirty = false;
    const changes = tableChanges(this.table, this.saved);
    if (!hasChanges(changes)) return this.update({ saving: false });
    const ref = doc(db, "games", this.gameId, "table", "state");
    try {
      if (this.exists) {
        const fields: Record<string, unknown> = { ...changes.set };
        for (const key of changes.removed) fields[key] = deleteField();
        await updateDoc(ref, fields);
      } else {
        await setDoc(ref, this.table);
        this.exists = true;
      }
      this.saved = changes.next;
      if (!this.dirty) this.update({ saving: false });
    } catch (err) {
      this.dirty = true;
      console.error("Couldn't save the map edits", err);
      this.update({ error: (err as Error).message });
    }
  }

  /** Saves and stops listening. */
  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.unsubSession?.();
    await this.flush();
  }

  private async load() {
    this.update({ status: "loading" });
    try {
      const snap = await getDoc(doc(db, "games", this.gameId, "table", "state"));
      if (this.stopped) return;
      this.exists = snap.exists();
      this.table = upgradeTable((snap.data() as TableState | undefined) ?? newTable());
      if (this.table.sceneLast) delete this.table.sceneLast.canUndo;
      // Compared against what's stored, so the upgrade's filled-in defaults aren't written back unless edited.
      this.saved = this.exists ? savedParts(snap.data() as TableState) : {};
      this.update({ status: "editing", table: structuredClone(tableForGm(this.table)) });
    } catch (err) {
      this.update({ status: "error", error: (err as Error).message });
    }
  }

  private sessionRef() {
    return doc(db, "games", this.gameId, "session", "host");
  }

  private update(patch: Partial<MapEditorSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn(this.snapshot));
  }
}
