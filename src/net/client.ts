import { NOT_MEMBER } from "../../shared/usability.ts";
// A board or phone connecting to the table hosted in the GM's browser.
// Finds the host through Firestore once, then talks to it directly over WebRTC.
import { collection, deleteDoc, doc, onSnapshot, setDoc, type DocumentReference } from "firebase/firestore";
import type { HostMessage, PeerMessage, PlayerPopup, SessionDoc, SignalDoc, TableAction, TableState, View } from "../../shared/types.ts";
import { db } from "../firebase.ts";
import type { CombatReplay } from "../../shared/replay.ts";
import { gathered, newPeerConnection, prepareRelay, relayReady, SIGNAL_TTL_MS, webrtcAvailable } from "./rtc.ts";
import { relayOnlyTry, retryDelayMs, retryMessage, WEBRTC_OFF_MESSAGE } from "../../shared/reconnect.ts";
import { PartJoiner } from "../../shared/chunks.ts";
import { tableForGm } from "../../shared/secrets.ts";
import { cleanEmote, EMOTE_MS, liveEmotes, type Emote } from "../../shared/emotes.ts";
import { cleanPing, livePings, PING_MS, type Ping } from "../../shared/pings.ts";
import type { HandDie } from "../../shared/handDice.ts";

export interface ClientSnapshot {
  /**
   * waiting: no GM screen is open. connecting: reaching the GM's screen.
   * unreachable: the GM screen didn't answer (retrying). closed: the host turned this device away.
   */
  status: "waiting" | "connecting" | "connected" | "unreachable" | "closed";
  message?: string;
  table?: TableState;
  online: string[];
  notes?: Record<string, string>;
  /** The GM's popups for this player that they haven't closed (phones only). */
  popups?: PlayerPopup[];
  /** The host's clock minus this device's, in ms, so timers count down alike everywhere (shared/clocks.ts). */
  hostOffset?: number;
  /** A GM screen that joined the table: what Undo would take back, if anything. */
  undo?: string;
  /** The board: the last replay the GM asked for (shared/replay.ts), kept until another comes. */
  replay?: { id: string; replay: CombatReplay };
  /**
   * A GM screen: the host's own copy of the table (log secrets still marked), kept so a standby can
   * take over hosting with it (shared/standby.ts). `table` is the same with the log revealed.
   */
  raw?: TableState;
  /** Map pings showing right now (shared/pings.ts), with `at` on this device's clock. */
  pings?: Ping[];
  /** Emotes floating over tokens right now (shared/emotes.ts), with `at` on this device's clock. */
  emotes?: Emote[];
  /** The session document's host right now (undefined while no GM screen is hosting). */
  hostSession?: string;
  /** The host this device was last connected to, and when it lost it (while not connected). */
  lastConnected?: string;
  lostAt?: number;
}

/** A try gives up after this long: gathering addresses on both sides can take up to 10 s each on a slow VPN (shared/turn.ts). */
const CONNECT_TIMEOUT_MS = 25_000;

interface Attempt {
  sessionId: string;
  pc: RTCPeerConnection;
  channel: RTCDataChannel;
  signalRef?: DocumentReference;
  cleanup: (() => void)[];
}

export class Client {
  private session?: SessionDoc;
  private attempt?: Attempt;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private nextId = 1;
  private pending = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
  private snapshot: ClientSnapshot = { status: "connecting", online: [] };
  private listeners = new Set<(s: ClientSnapshot) => void>();
  private unsubSession?: () => void;
  /** Failed tries in a row: each waits longer before the next (shared/reconnect.ts). */
  private failures = 0;
  /** A retry is due but the page is hidden: it runs when the page is shown again. */
  private retryWhenShown = false;
  private onShown = () => {
    if (document.visibilityState === "visible" && this.retryWhenShown) this.retryNow();
  };
  private onOnline = () => {
    if (this.snapshot.status === "unreachable") this.retryNow();
  };

  constructor(
    private gameId: string,
    private uid: string,
    private view: View,
  ) {}

