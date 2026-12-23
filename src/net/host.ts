import { partyStashOn } from "../../shared/stash.ts";
import { proficiencyRanksOn } from "../../shared/proficiencies.ts";
// The live table, hosted in the GM's browser. Phones and the board connect straight to it
// over WebRTC data channels, so gameplay never calls a Cloud Function or writes Firestore
// per action. Firestore is used only to hand over connection details and to autosave.
import { planTurn, simulatedOdds, type Behavior, type PlanOptions, type SimOdds, type TurnPlan } from "../../shared/autopilot.ts";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentChange,
  type DocumentData,
} from "firebase/firestore";
import type { Character, ItemTemplate } from "../../shared/character.ts";
import {
  ActionError,
  applyAction,
  newId,
  newTable,
  seatPlayer,
  type Actor,
  type EngineContext,
  type Loadout,
  type SeatProfile,
} from "../../shared/engine.ts";
import { cleanEffect, type EffectDef } from "../../shared/effects.ts";
import { playerView } from "../../shared/maps.ts";
import { popupsFor } from "../../shared/popups.ts";
import { equipmentBreaksOn } from "../../shared/recipe.ts";
import { tableForGm, tableForPlayers } from "../../shared/secrets.ts";
import { MAX_ROLL_DEPTH, rollLines, rollOn, type RollTable } from "../../shared/randomTables.ts";
import { sharedWithPlayer, type LibraryEntry } from "../../shared/library.ts";
import { ReplayRecorder, type CombatReplay } from "../../shared/replay.ts";
import { watcherAllowed } from "../../shared/watch.ts";
import { playersCanRollTables, playersCanSeeCalendar, playersCanSeeDifficulty, playersCanHearMusic, effectsClearAfterCombat, endOfCombatRecoveryOn, knockOutRulesOn, playersCanStoryRoll, rangedPagesUseAmmo, weaponPropertiesOn, ammoSwitchedFromInventory, lineOfSightOn, wallsBlockMovementOn, playersUseMapOn, spectatorLinkOn, lightingOn, rememberExploredOn, reviveWithMedicineOn, nonLethalBlowsOn, forceDamageOn, roundOrderOn, massAttackWeaponRangeOn } from "../../shared/types.ts";
import { rememberSeen } from "../../shared/lighting.ts";
import { gameStatFormulas } from "../../shared/formulas.ts";
import { clearLog, logClearedAt, logClearRequested } from "../../shared/clearLog.ts";
import { sessionLog, startNewLog } from "../../shared/core.ts";
import type { TableParts } from "../../shared/packages.ts";
import { autosaveWrites, loadedNotes, saveDelay, type LastSaved } from "../../shared/autosave.ts";
import { upgradeTable } from "../../shared/mapEditor.ts";
import { linkInventory, maxResources, migratedSecondary, useItemIn } from "../../shared/ruleset.ts";
import { characterLoadout, type PlanData } from "../../shared/plannerData.ts";
import type {
  GameDoc,
  GmNotes,
  HostMessage,
  PeerMessage,
  SessionDoc,
  SignalDoc,
  PageSource,
  TableAction,
  TableState,
  GmPopup,
  View,
} from "../../shared/types.ts";
import { db } from "../firebase.ts";
import { rememberHosted } from "./takeover.ts";
import { undoable, undoLabel, UndoStack } from "../../shared/usability.ts";
import { gathered, newPeerConnection, prepareRelay, SIGNAL_MAX_AGE_MS, webrtcAvailable } from "./rtc.ts";
import { HOST_WEBRTC_OFF, noteConnected, noteMiss, OPEN_TIMEOUT_MS, troubled, type Trouble } from "../../shared/connectionTrouble.ts";
import { libraryCollection, type HideableLibrary } from "../../shared/hiddenLibrary.ts";
import { splitMessage } from "../../shared/chunks.ts";
import { emoteAllowed, EMOTE_MS, liveEmotes, makeEmote, type Emote } from "../../shared/emotes.ts";
import { livePings, makePing, pingAllowed, PING_MS, type Ping } from "../../shared/pings.ts";
import { cleanHandDice, HandDice, handRollLine } from "../../shared/handDice.ts";
import { log } from "../../shared/core.ts";

export interface HostSnapshot {
  /** closed: the GM closed this table from the Map editor (its session was removed); it saved first. */
  status: "starting" | "hosting" | "replaced" | "closed" | "error";
  error?: string;
  table?: TableState;
  notes: Record<string, string>;
  /** User ids connected right now, host included. */
  online: string[];
  /** What Undo would take back (the GM's last table action), if anything. */
  undo?: string;
  /** The last combat this tab saw, ready to play on the board (shared/replay.ts): how long it was. */
  replay?: { clashes: number; rounds: number };
  /** Map pings showing right now (shared/pings.ts), with `at` on this tab's clock. */
  pings?: Ping[];
  /** Emotes floating over tokens right now (shared/emotes.ts), with `at` on this tab's clock. */
  emotes?: Emote[];
  /** Who keeps failing to connect, by name (shared/connectionTrouble.ts). */
  trouble?: string[];
  /** A connection warning for the GM: this browser has WebRTC turned off. */
  connectionWarning?: string;
}

interface Peer {
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  actor: Actor;
  view?: View;
  /** A spectator from the watch link (shared/watch.ts): sees the board, does nothing. */
  spectator?: boolean;
  /** A GM screen that asked for the host's own copy of the table (shared/standby.ts). */
  raw?: boolean;
  /** Turned away on purpose (wrong screen): not a connection problem. */
  refused?: boolean;
}

/** A standby GM screen taking over (shared/standby.ts): the session it claimed and the table it kept. */
export interface HostSeed {
  sessionId: string;
  table?: TableState;
  notes?: Record<string, string>;
}

