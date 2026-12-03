// Music and the soundboard on screen (shared/sound.ts): the player that each screen runs (the board,
// phones with the Game setting on, the GM's screen if they ask), the phone's own volume and mute,
// and the GM screen's Sound menu.
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import type { LibraryEntry } from "../../../shared/library.ts";
import {
  audioLink,
  cleanTrack,
  linkSite,
  screenLoadsSound,
  EFFECT_FRESH_MS,
  embedUrl,
  layerGain,
  layerPosition,
  linkKind,
  MAX_PADS,
  MAX_PLAYLISTS,
  MAX_TRACKS,
  SOUND_LAYERS,
  type LayerState,
  type Playlist,
  type SoundLayer,
  type SoundState,
  type Track,
} from "../../../shared/sound.ts";
import { newId } from "../../../shared/id.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { db } from "../../firebase.ts";
import { useHostNow } from "../clocks/Clocks.tsx";
import { createEntry } from "../library/LibraryParts.tsx";
import { RangeInput } from "../RangeInput.tsx";

const LAYER_LABEL: Record<SoundLayer, string> = { music: "Music", ambience: "Ambience" };

function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows: it just isn't remembered.
  }
}

/** This device's own volume and mute for the table's sound, remembered on the device. */
export function useLocalVolume(key = "solp.sound"): { volume: number; muted: boolean; setVolume: (v: number) => void; setMuted: (m: boolean) => void } {
  const [volume, setV] = useState(() => readLocal(`${key}.volume`, 1));
  const [muted, setM] = useState(() => readLocal(`${key}.muted`, false));
  return {
    volume,
    muted,
    setVolume: (v) => (setV(v), writeLocal(`${key}.volume`, v)),
    setMuted: (m) => (setM(m), writeLocal(`${key}.muted`, m)),
  };
}

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Something on the table is playing (or fading): the player has work to do. */
export function soundPlaying(sound: SoundState | undefined): boolean {
  return !!sound && (!!sound.music || !!sound.ambience || !!sound.effect);
}

/**
 * Plays the table's sound on this screen: each layer's file in an <audio>, or a linked track in its
 * service's embedded player, kept where the host's clock says it should be. Browsers only start
 * sound after a tap: until then this shows a button that asks for one.
 */