  subscribe(fn: (s: ClientSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  start() {
    document.addEventListener("visibilitychange", this.onShown);
    window.addEventListener("online", this.onOnline);
    // Reconnect whenever the GM opens (or reopens) their screen.
    this.unsubSession = onSnapshot(
      doc(db, "games", this.gameId, "session", "host"),
      (snap) => {
        const session = snap.data() as SessionDoc | undefined;
        this.session = session;
        if (session?.sessionId !== this.snapshot.hostSession) this.update({ hostSession: session?.sessionId });
        if (!session) {
          this.closeAttempt();
          if (this.snapshot.status !== "closed") this.update({ status: "waiting", message: undefined });
        } else if (session.sessionId !== this.attempt?.sessionId && this.snapshot.status !== "closed") {
          // A new GM screen: start over quickly.
          this.failures = 0;
          this.connect();
        }
      },
      (err) => this.update({ status: "closed", message: err.code === "permission-denied" ? NOT_MEMBER : err.message }),
    );
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    document.removeEventListener("visibilitychange", this.onShown);
    window.removeEventListener("online", this.onOnline);
    this.unsubSession?.();
    this.closeAttempt();
  }

  /** Tries the GM's screen again now (the Try now button, the page shown again, the network back). */
  retryNow() {
    if (this.stopped || !this.session || this.snapshot.status === "closed" || this.snapshot.status === "connected") return;
    this.failures = 0;
    this.retryWhenShown = false;
    this.connect();
  }

  /** Sends an action to the host. Resolves when applied; rejects with the host's reason if refused. */
  act(action: TableAction): Promise<void> {
    return this.request((id) => ({ t: "act", id, action }));
  }

  /** Floats an emote over a token (shared/emotes.ts). Dropped when not connected. */
  emote(tokenId: string, emote: string) {
    this.post({ t: "emote", tokenId, emote });
  }

  /** Pings the map (shared/pings.ts): x and y in tiles on the map on the table. Dropped when not connected. */
  ping(x: number, y: number) {
    this.post({ t: "ping", x, y });
  }

  /** Dice rolled by hand for this player's character (shared/handDice.ts), sent just before the action that rolls them. */
  sendDice(tokenId: string, dice: HandDie[]) {
    if (dice.length) this.post({ t: "dice", tokenId, dice });
  }

  private post(msg: PeerMessage) {
    const channel = this.attempt?.channel;
    if (channel?.readyState === "open") channel.send(JSON.stringify(msg));
  }

  private pingTimer?: ReturnType<typeof setTimeout>;
  private emoteTimer?: ReturnType<typeof setTimeout>;

  /** A GM screen that joined the table: takes back the last GM action on the host. */
  undo(): Promise<void> {
    return this.request((id) => ({ t: "undo", id }));
  }

  // ---- internals ----

  private request(msg: (id: number) => PeerMessage): Promise<void> {
    const channel = this.attempt?.channel;
    if (!channel || channel.readyState !== "open") return Promise.reject(new Error("Not connected to the GM."));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      channel.send(JSON.stringify(msg(id)));
    });
  }

