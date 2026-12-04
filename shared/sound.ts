// Music and the soundboard. The GM plays a music track (or playlist) and an ambience loop at their
// own volumes, plus one-shot effects from a soundboard grid. Audio never streams through the GM's
// connection: the table says "play these tracks, started at host time T", and each screen (the
// board always; phones with the Game setting "Play music on players' phones") loads the file from
// Storage, or the outside service's own player, and works out where it should be from the host's
// clock. A late joiner lands at the right spot.
//
// Tracks are links, often saved in the Campaign library: a direct audio file, or a YouTube or
// SoundCloud page (older games may also have audio files uploaded to the library before uploads
// were turned off), which play through that service's own embedded player (best effort: their
// position and volume can't always be set, and some need the listener signed in).
import { ActionError } from "./core.ts";
import { newId } from "./id.ts";
import type { TableState } from "./types.ts";

export type SoundLayer = "music" | "ambience";
export const SOUND_LAYERS: SoundLayer[] = ["music", "ambience"];

export interface Track {
  id: string;
  name: string;
  /** The file (a library upload's download URL) or the outside page to play. */
  url: string;
  /** The library entry it came from, if any. */
  entryId?: string;
  /** How long it is, when known (files: read when the GM adds it). Unknown: it plays until changed. */
  durationMs?: number;
}

/** What's playing on one layer. */
export interface LayerState {
  tracks: Track[];
  /** The order to play them in (indexes into tracks): shuffled or in order. */
  order: number[];
  /** Start again from the first track after the last (and loop a lone track). */
  loop?: boolean;
  shuffle?: boolean;
  /** Host time it would have started at, had it played without pausing (position = now − startedAt). */
  startedAt: number;
  /** Paused: the position it stopped at. */
  pausedAt?: number;
  /** Stopped with a fade: screens fade it out from this host time, then it's gone. */
  fadeFrom?: number;
  /** The playlist it came from, for the GM's screen. */
  playlistId?: string;
  name?: string;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  loop?: boolean;
  shuffle?: boolean;
  /** Which layer it's for, by default. */
  layer?: SoundLayer;
}

export interface SoundState {
  music?: LayerState;
  ambience?: LayerState;
  /** 0 to 1, for the board (phones scale it by their own volume). */
  volume: Record<SoundLayer | "effects", number>;
  /** The latest one-shot effect: screens play it once, if it's new to them. */
  effect?: { id: string; track: Track; at: number };
  /** The GM's saved playlists and soundboard pads. Not sent to players or the board. */
  playlists?: Playlist[];
  pads?: Track[];
}

export const MAX_TRACKS = 50;
export const MAX_PLAYLISTS = 30;
export const MAX_PADS = 24;
export const FADE_MS = 3000;
/** A one-shot effect older than this isn't played by a screen that only just saw it. */
export const EFFECT_FRESH_MS = 4000;
export const DEFAULT_VOLUME: SoundState["volume"] = { music: 0.7, ambience: 0.5, effects: 0.8 };

const clamp01 = (n: unknown, d: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d;
};

// ---- Links ----

export type LinkKind = "file" | "youtube" | "soundcloud";

/** What a URL plays as, or undefined if it isn't one SoLP can play. */
export function linkKind(url: string): LinkKind | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtube.com" || host === "youtu.be" || host === "music.youtube.com") return youtubeId(url) ? "youtube" : undefined;
  if (host === "soundcloud.com") return "soundcloud";
  return "file";
}

/**
 * A link the GM can save as audio in the library, trimmed, or undefined: secure (https) and one SoLP
 * can play (a YouTube or SoundCloud page, or an audio file's own link). Audio is never uploaded:
 * outside links cost the game nothing to stream (storage.rules, firestore.rules).
 */
export function audioLink(raw: string): string | undefined {
  const url = String(raw ?? "").trim();
  if (url.length > 2048 || !url.startsWith("https://") || !linkKind(url)) return undefined;
  return url;
}