export function SoundPlayer({ sound, offset = 0, volume = 1, muted = false }: { sound: SoundState | undefined; offset?: number; volume?: number; muted?: boolean }) {
  const live = !!sound && (!!sound.music || !!sound.ambience);
  const now = useHostNow(offset, live);
  const [blocked, setBlocked] = useState(false);
  const [unlock, setUnlock] = useState(0);
  const played = useRef(new Set<string>());
  // One-shot effects: each plays once, if it's new.
  const effect = sound?.effect;
  useEffect(() => {
    if (!effect || played.current.has(effect.id)) return;
    played.current.add(effect.id);
    if (Date.now() + offset - effect.at > EFFECT_FRESH_MS || !screenLoadsSound(muted, volume) || linkKind(effect.track.url) !== "file") return;
    const a = new Audio(effect.track.url);
    a.volume = Math.max(0, Math.min(1, (sound?.volume.effects ?? 0.8) * volume));
    a.play().catch(() => setBlocked(true));
  }, [effect?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!sound) return null;
  const silent = !screenLoadsSound(muted, volume);
  return (
    <>
      {/* A muted screen loads nothing: each track is a download (or an outside player) per screen. */}
      {!silent &&
        SOUND_LAYERS.map((layer) =>
        sound[layer] ? (
          <LayerPlayer
            key={layer}
            layer={sound[layer]!}
            now={now}
            volume={sound.volume[layer] * volume}
            unlock={unlock}
            onBlocked={() => setBlocked(true)}
          />
        ) : null,
      )}
      {blocked && live && !silent && (
        <button type="button" className="sound-unlock" onClick={() => (setBlocked(false), setUnlock((n) => n + 1))}>
          <Volume2 aria-hidden="true" /> Tap to hear the music
        </button>
      )}
    </>
  );
}

function LayerPlayer({ layer, now, volume, unlock, onBlocked }: { layer: LayerState; now: number; volume: number; unlock: number; onBlocked: () => void }) {
  const pos = layerPosition(layer, now);
  const audio = useRef<HTMLAudioElement>(null);
  const gain = layerGain(layer, now);
  const paused = layer.pausedAt !== undefined || gain <= 0;
  const kind = pos ? linkKind(pos.track.url) : undefined;
  useEffect(() => {
    const a = audio.current;
    if (!a || !pos || kind !== "file") return;
    a.volume = Math.max(0, Math.min(1, volume * gain));
    a.loop = pos.looping;
    if (paused) {
      if (!a.paused) a.pause();
      return;
    }
    // Drifted (or just loaded): jump to where the host says it is.
    const want = pos.atMs / 1000;
    if (Number.isFinite(want) && Math.abs(a.currentTime - want) > 1.5 && (!a.duration || want < a.duration)) a.currentTime = want;
    if (a.paused) a.play().catch(onBlocked);
  });
  useEffect(() => {
    if (audio.current && !paused) audio.current.play().catch(onBlocked);
  }, [unlock]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pos) return null;
  if (kind === "file") return <audio ref={audio} key={pos.track.id + pos.index} src={pos.track.url} preload="auto" hidden />;
  if (paused) return null;
  // An embedded player starts where it should when it loads; the GM's skip or seek reloads it.
  const src = embedUrl(pos.track, pos.atMs, pos.looping);
  return src ? <iframe key={`${pos.track.id}-${layer.startedAt}-${unlock}`} className="sound-embed" src={src} title={pos.track.name} allow="autoplay; encrypted-media" /> : null;
}

/** The phone's speaker button: its own volume and mute. */
export function PhoneSoundControls({ sound, local }: { sound: SoundState | undefined; local: ReturnType<typeof useLocalVolume> }) {
  const [open, setOpen] = useState(false);
  if (!sound || (!sound.music && !sound.ambience)) return null;
  const name = sound.music?.name ?? sound.ambience?.name;
  return (
    <div className="phone-sound">
      <button type="button" className="phone-sound-toggle" aria-expanded={open} onClick={() => setOpen(!open)} title="Music volume on this phone">
        {local.muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />} {name ?? "Music"}
      </button>
      {open && (
        <div className="phone-sound-panel">
          <label className="inline small">
            <input type="checkbox" checked={local.muted} onChange={(e) => local.setMuted(e.target.checked)} /> Mute on this phone
          </label>
          <RangeInput aria-label="Volume on this phone" min={0} max={100} value={Math.round(local.volume * 100)} onChange={(e) => local.setVolume(Number(e.target.value) / 100)} disabled={local.muted} />
        </div>
      )}
    </div>
  );
}

// ---- The GM's Sound menu ----

type Act = (a: TableAction) => boolean;

/** The library's audio (links, and files uploaded before uploads were turned off), read once when the GM wants to pick one. */
function useLibraryAudio(gameId: string, on: boolean): [[string, LibraryEntry][] | undefined, (id: string, e: LibraryEntry) => void] {
  const [list, setList] = useState<[string, LibraryEntry][]>();
  useEffect(() => {
    if (!on || list) return;
    getDocs(query(collection(db, "games", gameId, "library"), where("kind", "==", "audio")))
      .then((s) => setList(sortByName(s.docs.map((d) => [d.id, d.data() as LibraryEntry] as [string, LibraryEntry]))))
      .catch(() => setList([]));
  }, [gameId, on, list]);
  // A link just saved joins the list here, without reading the library again.
  const added = (id: string, e: LibraryEntry) => setList((l) => sortByName([...(l ?? []), [id, e]]));
  return [list, added];
}

const sortByName = (l: [string, LibraryEntry][]) => l.sort((a, b) => a[1].name.localeCompare(b[1].name));

/** A track's length, read from the file's header (needed to move through a playlist on time). */
function measure(url: string): Promise<number | undefined> {
  if (linkKind(url) !== "file") return Promise.resolve(undefined);
  return new Promise((done) => {
    const a = new Audio();
    a.preload = "metadata";
    const t = setTimeout(() => done(undefined), 8000);
    a.onloadedmetadata = () => (clearTimeout(t), done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : undefined));
    a.onerror = () => (clearTimeout(t), done(undefined));
    a.src = url;
  });
}

