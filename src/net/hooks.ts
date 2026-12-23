import { useEffect, useRef, useState } from "react";
import type { GameDoc, User, View } from "../../shared/types.ts";
import { Client, type ClientSnapshot } from "./client.ts";
import { Host, type HostSeed, type HostSnapshot } from "./host.ts";
import { connectionToast } from "../components/feedback/connectionToast.ts";
import { toast } from "../components/feedback/toastStore.ts";
import { isGameGm } from "../../shared/gms.ts";
import type { TableAction, TableState } from "../../shared/types.ts";

/** Hosts the game's live table in this tab while the GM screen is open. */
export function useHost(gameId: string, user: User | null | undefined, game: GameDoc | undefined, seed?: HostSeed) {
  const [snapshot, setSnapshot] = useState<HostSnapshot>({ status: "starting", notes: {}, online: [] });
  const hostRef = useRef<Host | null>(null);
  const isGm = isGameGm(game, user?.id);

  useEffect(() => {
    if (!isGm || !user || !game) return;
    const host = new Host(gameId, { uid: user.id, role: "gm", displayName: user.displayName }, game, seed);
    hostRef.current = host;
    const unsub = host.subscribe(setSnapshot);
    host.start();
    // Save before the tab goes away (closing, reloading, or a phone switching apps).
    const onHide = () => void host.flush();
    const onVisibility = () => document.visibilityState === "hidden" && onHide();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      unsub();
      host.stop();
      hostRef.current = null;
    };
    // Only restart hosting for a different game or user; member changes go through setGame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, user?.id, isGm]);

  useEffect(() => {
    if (game) hostRef.current?.setGame(game);
  }, [game]);

  return { snapshot, host: hostRef.current };
}

/** Connects this board or phone to the GM's hosted table. */
export function useClient(gameId: string, uid: string | undefined, view: View) {
  const [snapshot, setSnapshot] = useState<ClientSnapshot>({ status: "connecting", online: [] });
  const clientRef = useRef<Client | null>(null);

  useEffect(() => {
    if (!uid) return;
    const client = new Client(gameId, uid, view);
    clientRef.current = client;
    // A device that has been at the table says so when the connection drops or comes back.
    let prev: ClientSnapshot["status"] | null = null;
    let seated = false;
    const unsub = client.subscribe((s) => {
      if (prev && seated) {
        const t = connectionToast(prev, s.status);
        if (t) toast(t.text, t.kind);
      }
      if (s.status === "connected") seated = true;
      prev = s.status;
      setSnapshot(s);
    });
    client.start();
    return () => {
      unsub();
      client.stop();
      clientRef.current = null;
    };
  }, [gameId, uid, view]);

  return { snapshot, client: clientRef.current };
}

/** How this GM screen reaches the table: hosting it, or joined to another GM screen that does. */
export type GmMode = "host" | "join";

export interface GmTable {
  status: HostSnapshot["status"] | ClientSnapshot["status"];
  /** Why it isn't connected, or the hosting error. */
  message?: string;
  table?: TableState;
  notes: Record<string, string>;
  online: string[];
  /** What Undo would take back, if anything. */
  undo?: string;
  /** Joined: the host's clock minus this one's. */
  hostOffset?: number;
  /** Hosting only: the last combat this tab saw, ready to play on the board. */
  replay?: { clashes: number; rounds: number };
  /** Hosting only: the Host itself (ending a session needs it). */
  host: Host | null;
  /** Applies a GM action. Hosting, throws if not allowed; joined, reports a refusal through onError. */
  act: (action: TableAction, onError: (message: string) => void) => void;
  /** Takes back the last GM action. False when there was nothing to undo. */
  doUndo: () => boolean;
  /** Map pings showing now (shared/pings.ts). */
  pings?: import("../../shared/pings.ts").Ping[];
  /** Pings the map on the table, in tiles. */
  ping: (x: number, y: number) => void;
  /** Emotes floating over tokens now (shared/emotes.ts). */
  emotes?: import("../../shared/emotes.ts").Emote[];
  /** Floats an emote over a token. */
  emote: (tokenId: string, emote: string) => void;
  /** Hosting: who keeps failing to connect (shared/connectionTrouble.ts). */
  trouble?: string[];
  /** Hosting: a connection warning for the GM (WebRTC turned off in this browser). */
  connectionWarning?: string;
  /** Joined: what a standby needs to take over hosting (shared/standby.ts). */
  joined?: Pick<ClientSnapshot, "raw" | "hostSession" | "lastConnected" | "lostAt">;
}

/**
 * The GM screen's table (multiple GM tabs): the first GM screen hosts it; another one, on this
 * account or a co-GM's, can join it like the board does and gets the GM's full view. No extra reads
 * or writes beyond a board's connection.
 */
export function useGmTable(gameId: string, user: User | null | undefined, game: GameDoc | undefined, mode: GmMode | undefined, seed?: HostSeed): GmTable {
  const hosted = useHost(gameId, user, mode === "host" ? game : undefined, seed);
  const joined = useClient(gameId, mode === "join" ? user?.id : undefined, "gm");
  if (mode === "join") {
    const s = joined.snapshot;
    const client = joined.client;
    return {
      status: s.status,
      message: s.message,
      table: s.table,
      notes: s.notes ?? {},
      online: s.online,
      undo: s.undo,
      hostOffset: s.hostOffset,
      host: null,
      joined: { raw: s.raw, hostSession: s.hostSession, lastConnected: s.lastConnected, lostAt: s.lostAt },
      pings: s.pings,
      ping: (x, y) => client?.ping(x, y),
      emotes: s.emotes,
      emote: (tokenId, emote) => client?.emote(tokenId, emote),
      act: (action, onError) => void client?.act(action).catch((err: Error) => onError(err.message)),
      doUndo: () => {
        if (!s.undo || !client) return false;
        void client.undo().catch(() => {});
        return true;
      },
    };
  }
  const s = hosted.snapshot;
  const host = hosted.host;
  return {
    status: s.status,
    message: s.error,
    table: s.table,
    notes: s.notes,
    online: s.online,
    undo: s.undo,
    replay: s.replay,
    pings: s.pings,
    ping: (x, y) => host?.ping(x, y),
    emotes: s.emotes,
    emote: (tokenId, emote) => host?.emote(tokenId, emote),
    trouble: s.trouble,
    connectionWarning: s.connectionWarning,
    host,
    act: (action) => host?.act(action),
    doUndo: () => !!host?.undo(),
  };
}