  private update(patch: Partial<ClientSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  /** Counts connect() calls, so one that waited for relay credentials gives way to a newer one. */
  private connectRun = 0;

  private async connect() {
    const session = this.session;
    if (!session || this.stopped) return;
    clearTimeout(this.retryTimer);
    this.retryWhenShown = false;
    this.closeAttempt();
    this.update({ status: "connecting", message: undefined });

    // Relay credentials first (usually already saved; a few seconds at most), then the connection.
    const run = ++this.connectRun;
    await prepareRelay();
    if (run !== this.connectRun || this.session !== session || this.stopped) return;
    // WebRTC turned off (a VPN extension, a privacy add-on or setting): say so instead of trying forever.
    let pc: RTCPeerConnection;
    let channel: RTCDataChannel;
    try {
      if (!webrtcAvailable()) throw new Error("No RTCPeerConnection");
      pc = newPeerConnection({ relayOnly: relayOnlyTry(this.failures, relayReady()) });
      channel = pc.createDataChannel("table", { ordered: true });
    } catch (err) {
      console.warn("WebRTC isn't available", err);
      this.update({ status: "closed", message: WEBRTC_OFF_MESSAGE });
      return;
    }
    const attempt: Attempt = { sessionId: session.sessionId, pc, channel, cleanup: [] };
    this.attempt = attempt;
    const current = () => this.attempt === attempt && !this.stopped;
    const fail = () => {
      if (!current()) return;
      this.markLost();
      this.closeAttempt();
      // Wait longer after each failure, and not at all while nobody can see the page.
      const delay = retryDelayMs(++this.failures);
      this.update({ status: "unreachable", message: retryMessage(delay) });
      this.retryTimer = setTimeout(() => {
        if (document.visibilityState === "hidden") this.retryWhenShown = true;
        else this.connect();
      }, delay);
    };

    const timeout = setTimeout(fail, CONNECT_TIMEOUT_MS);
    attempt.cleanup.push(() => clearTimeout(timeout));

    channel.onopen = () => {
      if (!current()) return;
      clearTimeout(timeout);
      if (attempt.signalRef) deleteDoc(attempt.signalRef).catch(() => {});
      // A GM screen asks for the host's own copy, so it could take over hosting (shared/standby.ts).
      channel.send(JSON.stringify({ t: "hello", view: this.view, ...(this.view === "gm" ? { raw: true } : {}) } satisfies PeerMessage));
    };
    channel.onclose = fail;
    // Ignore anything still arriving from an older connection, e.g. the previous host's goodbye.
    const parts = new PartJoiner();
    channel.onmessage = (e) => {
      if (!current()) return;
      const text = parts.take(String(e.data));
      if (text !== undefined) this.onMessage(JSON.parse(text) as HostMessage);
    };
    pc.onconnectionstatechange = () => pc.connectionState === "failed" && fail();

    try {
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (!current()) return;
      const ref = doc(collection(db, "games", this.gameId, "signals"));
      attempt.signalRef = ref;
      const signal: SignalDoc = {
        uid: this.uid,
        sessionId: session.sessionId,
        offer: pc.localDescription!.sdp,
        createdAt: Date.now(),
        expireAt: new Date(Date.now() + SIGNAL_TTL_MS),
      };
      await setDoc(ref, signal);
      attempt.cleanup.push(
        onSnapshot(ref, async (snap) => {
          const answer = (snap.data() as SignalDoc | undefined)?.answer;
          if (answer && current() && !pc.remoteDescription) {
            await pc.setRemoteDescription({ type: "answer", sdp: answer }).catch(fail);
          }
        }),
      );
    } catch (err) {
      console.warn("Connection attempt failed", err);
      fail();
    }
  }

  private onMessage(msg: HostMessage) {
    if (msg.t === "state") {
      this.failures = 0;
      // A GM screen reveals the log itself (the host sends it marked when asked; an older host sends it revealed).
      const gm = this.view === "gm";
      this.update({
        status: "connected",
        message: undefined,
        table: gm ? tableForGm(msg.table) : msg.table,
        raw: gm ? msg.table : undefined,
        lastConnected: this.attempt?.sessionId,
        lostAt: undefined,
        online: msg.online,
        notes: msg.notes,
        popups: msg.popups,
        undo: msg.undo,
        ...(msg.replay ? { replay: msg.replay } : {}),
        ...(typeof msg.now === "number" ? { hostOffset: msg.now - Date.now() } : {}),
      });
    } else if (msg.t === "emote") {
      const emote = cleanEmote(msg.emote);
      if (!emote) return;
      const now = Date.now();
      this.update({ emotes: liveEmotes([...(this.snapshot.emotes ?? []), { ...emote, at: now }], now) });
      clearTimeout(this.emoteTimer);
      this.emoteTimer = setTimeout(() => this.update({ emotes: liveEmotes(this.snapshot.emotes ?? [], Date.now()) }), EMOTE_MS + 50);
    } else if (msg.t === "ping") {
      const ping = cleanPing(msg.ping);
      if (!ping) return;
      // Shown for PING_MS from when it got here, whatever this device's clock says.
      const now = Date.now();
      this.update({ pings: livePings([...(this.snapshot.pings ?? []), { ...ping, at: now }], now) });
      clearTimeout(this.pingTimer);
      this.pingTimer = setTimeout(() => this.update({ pings: livePings(this.snapshot.pings ?? [], Date.now()) }), PING_MS + 50);
    } else if (msg.t === "ack") {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(msg.error));
      else p?.resolve();
    } else if (msg.t === "bye") {
      // A refusal (wrong screen) is final; a closed table waits for the GM to reopen.
      const final = !msg.reason.startsWith("The GM closed") && !msg.reason.startsWith("Hosting moved");
      this.markLost();
      this.closeAttempt();
      this.update(final ? { status: "closed", message: msg.reason } : { status: "waiting", message: msg.reason });
    }
  }

  /** Notes when a connected device lost its host (shared/standby.ts counts from then). */
  private markLost() {
    if (this.snapshot.status === "connected" && this.snapshot.lostAt === undefined) this.update({ lostAt: Date.now() });
  }

  private closeAttempt() {
    const a = this.attempt;
    if (!a) return;
    this.attempt = undefined;
    a.cleanup.forEach((c) => c());
    a.channel.onclose = null;
    a.channel.onmessage = null;
    a.pc.close();
    if (a.signalRef) deleteDoc(a.signalRef).catch(() => {});
    for (const p of this.pending.values()) p.reject(new Error("Disconnected from the GM."));
    this.pending.clear();
  }
}