/** Picks a track: audio saved in the library, or a new link (saved to the library too, unless the GM unticks it). */
function TrackPicker({ gameId, onPick, files = false }: { gameId: string; onPick: (t: Track) => void; files?: boolean }) {
  const [audio, saved] = useLibraryAudio(gameId, true);
  const [link, setLink] = useState("");
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (raw: Partial<Track>, save = false) => {
    const url = audioLink(raw.url ?? "");
    if (!url) return setError("That link can't be played. Use a secure (https) link to an audio file, a YouTube video or a SoundCloud track.");
    if (files && linkKind(url) !== "file") return setError("Soundboard pads play audio files: link the file itself (its address ends in .mp3, .ogg and so on).");
    setBusy(true);
    setError("");
    const durationMs = await measure(url);
    let entryId = raw.entryId;
    // Saved once, picked from the library from then on. The same link isn't saved twice.
    const known = audio?.find(([, e]) => e.url === url);
    if (save && !entryId && known) entryId = known[0];
    if (save && !entryId) {
      try {
        const now = Date.now();
        const name = raw.name || linkName(url);
        entryId = await createEntry(gameId, "audio", { name, url, now });
        saved(entryId, { kind: "audio", name, url, visibility: "gm", sharedWith: [], createdAt: now, updatedAt: now });
      } catch {
        setError("Couldn't save the link to the library, but it's added here.");
      }
    }
    setBusy(false);
    const t = cleanTrack({ ...raw, url, entryId, id: newId(), durationMs });
    if (!t) return setError("That link can't be played.");
    onPick(t);
  };
  return (
    <div className="sound-picker">
      <select
        aria-label="Add from the library"
        value=""
        disabled={busy}
        onChange={(e) => {
          const hit = audio?.find(([id]) => id === e.target.value);
          if (hit?.[1].url) void add({ name: hit[1].name, url: hit[1].url, entryId: hit[0] });
        }}
      >
        <option value="">{audio === undefined ? "Loading the library…" : audio.length ? "+ From the library" : "No audio links in the library yet"}</option>
        {audio?.map(([id, e]) => (
          <option key={id} value={id}>
            {e.name}
            {e.url ? ` · ${linkSite(e.url)}` : ""}
          </option>
        ))}
      </select>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          if (!link.trim()) return;
          void add({ name: linkName(link), url: link.trim() }, keep).then(() => setLink(""));
        }}
      >
        <input aria-label="Or paste a link" placeholder={files ? "Or an audio file's link" : "Or a link: audio file, YouTube, SoundCloud"} value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} />
        <button type="submit" disabled={busy || !link.trim()}>
          {busy ? "…" : "Add"}
        </button>
        <label className="inline small">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Save to the library
        </label>
      </form>
      {error && <p className="small enc-warn">{error}</p>}
    </div>
  );
}

function linkName(url: string): string {
  try {
    const u = new URL(url.trim());
    const kind = linkKind(url.trim());
    if (kind === "youtube") return "YouTube track";
    const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
    return last.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[-_]+/g, " ") || u.hostname;
  } catch {
    return "Track";
  }
}