export class Host {
  private sessionId: string;
  private table?: TableState;
  private notes: Record<string, string> = {};
  /** Characters by owner, kept live so tokens follow edits to a character sheet. */
  private characters = new Map<string, Character>();
  private library: Record<string, ItemTemplate> | undefined;
  /** The game's automated effects (the built-in ones aren't stored). */
  private effects: Record<string, EffectDef> = {};
  private peers = new Set<Peer>();
  private handled = new Set<string>();
  private unsubs: (() => void)[] = [];
  private saveTimer?: ReturnType<typeof setTimeout>;
  /** When the last autosave was written (shared/autosave.ts saveDelay). */
  private lastSaveAt?: number;
  private dirty = false;
  /** The combat flag and notes as last saved, so autosave skips them when unchanged. */
  private lastSaved: LastSaved = {};
  private stopped = false;
  private partSeq = 0;
  private snapshot: HostSnapshot = { status: "starting", notes: {}, online: [] };
  /** Devices that keep failing to connect (shared/connectionTrouble.ts). */
  private trouble = new Map<string, Trouble>();
  private listeners = new Set<(s: HostSnapshot) => void>();
  /** The last Clear log stamp this host acted on (the saved table it loads is already cleared). */
  private logClearSeen: number;
  /** Imports already merged (their inbox documents are being deleted). */
  private handledImports = new Set<string>();
  /** Players who opened their table view since the session started (in this tab), for the recap. */
  private seen = new Set<string>();
  /** Random tables read for players' rolls, briefly, so a run of rolls reads each table once. */
  private undos = new UndoStack<{ table: TableState; notes: Record<string, string> }>(10);
  private tableCache = new Map<string, { at: number; entry?: LibraryEntry }>();
  /** When each person last pinged the map (shared/pings.ts), so quick repeats are dropped. */
  private lastPing = new Map<string, number>();
  private pingTimer?: ReturnType<typeof setTimeout>;
  /** When each person last sent an emote (shared/emotes.ts). */
  private lastEmote = new Map<string, number>();
  private emoteTimer?: ReturnType<typeof setTimeout>;
  /** Dice players rolled by hand (shared/handDice.ts), in this tab's memory only. */
  private handDice = new HandDice();
  /** Faces rolled by hand during the action being applied, for the log's mark. */
  private handUsed: { tokenId: string; face: number }[] = [];

  constructor(
    private gameId: string,
    private me: Actor,
    private game: GameDoc,
    private seed?: HostSeed,
  ) {
    this.sessionId = seed?.sessionId ?? newId();
    this.logClearSeen = logClearedAt(game);
  }

  /** Keeps the member list current, e.g. when someone joins mid-session. */
  setGame(game: GameDoc) {
    this.game = game;
    // Hang up on anyone the GM removed from the game, or whose role changed (a co-GM appointed or stepping down).
    for (const peer of this.peers) {
      if (peer.spectator) {
        if (!spectatorLinkOn(game)) this.refuse(peer, "The GM turned the watch link off.");
        continue;
      }
      const member = game.members[peer.actor.uid];
      if (!member) this.refuse(peer, "The GM removed you from this game.");
      else if (member.role !== peer.actor.role) {
        this.refuse(peer, member.role === "gm" ? "You're now a GM of this game. Reload to open the GM screen." : "You're no longer a GM of this game. Reload to play.");
      }
    }
    // The GM may have changed the stat formulas: seated players' max Resources follow.
    this.syncSeatedPlayers();
    // The GM cleared the log from game settings: empty the live one too, or autosave would bring it back.
    if (logClearRequested(this.logClearSeen, game)) {
      this.logClearSeen = logClearedAt(game);
      if (this.table && clearLog(this.table)) {
        this.changed();
        this.publish();
      }
    }
  }