/** The site a link plays from, shown beside it so the GM knows where players' screens will load it. */
export function linkSite(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Whether a screen loads the table's sound at all: a muted (or silent) one doesn't download it. */
export function screenLoadsSound(muted: boolean, volume: number): boolean {
  return !muted && volume > 0;
}

/** A YouTube video's id from its watch, short or embed link. */
export function youtubeId(url: string): string | undefined {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    const id = host === "youtu.be" ? u.pathname.slice(1) : u.pathname.startsWith("/embed/") ? u.pathname.slice(7) : u.searchParams.get("v") ?? "";
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** The embedded player's address for a linked track, starting at `fromMs` where the service allows it. */
export function embedUrl(track: Track, fromMs: number, loop: boolean): string | undefined {
  const kind = linkKind(track.url);
  if (kind === "youtube") {
    const id = youtubeId(track.url)!;
    const start = Math.floor(Math.max(0, fromMs) / 1000);
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&start=${start}&controls=0&playsinline=1${loop ? `&loop=1&playlist=${id}` : ""}`;
  }
  if (kind === "soundcloud") return `https://w.soundcloud.com/player/?url=${encodeURIComponent(track.url)}&auto_play=true&visual=false&hide_related=true&show_comments=false`;
  return undefined;
}

// ---- Cleaning ----

export function cleanTrack(raw: unknown): Track | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const url = String(r.url ?? "").trim().slice(0, 2048);
  if (!linkKind(url)) return undefined;
  const ms = Math.round(Number(r.durationMs));
  const entryId = typeof r.entryId === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(r.entryId) ? r.entryId : undefined;
  return {
    id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : newId(),
    name: String(r.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Track",
    url,
    ...(entryId ? { entryId } : {}),
    ...(ms > 0 && ms < 24 * 3600_000 ? { durationMs: ms } : {}),
  };
}

export function cleanTracks(raw: unknown, max = MAX_TRACKS): Track[] {
  return (Array.isArray(raw) ? raw : []).map(cleanTrack).filter((t): t is Track => !!t).slice(0, max);
}

export function cleanPlaylist(raw: unknown): Playlist | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const tracks = cleanTracks(r.tracks);
  return {
    id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : newId(),
    name: String(r.name ?? "").trim().slice(0, 60) || "Playlist",
    tracks,
    ...(r.loop === true ? { loop: true } : {}),
    ...(r.shuffle === true ? { shuffle: true } : {}),
    ...(r.layer === "ambience" ? { layer: "ambience" as const } : {}),
  };
}

// ---- Where a layer is ----

/** A shuffled order of n tracks (the host's Math.random, or a test's). */
export function shuffled(n: number, random: () => number = Math.random): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** How far into the layer it is (ms since it started, less time paused). */
export function layerElapsed(layer: LayerState, now: number): number {
  return Math.max(0, layer.pausedAt ?? now - layer.startedAt);
}

/**
 * Which track is playing and how far into it, from how long the layer has run. Tracks of unknown
 * length play until the GM moves on. Undefined when the playlist has run out (no loop).
 */
export function layerPosition(layer: LayerState, now: number): { index: number; track: Track; atMs: number; looping: boolean } | undefined {
  const order = layer.order.filter((i) => layer.tracks[i]);
  if (!order.length) return undefined;
  let t = layerElapsed(layer, now);
  // A lone looping track repeats itself.
  const lone = order.length === 1 && !!layer.loop;
  const total = order.reduce((n, i) => n + (layer.tracks[i].durationMs ?? Infinity), 0);
  if (layer.loop && Number.isFinite(total) && total > 0 && !lone) t %= total;
  for (const i of order) {
    const track = layer.tracks[i];
    const d = track.durationMs ?? Infinity;
    if (lone) return { index: i, track, atMs: Number.isFinite(d) ? t % d : t, looping: true };
    if (t < d) return { index: i, track, atMs: t, looping: false };
    t -= d;
  }
  return undefined;
}

/** How loud a layer should be now, 0 to 1, with its fade. */
export function layerGain(layer: LayerState, now: number): number {
  if (layer.fadeFrom === undefined) return 1;
  return Math.max(0, 1 - (now - layer.fadeFrom) / FADE_MS);
}

// ---- Actions (GM only; shared/engine.ts) ----

function sound(table: TableState): SoundState {
  return (table.sound ??= { volume: { ...DEFAULT_VOLUME } });
}

export function playSound(
  table: TableState,
  a: { layer: SoundLayer; tracks: unknown; start?: number; loop?: boolean; shuffle?: boolean; playlistId?: string; name?: string },
  now: number,
  random: () => number = Math.random,
): void {
  if (!SOUND_LAYERS.includes(a.layer)) throw new ActionError("No such layer.");
  const tracks = cleanTracks(a.tracks);
  if (!tracks.length) throw new ActionError("Pick something to play.");
  const s = sound(table);
  let order = a.shuffle ? shuffled(tracks.length, random) : tracks.map((_, i) => i);
  // Start from a chosen track: it goes first, the rest follow in order.
  const start = Math.round(Number(a.start) || 0);
  if (start > 0 && start < tracks.length) order = [start, ...order.filter((i) => i !== start)];
  s[a.layer] = {
    tracks,
    order,
    startedAt: now,
    ...(a.loop || (a.layer === "ambience" && a.loop !== false) ? { loop: true } : {}),
    ...(a.shuffle ? { shuffle: true } : {}),
    ...(a.playlistId ? { playlistId: String(a.playlistId).slice(0, 40) } : {}),
    ...(a.name ? { name: String(a.name).slice(0, 60) } : {}),
  };
}

export type SoundOp = "pause" | "resume" | "stop" | "fade" | "next" | "previous" | "seek";

export function soundControl(table: TableState, a: { layer: SoundLayer; op: SoundOp; ms?: number }, now: number): boolean {
  const s = table.sound;
  const l = s?.[a.layer];
  if (!s || !l) return false;
  // A layer that finished fading is gone.
  switch (a.op) {
    case "pause":
      if (l.pausedAt !== undefined) return false;
      l.pausedAt = layerElapsed(l, now);
      return true;
    case "resume":
      if (l.pausedAt === undefined) return false;
      l.startedAt = now - l.pausedAt;
      delete l.pausedAt;
      return true;
    case "stop":
      delete s[a.layer];
      return true;
    case "fade":
      if (l.fadeFrom !== undefined) return false;
      l.fadeFrom = now;
      return true;
    case "seek":
      return seekTo(l, Math.max(0, Math.round(Number(a.ms) || 0)), now);
    case "next":
    case "previous": {
      const pos = layerPosition(l, now);
      const order = l.order.filter((i) => l.tracks[i]);
      const at = pos ? order.indexOf(pos.index) : order.length - 1;
      // Previous: back to the start of this track if it's been playing a while.
      const to = a.op === "next" ? at + 1 : pos && pos.atMs > 3000 ? at : at - 1;
      const wrapped = l.loop ? (to + order.length) % order.length : to;
      if (wrapped < 0 || wrapped >= order.length) {
        if (a.op === "next") delete s[a.layer];
        return a.op === "next";
      }
      // Tracks of unknown length can't be summed: make the chosen one first.
      if (order.slice(0, wrapped).some((i) => l.tracks[i].durationMs === undefined)) {
        l.order = [...order.slice(wrapped), ...order.slice(0, wrapped)];
        return seekTo(l, 0, now) || true;
      }
      const ms = order.slice(0, wrapped).reduce((n, i) => n + l.tracks[i].durationMs!, 0);
      return seekTo(l, ms, now) || true;
    }
    default:
      throw new ActionError("Unknown sound control.");
  }
}

function seekTo(l: LayerState, ms: number, now: number): boolean {
  if (l.pausedAt !== undefined) l.pausedAt = ms;
  else l.startedAt = now - ms;
  delete l.fadeFrom;
  return true;
}

export function setSoundVolume(table: TableState, layer: SoundLayer | "effects", volume: number): boolean {
  if (layer !== "music" && layer !== "ambience" && layer !== "effects") throw new ActionError("No such layer.");
  const s = sound(table);
  const v = clamp01(volume, s.volume[layer]);
  if (s.volume[layer] === v) return false;
  s.volume = { ...s.volume, [layer]: v };
  return true;
}

export function playEffect(table: TableState, raw: unknown, now: number): void {
  const track = cleanTrack(raw);
  if (!track) throw new ActionError("That sound can't be played.");
  sound(table).effect = { id: newId(), track, at: now };
}

export function saveSoundboard(table: TableState, a: { playlists?: unknown; pads?: unknown }): void {
  const s = sound(table);
  if (a.playlists !== undefined) {
    const list = (Array.isArray(a.playlists) ? a.playlists : []).map(cleanPlaylist).filter((p): p is Playlist => !!p).slice(0, MAX_PLAYLISTS);
    if (list.length) s.playlists = list;
    else delete s.playlists;
  }
  if (a.pads !== undefined) {
    const pads = cleanTracks(a.pads, MAX_PADS);
    if (pads.length) s.pads = pads;
    else delete s.pads;
  }
}

/** Tidies a layer that finished fading (the host calls it on each change). */
export function dropFaded(table: TableState, now: number): void {
  const s = table.sound;
  if (!s) return;
  for (const layer of SOUND_LAYERS) if (s[layer]?.fadeFrom !== undefined && now - s[layer]!.fadeFrom! >= FADE_MS) delete s[layer];
}

/**
 * What a screen gets: the board, and phones with "Play music on players' phones" on, get what's
 * playing; the GM's playlists and pads stay on the GM's screen. Phones with it off get nothing.
 */
export function soundForPlayers(table: TableState, hear: boolean): void {
  // Sounds on map items (shared/mapZones.ts) follow the same rule.
  if (!hear && table.map.items?.some((i) => i.sound)) table.map = { ...table.map, items: table.map.items.map(({ sound: _s, ...i }) => i) };
  const s = table.sound;
  if (!s) return;
  if (!hear) {
    delete table.sound;
    return;
  }
  const { playlists: _p, pads: _pads, ...rest } = s;
  table.sound = rest;
}