export function GmSoundMenu({ gameId, table, act, phonesOn, settingsHref, here }: { gameId: string; table: TableState; act: Act; phonesOn: boolean; settingsHref: string; here: { on: boolean; set: (on: boolean) => void } }) {
  const sound = table.sound;
  const live = !!sound?.music || !!sound?.ambience;
  const now = useHostNow(0, live);
  const [editing, setEditing] = useState<string | null>(null);
  const [padsEdit, setPadsEdit] = useState(false);
  const playlists = sound?.playlists ?? [];
  const pads = sound?.pads ?? [];
  const savePlaylists = (next: Playlist[]) => act({ type: "saveSoundboard", playlists: next });
  const editingList = playlists.find((p) => p.id === editing);

  return (
    <div className="sound-menu">
      {SOUND_LAYERS.map((layer) => (
        <LayerControls key={layer} layer={layer} state={sound?.[layer]} volume={sound?.volume[layer] ?? (layer === "music" ? 0.7 : 0.5)} now={now} act={act} />
      ))}

      <section className="sound-section">
        <div className="row-between">
          <h4>Playlists</h4>
          {playlists.length < MAX_PLAYLISTS && (
            <button
              type="button"
              className="small"
              onClick={() => {
                const p: Playlist = { id: newId(), name: "New playlist", tracks: [] };
                if (savePlaylists([...playlists, p])) setEditing(p.id);
              }}
            >
              + Playlist
            </button>
          )}
        </div>
        {!playlists.length && <p className="muted small">Make a playlist of links (YouTube, SoundCloud or an audio file's own link), for music or an ambience loop. Links you add are saved to the library for next time.</p>}
        <ul className="plain sound-playlists">
          {playlists.map((p) => {
            const layer = p.layer ?? "music";
            const on = sound?.[layer]?.playlistId === p.id;
            return (
              <li key={p.id} className={"sound-playlist" + (on ? " on" : "")}>
                <button
                  type="button"
                  className="sound-play"
                  disabled={!p.tracks.length}
                  title={p.tracks.length ? `Play on ${LAYER_LABEL[layer].toLowerCase()}` : "Add tracks first"}
                  onClick={() => act({ type: "playSound", layer, tracks: p.tracks, loop: p.loop, shuffle: p.shuffle, playlistId: p.id, name: p.name })}
                >
                  <Play aria-hidden="true" />
                </button>
                <span className="sound-playlist-name">
                  {p.name}
                  <span className="muted small">
                    {" "}
                    · {LAYER_LABEL[layer]} · {p.tracks.length} track{p.tracks.length === 1 ? "" : "s"}
                    {p.loop ? " · loop" : ""}
                    {p.shuffle ? " · shuffle" : ""}
                  </span>
                </span>
                <button type="button" className="small" onClick={() => setEditing(editing === p.id ? null : p.id)}>
                  {editing === p.id ? "Done" : "Edit"}
                </button>
              </li>
            );
          })}
        </ul>
        {editingList && (
          <PlaylistEditor
            gameId={gameId}
            playlist={editingList}
            onChange={(next) => savePlaylists(playlists.map((p) => (p.id === next.id ? next : p)))}
            onDelete={() => (savePlaylists(playlists.filter((p) => p.id !== editingList.id)), setEditing(null))}
          />
        )}
      </section>

      <section className="sound-section">
        <div className="row-between">
          <h4>Soundboard</h4>
          <button type="button" className="small" onClick={() => setPadsEdit(!padsEdit)}>
            {padsEdit ? "Done" : "Edit pads"}
          </button>
        </div>
        <div className="sound-pads">
          {pads.map((p) => (
            <span key={p.id} className="sound-pad-wrap">
              <button type="button" className="sound-pad" onClick={() => act({ type: "soundEffect", track: p })}>
                {p.name}
              </button>
              {padsEdit && (
                <button type="button" className="icon danger small" aria-label={`Remove ${p.name}`} onClick={() => act({ type: "saveSoundboard", pads: pads.filter((x) => x.id !== p.id) })}>
                  <X aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
          {!pads.length && !padsEdit && <p className="muted small">One-shot effects: a gunshot, a door, a bell. Pick Edit pads to add some.</p>}
        </div>
        {padsEdit && pads.length < MAX_PADS && <TrackPicker gameId={gameId} files onPick={(t) => act({ type: "saveSoundboard", pads: [...pads, t] })} />}
        <label className="inline small sound-effects-volume">
          Effects volume
          <RangeInput aria-label="Effects volume" min={0} max={100} value={Math.round((sound?.volume.effects ?? 0.8) * 100)} onChange={(e) => act({ type: "soundVolume", layer: "effects", volume: Number(e.target.value) / 100 })} />
        </label>
      </section>

      <section className="sound-section sound-where">
        <p className="muted small">
          Plays on the board.{" "}
          {phonesOn ? (
            "Players' phones play it too; each sets its own volume."
          ) : (
            <>
              Remote players? Turn on <a href={settingsHref}>Play music on players' phones</a>.
            </>
          )}
        </p>
        <label className="inline small">
          <input type="checkbox" checked={here.on} onChange={(e) => here.set(e.target.checked)} /> Play it on this screen too
        </label>
      </section>
    </div>
  );
}

function LayerControls({ layer, state, volume, now, act }: { layer: SoundLayer; state?: LayerState; volume: number; now: number; act: Act }) {
  const pos = state ? layerPosition(state, now) : undefined;
  const paused = state?.pausedAt !== undefined;
  const fading = state?.fadeFrom !== undefined;
  const ctl = (op: "pause" | "resume" | "stop" | "fade" | "next" | "previous") => act({ type: "soundControl", layer, op });
  return (
    <section className={"sound-layer" + (state ? " on" : "")}>
      <div className="row-between">
        <h4>{LAYER_LABEL[layer]}</h4>
        <span className="muted small sound-now">
          {pos ? (
            <>
              {state?.name ? `${state.name}: ` : ""}
              {pos.track.name}
              {pos.track.durationMs ? ` · ${formatTime(pos.atMs)} / ${formatTime(pos.track.durationMs)}` : ` · ${formatTime(pos.atMs)}`}
              {paused ? " · paused" : fading ? " · fading out" : ""}
            </>
          ) : state ? (
            "Finished"
          ) : (
            "Silent"
          )}
        </span>
      </div>
      <div className="row wrap sound-controls">
        <button type="button" className="icon" disabled={!state} title="Previous track" aria-label="Previous track" onClick={() => ctl("previous")}>
          <SkipBack aria-hidden="true" />
        </button>
        <button type="button" className="icon" disabled={!state} title={paused ? "Resume" : "Pause"} aria-label={paused ? "Resume" : "Pause"} onClick={() => ctl(paused ? "resume" : "pause")}>
          {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </button>
        <button type="button" className="icon" disabled={!state} title="Next track" aria-label="Next track" onClick={() => ctl("next")}>
          <SkipForward aria-hidden="true" />
        </button>
        <button type="button" className="small" disabled={!state || fading} onClick={() => ctl("fade")}>
          Fade out
        </button>
        <button type="button" className="small" disabled={!state} onClick={() => ctl("stop")}>
          Stop
        </button>
        <RangeInput aria-label={`${LAYER_LABEL[layer]} volume`} min={0} max={100} value={Math.round(volume * 100)} onChange={(e) => act({ type: "soundVolume", layer, volume: Number(e.target.value) / 100 })} />
      </div>
    </section>
  );
}

function PlaylistEditor({ gameId, playlist, onChange, onDelete }: { gameId: string; playlist: Playlist; onChange: (p: Playlist) => void; onDelete: () => void }) {
  const [name, setName] = useState(playlist.name);
  useEffect(() => setName(playlist.name), [playlist.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const unknown = useMemo(() => playlist.tracks.filter((t) => !t.durationMs).length, [playlist.tracks]);
  return (
    <div className="sound-editor">
      <div className="row wrap">
        <input aria-label="Playlist name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== playlist.name && onChange({ ...playlist, name: name.trim() })} />
        <select aria-label="Layer" value={playlist.layer ?? "music"} onChange={(e) => onChange({ ...playlist, layer: e.target.value === "ambience" ? "ambience" : undefined })}>
          <option value="music">Music</option>
          <option value="ambience">Ambience</option>
        </select>
        <label className="inline small">
          <input type="checkbox" checked={!!playlist.loop} onChange={(e) => onChange({ ...playlist, loop: e.target.checked || undefined })} /> Loop
        </label>
        <label className="inline small">
          <input type="checkbox" checked={!!playlist.shuffle} onChange={(e) => onChange({ ...playlist, shuffle: e.target.checked || undefined })} /> Shuffle
        </label>
      </div>
      <ol className="sound-tracks">
        {playlist.tracks.map((t) => (
          <li key={t.id}>
            <span className="sound-track-name">{t.name}</span>
            <span className="muted small">{t.durationMs ? formatTime(t.durationMs) : linkKind(t.url) === "file" ? "?" : linkKind(t.url) === "youtube" ? "YouTube" : "SoundCloud"}</span>
            <button type="button" className="icon danger small" aria-label={`Remove ${t.name}`} onClick={() => onChange({ ...playlist, tracks: playlist.tracks.filter((x) => x.id !== t.id) })}>
              <X aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {unknown > 0 && playlist.tracks.length > 1 && <p className="muted small">Linked tracks play until you skip on: their length can't be read.</p>}
      {playlist.tracks.length < MAX_TRACKS && <TrackPicker gameId={gameId} onPick={(t) => onChange({ ...playlist, tracks: [...playlist.tracks, t] })} />}
      <button type="button" className="link small danger" onClick={onDelete}>
        Delete this playlist
      </button>
    </div>
  );
}