  subscribe(fn: (s: HostSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  async start() {
    try {
      const seeded = this.seed?.table;
      if (seeded) {
        // A standby taking over: the table it kept from the host it lost is newer than any autosave.
        this.table = upgradeTable(structuredClone(seeded));
        this.notes = { ...(this.seed?.notes ?? {}) };
      } else {
        const [tableSnap, notesSnap] = await Promise.all([
          getDoc(doc(db, "games", this.gameId, "table", "state")),
          getDoc(doc(db, "games", this.gameId, "gm", "notes")),
        ]);
        if (this.stopped) return;
        this.table = upgradeTable((tableSnap.data() as TableState | undefined) ?? newTable());
        this.notes = (notesSnap.data() as GmNotes | undefined)?.tokens ?? {};
        if (notesSnap.exists()) this.lastSaved = loadedNotes(this.notes);
      }
      // A scene's undo lives in the last host's memory only (shared/scenes.ts).
      if (this.table.sceneLast) delete this.table.sceneLast.canUndo;

      // Relay credentials, ready before the first device asks to connect (src/net/rtc.ts).
      void prepareRelay();
      // The GM's item library: inventories take their items' details from it. The effect library:
      // automated Effects and Passives, checked again here since players can write them. Each comes
      // in two parts, what players see and what the GM hid from them (shared/hiddenLibrary.ts).
      const both = <T,>(kind: HideableLibrary, clean: (d: DocumentData) => T, set: (all: Record<string, T>) => void) => {
        const parts: Record<string, T>[] = [{}, {}];
        [false, true].forEach((hidden, i) =>
          this.unsubs.push(
            onSnapshot(
              collection(db, "games", this.gameId, libraryCollection(kind, hidden)),
              (snap) => {
                parts[i] = Object.fromEntries(snap.docs.map((d) => [d.id, clean(d.data())]));
                set({ ...parts[0], ...parts[1] });
              },
              () => {},
            ),
          ),
        );
      };
      both("items", (d) => d as ItemTemplate, (all) => (this.library = all));
      both("effects", (d) => cleanEffect(d), (all) => (this.effects = all));
      // Load characters before anyone sits down, then follow edits to them.
      await new Promise<void>((resolve) => {
        this.unsubs.push(
          onSnapshot(
            collection(db, "games", this.gameId, "characters"),
            (snap) => {
              this.characters = new Map(
                snap.docs.map((d) => {
                  const c = d.data() as Character;
                  // The 5 December rulebook named the Secondary Stats: move points from the retired ones (once per sheet).
                  const secondary = migratedSecondary(c.secondary);
                  if (!secondary) return [d.id, c];
                  void updateDoc(d.ref, { secondary }).catch(() => undefined);
                  return [d.id, { ...c, secondary }];
                }),
              );
              this.syncSeatedPlayers();
              resolve();
            },
            () => resolve(),
          ),
        );
      });
      if (this.stopped) return;

      // Announce this tab as the host. Opening the GM screen elsewhere takes over. A standby already
      // claimed the session document in its takeover transaction.
      if (!this.seed) {
        const session: SessionDoc = { sessionId: this.sessionId, hostUid: this.me.uid, startedAt: Date.now() };
        await setDoc(this.sessionRef(), session);
      }
      // Remembered in this tab, so reloading it doesn't ask "take over?" about itself (src/net/takeover.ts).
      rememberHosted(this.gameId, this.sessionId);
      if (this.stopped) return;
      this.unsubs.push(
        onSnapshot(this.sessionRef(), (snap) => {
          const s = snap.data() as SessionDoc | undefined;
          if (this.stopped || snap.metadata.hasPendingWrites) return;
          if (s && s.sessionId !== this.sessionId) {
            this.shutdown("Hosting moved to another GM screen.");
            this.update({ status: "replaced" });
          } else if (!s) {
            // The GM chose to edit maps in the standalone Map editor (shared/mapEditor.ts), which
            // removes the session: save once, so the editor reads the latest table, then stop.
            this.stopped = true;
            void this.flush().finally(() => {
              this.shutdown("The GM closed the table.");
              this.update({ status: "closed" });
            });
          }
        }),
        onSnapshot(
          query(collection(db, "games", this.gameId, "signals"), where("sessionId", "==", this.sessionId)),
          (snap) => snap.docChanges().forEach((c) => this.onSignal(c)),
          (err) => this.update({ status: "error", error: err.message }),
        ),
      );
      // Maps, scenes and playlists from an imported package (shared/packages.ts), merged in once each.
      this.unsubs.push(
        onSnapshot(
          collection(db, "games", this.gameId, "inbox"),
          (snap) =>
            snap.docChanges().forEach((c) => {
              if (c.type !== "added" || this.handledImports.has(c.doc.id)) return;
              this.handledImports.add(c.doc.id);
              const d = c.doc.data() as { parts?: TableParts; from?: string };
              try {
                this.apply({ type: "importTableParts", parts: d.parts ?? {}, from: d.from }, this.me);
              } catch (err) {
                console.error("Couldn't merge an import", err);
              }
              // Saved into the table first, so closing the tab now can't lose it.
              void this.flush().then(() => deleteDoc(c.doc.ref)).catch(() => {});
            }),
          () => {},
        ),
      );
      this.update({ status: "hosting", ...(webrtcAvailable() ? {} : { connectionWarning: HOST_WEBRTC_OFF }) });
      // What the standby kept may be newer than the last autosave: save it soon.
      if (seeded) this.changed();
      this.publish();
    } catch (err) {
      this.update({ status: "error", error: (err as Error).message });
    }
  }

  /**
   * Combat replay (shared/replay.ts): every resolution of the combat running now, in this tab's memory
   * only. Nothing is saved, so it's gone on reload.
   */
  private recorder = new ReplayRecorder();
  /** The last finished combat's replay, and the one the board was last asked to play. */
  private lastReplay?: CombatReplay;
  private replayToSend?: { id: string; replay: CombatReplay };

  /** Plays the last combat on every open board. False when there's none. */
  playReplay(): boolean {
    if (!this.lastReplay) return false;
    this.replayToSend = { id: newId(), replay: this.lastReplay };
    this.publish();
    this.replayToSend = undefined;
    return true;
  }

  /**
   * The Enemy autopilot's suggested turn for the active GM character (shared/autopilot.ts), worked
   * out here, where the effect library and players' sheets are, on copies of the table. Changes nothing.
   */
  planTurn(tokenId: string, behavior: Behavior | undefined, opts: PlanOptions = {}): TurnPlan | undefined {
    if (!this.table) return undefined;
    return planTurn(this.table, tokenId, behavior, this.planCtx, { walls: wallsBlockMovementOn(this.game), lineOfSight: lineOfSightOn(this.game), ...opts });
  }

  /**
   * The odds of a Clash the GM is about to choose, from practice runs with the real rules on copies
   * of the table (shared/autopilot.ts simulatedOdds): every Effect, status and Passive counts.
   */
  simulatedOdds(meId: string, source: PageSource, cardId: string, targetId: string, targetDie: number): SimOdds | undefined {
    if (!this.table?.combat) return undefined;
    // Aimed for real already: the copy starts from before the aim.
    const table = { ...this.table, combat: { ...this.table.combat, aim: undefined } };
    return simulatedOdds(table, this.me, meId, source, cardId, targetId, targetDie, this.planCtx, 40);
  }

  /**
   * What the autopilot needs to plan away from this tab (a Web Worker, src/net/planner.ts): a copy of
   * the table, players' loadouts built from their sheets, the effect library and the settings the rules read.
   */
  planData(): { table: TableState; data: PlanData } | undefined {
    if (!this.table) return undefined;
    const loadouts: PlanData["loadouts"] = {};
    for (const t of Object.values(this.table.tokens)) {
      if (t.side !== "player") continue;
      const l = this.ctx.loadout(t.id);
      if (l) loadouts[t.id] = l;
    }
    // The fight only: the other maps, the log and so on stay here.
    const t = this.table;
    return {
      // Teams too: who fights whom (shared/teams.ts).
      table: { map: t.map, tokens: t.tokens, ...(t.combat ? { combat: t.combat } : {}), ...(t.teams ? { teams: t.teams } : {}), log: [] },
      data: {
        loadouts,
        effects: this.effects,
        flags: {
          knockOutRules: knockOutRulesOn(this.game),
          reviveWithMedicine: reviveWithMedicineOn(this.game),
          nonLethalBlows: nonLethalBlowsOn(this.game),
          forceDamage: forceDamageOn(this.game),
          roundOrder: roundOrderOn(this.game),
          wallsBlockMovement: wallsBlockMovementOn(this.game),
          lineOfSight: lineOfSightOn(this.game),
        },
      },
    };
  }

  /** Applies an action made on the GM screen itself. Throws ActionError if not allowed. */
  act(action: TableAction) {
    this.apply(action, this.me);
  }

  /** A ping from the GM screen itself (shared/pings.ts), in tiles on the map on the table. */
  ping(x: number, y: number) {
    this.pingAs(this.me, x, y);
  }

  /** Sends a ping to every screen (spectators too) and shows it here, unless it came too soon after this person's last. */
  private pingAs(actor: Actor, x: unknown, y: unknown) {
    const now = Date.now();
    if (this.stopped || !pingAllowed(this.lastPing.get(actor.uid), now)) return;
    const ping = makePing(this.table, actor, x, y, now, newId());
    if (!ping) return;
    this.lastPing.set(actor.uid, now);
    for (const peer of this.peers) if (peer.view) this.send(peer, { t: "ping", ping });
    this.update({ pings: livePings([...(this.snapshot.pings ?? []), ping], now) });
    // Take it off this screen when it's done.
    clearTimeout(this.pingTimer);
    this.pingTimer = setTimeout(() => this.update({ pings: livePings(this.snapshot.pings ?? [], Date.now()) }), PING_MS + 50);
  }

  /** An emote from the GM screen itself (shared/emotes.ts), over any token. */
  emote(tokenId: string, emote: string) {
    this.emoteAs(this.me, tokenId, emote);
  }

  /** Floats an emote over a token on every screen and here, unless it came too soon after this person's last. */
  private emoteAs(actor: Actor, tokenId: unknown, key: unknown) {
    const now = Date.now();
    if (this.stopped || !emoteAllowed(this.lastEmote.get(actor.uid), now)) return;
    const emote = makeEmote(this.table, actor, tokenId, key, now, newId());
    if (!emote) return;
    this.lastEmote.set(actor.uid, now);
    for (const peer of this.peers) if (peer.view) this.send(peer, { t: "emote", emote });
    this.update({ emotes: liveEmotes([...(this.snapshot.emotes ?? []), emote], now) });
    clearTimeout(this.emoteTimer);
    this.emoteTimer = setTimeout(() => this.update({ emotes: liveEmotes(this.snapshot.emotes ?? [], Date.now()) }), EMOTE_MS + 50);
  }

  /** A player's dice rolled by hand, for their own character only (shared/handDice.ts). */
  private takeHandDice(actor: Actor, tokenId: string, raw: unknown) {
    const token = this.table?.tokens[tokenId];
    if (!token || actor.role !== "player" || token.ownerId !== actor.uid) return;
    this.handDice.add(tokenId, cleanHandDice(raw));
  }

  /**
   * Takes back the last GM action, made on this screen or on a GM screen that joined the table.
   * False when there's nothing to undo.
   */
  undo(): boolean {
    const last = this.undos.pop();
    if (!last || this.stopped) return false;
    this.table = last.state.table;
    this.notes = last.state.notes;
    this.table.log = [...(this.table.log ?? []), `GM undid the last ${last.label}.`];
    this.update({ undo: this.undos.next });
    this.changed();
    this.publish();
    return true;
  }

  /**
   * This session so far, for ending it (shared/sessions.ts): every line logged (also ones older than
   * the 150 the table keeps, while this tab has hosted), the players who joined, and the GM's popups.
   */
  sessionSoFar(): { lines: string[]; attended: string[]; popups: GmPopup[] } {
    if (!this.table) return { lines: [], attended: [], popups: [] };
    const online = [...this.peers].filter((p) => p.view === "play").map((p) => p.actor.uid);
    return { lines: sessionLog(this.table), attended: [...new Set([...this.seen, ...online])], popups: this.table.popups ?? [] };
  }

  /** The GM ended the session and its log is saved: the next one starts with an empty log. */
  startNextSession() {
    this.seen.clear();
    if (this.table && startNewLog(this.table)) {
      this.changed();
      this.publish();
    }
  }

  /** Saves and stops hosting; connected devices see the table close. */
  async stop() {
    if (this.stopped) return;
    await this.flush();
    this.shutdown("The GM closed the table.");
    // Only clear the session if it's still ours (another tab may have taken over).
    const snap = await getDoc(this.sessionRef()).catch(() => undefined);
    if ((snap?.data() as SessionDoc | undefined)?.sessionId === this.sessionId) {
      await deleteDoc(this.sessionRef()).catch(() => {});
    }
  }

  /** Writes unsaved changes now. */
  async flush() {
    clearTimeout(this.saveTimer);
    if (!this.dirty || !this.table) return;
    this.dirty = false;
    // One batch: the table, plus the combat flag and notes only if they changed (shared/autosave.ts).
    const writes = autosaveWrites(this.table, this.notes, this.lastSaved);
    const batch = writeBatch(db);
    this.lastSaveAt = Date.now();
    batch.set(doc(db, "games", this.gameId, "table", "state"), this.table);
    // Players can't read the saved table (it holds what the GM hid), only whether combat is running.
    if (writes.status) batch.set(doc(db, "games", this.gameId, "table", "status"), writes.status);
    if (writes.notes) batch.set(doc(db, "games", this.gameId, "gm", "notes"), writes.notes);
    try {
      await batch.commit();
      this.lastSaved = writes.next;
    } catch (err) {
      this.dirty = true;
      console.error("Autosave failed", err);
    }
  }

  // ---- internals ----

  private sessionRef() {
    return doc(db, "games", this.gameId, "session", "host");
  }

  private shutdown(reason: string) {
    this.stopped = true;
    clearTimeout(this.saveTimer);
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    for (const peer of this.peers) {
      this.send(peer, { t: "bye", reason });
      peer.pc.close();
    }
    this.peers.clear();
  }

  private update(patch: Partial<HostSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  /** Tells the GM's screen who keeps failing to connect, when that changed. */
  private publishTrouble() {
    const names = troubled(this.trouble, Date.now());
    const was = this.snapshot.trouble ?? [];
    if (names.length !== was.length || names.some((n, i) => n !== was[i])) this.update({ trouble: names });
  }

  /** A device wrote a connection request: answer it and wait for its data channel. */
  private async onSignal(change: DocumentChange) {
    const id = change.doc.id;
    const signal = change.doc.data() as SignalDoc;
    if (change.type !== "added" || this.handled.has(id) || signal.answer) return;
    this.handled.add(id);
    const member = this.game.members[signal.uid];
    const spectator = !member && (await this.isSpectator(signal.uid));
    if ((!member && !spectator) || Date.now() - signal.createdAt > SIGNAL_MAX_AGE_MS) {
      deleteDoc(change.doc.ref).catch(() => {});
      return;
    }
    await prepareRelay();
    if (this.stopped) return;
    let pc: RTCPeerConnection;
    try {
      if (!webrtcAvailable()) throw new Error("No RTCPeerConnection");
      pc = newPeerConnection();
    } catch (err) {
      console.warn("WebRTC isn't available", err);
      if (!this.snapshot.connectionWarning) this.update({ connectionWarning: HOST_WEBRTC_OFF });
      return;
    }
    const peer: Peer = {
      pc,
      actor: member ? { uid: signal.uid, role: member.role, displayName: member.displayName } : { uid: signal.uid, role: "player", displayName: "Spectator" },
      ...(spectator ? { spectator: true } : {}),
    };
    this.peers.add(peer);
    // A connection that never opens means that device didn't get through (shared/connectionTrouble.ts).
    const openTimer = setTimeout(() => !peer.view && this.drop(peer), OPEN_TIMEOUT_MS);
    peer.pc.addEventListener("connectionstatechange", () => peer.pc.connectionState === "closed" && clearTimeout(openTimer));
    peer.pc.ondatachannel = (e) => this.attach(peer, e.channel);
    peer.pc.onconnectionstatechange = () => {
      if (peer.pc.connectionState === "failed" || peer.pc.connectionState === "closed") this.drop(peer);
    };
    try {
      await peer.pc.setRemoteDescription({ type: "offer", sdp: signal.offer });
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      await gathered(peer.pc);
      if (this.stopped) return;
      await updateDoc(change.doc.ref, { answer: peer.pc.localDescription!.sdp });
    } catch (err) {
      console.warn("Couldn't answer a connection request", err);
      this.drop(peer);
    }
  }

  /** Whether someone outside the game opened the current watch link (two small reads, only for strangers). */
  private async isSpectator(uid: string): Promise<boolean> {
    if (!spectatorLinkOn(this.game)) return false;
    try {
      const [mine, current] = await Promise.all([getDoc(doc(db, "games", this.gameId, "watchers", uid)), getDoc(doc(db, "games", this.gameId, "gm", "watch"))]);
      return watcherAllowed({ setting: spectatorLinkOn(this.game), currentCode: current.data()?.code, watcher: mine.data() });
    } catch {
      return false;
    }
  }

  private attach(peer: Peer, channel: RTCDataChannel) {
    peer.channel = channel;
    channel.onclose = () => this.drop(peer);
    channel.onmessage = (e) => {
      let msg: PeerMessage;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.t === "hello") this.onHello(peer, msg.view, msg.raw === true);
      // Spectators only watch (pings and dice aren't acked, so they're just dropped).
      else if (peer.spectator) {
        if (msg.t !== "ping" && msg.t !== "dice" && msg.t !== "emote") this.send(peer, { t: "ack", id: msg.id, error: "Spectators can only watch." });
      } else if (msg.t === "ping") {
        if (peer.view) this.pingAs(peer.actor, msg.x, msg.y);
      } else if (msg.t === "emote") {
        if (peer.view) this.emoteAs(peer.actor, msg.tokenId, msg.emote);
      } else if (msg.t === "dice") {
        if (peer.view === "play") this.takeHandDice(peer.actor, String(msg.tokenId ?? ""), msg.dice);
      }
      else if (msg.t === "undo" && peer.view === "gm") {
        // A GM screen that joined the table (multiple GM tabs): the shared undo.
        this.send(peer, this.undo() ? { t: "ack", id: msg.id } : { t: "ack", id: msg.id, error: "Nothing to undo." });
      } else if (msg.t === "act" && peer.view && msg.action?.type === "rollTable" && peer.actor.role !== "gm") {
        // A player's roll on a shared random table: the host reads the table and rolls for them.
        this.rollForPlayer(peer.actor, String(msg.action.entryId ?? "")).then(
          () => this.send(peer, { t: "ack", id: msg.id }),
          (err) => this.send(peer, { t: "ack", id: msg.id, error: err instanceof ActionError ? err.message : "Couldn't roll on that table." }),
        );
      } else if (msg.t === "act" && peer.view) {
        try {
          this.apply(msg.action, peer.actor);
          this.send(peer, { t: "ack", id: msg.id });
        } catch (err) {
          const error = err instanceof ActionError ? err.message : "Something went wrong.";
          this.send(peer, { t: "ack", id: msg.id, error });
        }
      }
    };
  }

  private onHello(peer: Peer, view: View, raw = false) {
    if (peer.spectator && view !== "board") return this.refuse(peer, "The watch link shows the board only.");
    if (view === "play" && peer.actor.role === "gm") {
      return this.refuse(peer, "You're the GM of this game. Use the GM screen.");
    }
    if (view === "gm" && peer.actor.role !== "gm") {
      return this.refuse(peer, "Only the game's GMs can open the GM screen.");
    }
    peer.view = view;
    peer.raw = view === "gm" && raw;
    noteConnected(this.trouble, peer.actor.uid);
    this.publishTrouble();
    if (peer.actor.role === "player") this.seen.add(peer.actor.uid);
    // A player's first visit gives them a token, built from their character if they have one.
    if (view === "play" && this.table && seatPlayer(this.table, peer.actor, this.profileOf(peer.actor.uid))) {
      this.changed();
    }
    this.publish();
  }

  /** A library entry, read at most once a minute (for players' rolls on random tables). */
  private async libraryEntry(id: string): Promise<LibraryEntry | undefined> {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return undefined;
    const hit = this.tableCache.get(id);
    if (hit && Date.now() - hit.at < 60_000) return hit.entry;
    const snap = await getDoc(doc(db, "games", this.gameId, "library", id));
    const entry = snap.exists() ? (snap.data() as LibraryEntry) : undefined;
    this.tableCache.set(id, { at: Date.now(), entry });
    return entry;
  }

  /**
   * Rolls on a random table for a player (Game setting "Players can roll on shared tables"): only a
   * table shared with them that the GM lets players roll on. Tables it leads to are read too, so
   * nested rolls work; the result goes in the log like the GM's rolls.
   */
  private async rollForPlayer(actor: Actor, entryId: string) {
    if (!playersCanRollTables(this.game)) throw new ActionError("Your GM hasn't turned on rolling on tables.");
    const entry = await this.libraryEntry(entryId);
    if (!entry || entry.kind !== "table" || !entry.rolls?.playersRoll || !sharedWithPlayer(entry, actor.uid)) throw new ActionError("You can't roll on that table.");
    const tables = new Map<string, { name: string; table: RollTable }>([[entryId, { name: entry.name, table: entry.rolls }]]);
    let level = [entryId];
    for (let depth = 1; depth < MAX_ROLL_DEPTH && level.length; depth++) {
      const next = [...new Set(level.flatMap((id) => tables.get(id)?.table.rows.map((r) => r.tableId ?? "") ?? []))].filter((id) => id && !tables.has(id));
      const found = await Promise.all(next.map((id) => this.libraryEntry(id)));
      next.forEach((id, i) => {
        const e = found[i];
        if (e?.kind === "table" && e.rolls) tables.set(id, { name: e.name, table: e.rolls });
      });
      level = next;
    }
    const result = rollOn((id) => tables.get(id), entryId);
    // A player only learns the name of an entry a result points to if it's shared with them.
    const entryName = (id: string) => {
      const e = this.tableCache.get(id)?.entry;
      return e && sharedWithPlayer(e, actor.uid) ? e.name : undefined;
    };
    const by = this.characters.get(actor.uid)?.name?.trim() || actor.displayName;
    if (!this.table) throw new ActionError("The table is still loading.");
    if (applyAction(this.table, { type: "tableRoll", lines: rollLines(result, entryName) }, this.me, { ...this.ctx, rollBy: by, rollUid: actor.uid })) {
      this.changed();
      this.publish();
    }
  }

  /** A player's character, with inventory details from the GM's item library. */
  private character(uid: string): Character | undefined {
    const c = this.characters.get(uid);
    return c ? linkInventory(c, this.library) : undefined;
  }

  private profileOf(uid: string): SeatProfile | undefined {
    const c = this.characters.get(uid);
    return c
      ? {
          name: c.name,
          max: maxResources(c, gameStatFormulas(this.game)),
          justice: c.primary.justice,
          resistances: c.armor?.resistances,
          staggerResistances: c.armor?.staggerResistances,
          portrait: c.portrait,
          looks: c.looks,
        }
      : undefined;
  }

  /** Lets combat read each player's decks from their character sheet. */
  /** The engine context for plans and odds: practice rolls never use dice rolled by hand. */
  private get planCtx(): EngineContext {
    return { ...this.ctx, roll: undefined };
  }

  private ctx: EngineContext = {
    // Dice a player rolled by hand (shared/handDice.ts); anything else rolls as usual.
    roll: (sides, ownerId, purpose, key) => {
      const face = this.handDice.take(ownerId, purpose, sides, key);
      if (face !== undefined) this.handUsed.push({ tokenId: ownerId, face });
      return face;
    },
    loadout: (tokenId: string): Loadout | undefined => {
      const ownerId = this.table?.tokens[tokenId]?.ownerId;
      const c = ownerId ? this.character(ownerId) : undefined;
      if (!c) return undefined;
      return characterLoadout(c, this.effects, { weaponProperties: weaponPropertiesOn(this.game), massAttackWeaponRange: massAttackWeaponRangeOn(this.game), equipmentBreaks: equipmentBreaksOn(this.game), proficiencyRanks: proficiencyRanksOn(this.game) });
    },
    effectDef: (id: string) => this.effects[id],
    clearEffectsAfterCombat: () => effectsClearAfterCombat(this.game),
    rangedAmmo: () => rangedPagesUseAmmo(this.game),
    ammoFromInventory: () => ammoSwitchedFromInventory(this.game),
    knockOutRules: () => knockOutRulesOn(this.game),
    reviveWithMedicine: () => reviveWithMedicineOn(this.game),
    nonLethalBlows: () => nonLethalBlowsOn(this.game),
    forceDamage: () => forceDamageOn(this.game),
    roundOrder: () => roundOrderOn(this.game),
    wallsBlockMovement: () => wallsBlockMovementOn(this.game),
    playersUseMap: () => playersUseMapOn(this.game),
    onClash: (fx) => this.table && this.recorder.record(this.table, fx),
    endOfCombatRecovery: () => endOfCombatRecoveryOn(this.game),
    playersStoryRoll: () => playersCanStoryRoll(this.game),
    partyStash: () => partyStashOn(this.game),
    // Popups that hand out or take items and Ahn read and save players' sheets here.
    sheets: {
      players: () => Object.entries(this.game.members).filter(([, m]) => m.role === "player").map(([uid]) => uid),
      sheet: (uid) => {
        const c = this.characters.get(uid);
        return c ? { ahn: c.ahn ?? 0, inventory: c.inventory, loadedAmmo: c.loadedAmmo, gear: { weapons: c.weapons ?? [], armor: c.armor ?? null } } : undefined;
      },
      item: (templateId) => {
        const t = this.library?.[templateId];
        return t && t.pending !== true ? t : undefined;
      },
      save: (uid, change) => {
        const c = this.characters.get(uid);
        if (!c) return;
        // Kept here right away, so a second deal before Firestore echoes the first sees the new sheet.
        this.characters.set(uid, {
          ...c,
          ...(change.ahn !== undefined ? { ahn: change.ahn } : {}),
          ...(change.items ? { inventory: { ...c.inventory, items: change.items } } : {}),
          ...(change.weapons ? { weapons: change.weapons } : {}),
          ...(change.armor !== undefined ? { armor: change.armor } : {}),
        });
        const fields: Record<string, unknown> = { updatedAt: Date.now() };
        if (change.ahn !== undefined) fields.ahn = change.ahn;
        if (change.items) fields["inventory.items"] = change.items;
        // Crafting (shared/crafting.ts): a made Weapon or Armor, or a repair.
        if (change.weapons) fields.weapons = change.weapons;
        if (change.armor !== undefined) fields.armor = change.armor;
        updateDoc(doc(db, "games", this.gameId, "characters", uid), fields).catch((err) => console.error("Couldn't save the reward", err));
      },
    },
    // A consumable Tool used in combat counts down on the player's character sheet.
    onToolUsed: (tokenId: string, itemId: string) => {
      const ownerId = this.table?.tokens[tokenId]?.ownerId;
      const c = ownerId ? this.character(ownerId) : undefined;
      if (!ownerId || !c?.inventory.items.some((i) => i.id === itemId && i.consumable)) return;
      // The saved copies get the library's current details too; they stay linked by templateId.
      const items = useItemIn(c.inventory.items, itemId);
      updateDoc(doc(db, "games", this.gameId, "characters", ownerId), { "inventory.items": items }).catch((err) =>
        console.error("Couldn't update the Tool's uses", err),
      );
    },
  };

  /** Brings every seated player's token in line with their character sheet. */
  private syncSeatedPlayers() {
    if (!this.table) return;
    let changed = false;
    for (const token of Object.values(this.table.tokens)) {
      const member = token.ownerId ? this.game.members[token.ownerId] : undefined;
      const profile = token.ownerId ? this.profileOf(token.ownerId) : undefined;
      if (member && profile) {
        changed = seatPlayer(this.table, { uid: token.ownerId!, role: member.role, displayName: member.displayName }, profile) || changed;
      }
    }
    if (changed) {
      this.changed();
      this.publish();
    }
  }

  /** Tells the device why, then hangs up once the message has had time to arrive. */
  private refuse(peer: Peer, reason: string) {
    peer.refused = true;
    this.send(peer, { t: "bye", reason });
    setTimeout(() => this.drop(peer), 1000);
  }

  private drop(peer: Peer) {
    if (!this.peers.delete(peer)) return;
    if (!peer.view && !peer.refused && !peer.spectator && !this.stopped) {
      noteMiss(this.trouble, peer.actor.uid, peer.actor.displayName, Date.now());
      this.publishTrouble();
    }
    peer.pc.close();
    this.publish();
  }

  private apply(action: TableAction, actor: Actor): boolean {
    if (!this.table) throw new ActionError("The table is still loading.");
    // Undo (usability 7A): the table as it was before each GM action, last 10, in this tab's memory
    // only. Any GM screen's action goes on it, from this one or one that joined the table.
    const gmSide = actor.role === "gm";
    const before = gmSide && undoable(action?.type) ? { table: structuredClone(this.table), notes: this.notes } : undefined;
    let changed: boolean;
    const hadCombat = !!this.table.combat;
    this.handUsed = [];
    if (action?.type === "setNote") {
      applyAction(this.table, action, actor, this.ctx); // permission check only
      this.notes = { ...this.notes, [action.tokenId]: String(action.note ?? "").slice(0, 2000) };
      changed = true;
    } else {
      try {
        changed = applyAction(this.table, action, actor, this.ctx);
      } finally {
        this.afterHandDice(actor);
      }
    }
    if (changed) {
      this.afterCombatChange(hadCombat);
      // "Remember explored areas": what the party sees now joins what they've seen (shared/lighting.ts).
      if (rememberExploredOn(this.game) && lineOfSightOn(this.game)) rememberSeen(this.table.map, Object.values(this.table.tokens), this.sight());
      if (before) {
        this.undos.push(undoLabel(action.type), before);
        this.update({ undo: this.undos.next });
      } else if (!gmSide && this.undos.size) {
        // A player changed the table: undoing to before it would take their action back too.
        this.undos.clear();
        this.update({ undo: undefined });
      }
      this.changed();
      this.publish();
    }
    return changed;
  }

  /**
   * After an action: the log marks what was rolled by hand, a player's unused Story Roll dice are
   * dropped, and so are Page dice whose Page isn't slotted any more, or all of them when the
   * combat ends (shared/handDice.ts).
   */
  private afterHandDice(actor: Actor) {
    const table = this.table;
    if (!table) return;
    const byToken = new Map<string, number[]>();
    for (const u of this.handUsed) byToken.set(u.tokenId, [...(byToken.get(u.tokenId) ?? []), u.face]);
    for (const [tokenId, faces] of byToken) log(table, handRollLine(table.tokens[tokenId]?.name ?? "Someone", faces));
    this.handUsed = [];
    if (actor.role === "player") for (const t of Object.values(table.tokens)) if (t.ownerId === actor.uid) this.handDice.clear(t.id, "story");
    const c = table.combat;
    if (!c) return this.handDice.clear();
    // A Page's dice wait while it's slotted (it may resolve next round); others are dropped.
    for (const tokenId of this.handDice.tokens()) {
      const keys = new Set(c.slots.filter((x) => x.ownerId === tokenId).flatMap((x) => (c.pages[x.pageId]?.dice ?? []).map((d) => d.id)));
      this.handDice.keepOnly(tokenId, keys);
    }
  }

  /** A combat starting clears the recorder; one ending makes the replay the board can play. */
  private afterCombatChange(hadCombat: boolean) {
    const has = !!this.table?.combat;
    if (!hadCombat && has) this.recorder.clear();
    if (hadCombat && !has && this.recorder.size) {
      const replay = this.recorder.build(this.table!, (t) => this.forPlayers(t, ""));
      this.recorder.clear();
      if (replay) {
        this.lastReplay = replay;
        this.update({ replay: { clashes: replay.clashes.length, rounds: replay.rounds } });
      }
    }
  }

  /** What hides the map from the party: Line of sight, Lighting and Remember explored areas. */
  private sight() {
    return { lineOfSight: lineOfSightOn(this.game), lighting: lightingOn(this.game), remember: rememberExploredOn(this.game) && lineOfSightOn(this.game) };
  }

  /** A table as players see it: the board's ("") or one player's phone. */
  private forPlayers(table: TableState, viewerId: string): TableState {
    return tableForPlayers(playerView(table, viewerId || undefined, this.sight()), { calendar: playersCanSeeCalendar(this.game), difficulty: playersCanSeeDifficulty(this.game), sound: !viewerId || playersCanHearMusic(this.game), viewer: viewerId || undefined });
  }

  /** Marks the table unsaved and schedules an autosave. */
  private changed() {
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), saveDelay(Date.now(), this.lastSaveAt));
  }

  /** Sends the current table to every device (GM-only notes go to GM devices only). */
  private publish() {
    if (!this.table || this.stopped) return;
    const online = [this.me.uid, ...[...this.peers].filter((p) => p.view && !p.spectator).map((p) => p.actor.uid)];
    const unique = [...new Set(online)];
    // Players see how many Pages are left in each draw pile, but not their order, and nothing the GM
    // hid: on the map, or on their characters' sheets (shared/secrets.ts). The board is a shared
    // screen, so it gets the same, even on the GM's account.
    // Under the fog, a player's phone still gets their own characters, so players' tables are made per
    // player ("" for the board, which gets none of them).
    const forPlayers = new Map<string, TableState>();
    const playersTable = (viewerId: string) => {
      let t = forPlayers.get(viewerId);
      if (!t) forPlayers.set(viewerId, (t = this.forPlayers(this.table!, viewerId)));
      return t;
    };
    let forGm: TableState | undefined;
    const now = Date.now();
    for (const peer of this.peers) {
      if (!peer.view) continue;
      const gm = peer.actor.role === "gm";
      const table = peer.raw ? this.table : gm && peer.view !== "board" ? (forGm ??= tableForGm(this.table)) : playersTable(peer.view === "board" ? "" : peer.actor.uid);
      this.send(peer, {
        t: "state",
        table,
        online: unique,
        notes: gm ? this.notes : undefined,
        // A phone gets only the GM's popups meant for its player.
        popups: peer.view === "play" && !gm ? popupsFor(this.table, peer.actor.uid) : undefined,
        now,
        undo: peer.view === "gm" ? this.undos.next : undefined,
        replay: peer.view === "board" ? this.replayToSend : undefined,
      });
    }
    // Hand the GM screen a fresh copy so React sees the change.
    this.update({ table: structuredClone(tableForGm(this.table)), notes: this.notes, online: unique });
  }

  private send(peer: Peer, msg: HostMessage) {
    const channel = peer.channel;
    if (channel?.readyState !== "open") return;
    // Long messages (a big campaign's GM copy) go in parts: browsers cap one message (shared/chunks.ts).
    for (const part of splitMessage(JSON.stringify(msg), ++this.partSeq)) channel.send(part);
  }
}
