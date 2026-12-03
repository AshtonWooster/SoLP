// Music and the soundboard (shared/sound.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { audioLink, cleanTrack, embedUrl, FADE_MS, layerGain, layerPosition, linkKind, linkSite, screenLoadsSound, shuffled, type Track } from "../shared/sound.ts";
import { type GameDoc, playersCanHearMusic, type TableAction, type TableState } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };
const file = (id: string, sec?: number): Track => ({ id, name: id, url: `https://firebasestorage.googleapis.com/v0/b/x/o/${id}.mp3`, ...(sec ? { durationMs: sec * 1000 } : {}) });

function setup() {
  let clock = 1_000_000;
  const table: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  const ctx: EngineContext = { now: () => clock };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  return { table, act, tick: (ms: number) => (clock += ms), now: () => clock };
}

test("music always plays on phones too (no longer a setting)", () => {
  assert.equal(playersCanHearMusic(undefined), true);
  assert.equal(playersCanHearMusic({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanHearMusic({ settings: { playersHearMusic: false } } as unknown as GameDoc), true);
  assert.equal(playersCanHearMusic({ settings: { playersHearMusic: true } } as unknown as GameDoc), true);
});

test("tracks are files or YouTube and SoundCloud links; anything else is refused", () => {
  assert.equal(linkKind("https://example.com/rain.ogg"), "file");
  assert.equal(linkKind("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube");
  assert.equal(linkKind("https://youtu.be/dQw4w9WgXcQ"), "youtube");
  assert.equal(linkKind("https://soundcloud.com/artist/song"), "soundcloud");
  assert.equal(linkKind("javascript:alert(1)"), undefined);
  assert.equal(linkKind("not a url"), undefined);
  assert.equal(cleanTrack({ url: "ftp://x/y.mp3" }), undefined);
  const yt = { id: "y", name: "Theme", url: "https://youtu.be/dQw4w9WgXcQ" };
  assert.match(embedUrl(yt, 42_500, true)!, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1&start=42.*loop=1/);
  assert.equal(embedUrl(file("a"), 0, false), undefined);
});

test("a late joiner starts at the right position, through the playlist and round again", () => {
  const s = setup();
  s.act({ type: "playSound", layer: "music", tracks: [file("a", 60), file("b", 30)], loop: true });
  s.tick(42_000);
  let at = layerPosition(s.table.sound!.music!, s.now())!;
  assert.deepEqual([at.track.id, at.atMs], ["a", 42_000]);
  s.tick(30_000);
  at = layerPosition(s.table.sound!.music!, s.now())!;
  assert.deepEqual([at.track.id, at.atMs], ["b", 12_000]);
  s.tick(30_000);
  at = layerPosition(s.table.sound!.music!, s.now())!;
  assert.deepEqual([at.track.id, at.atMs], ["a", 12_000]);
  // Without loop it runs out.
  s.act({ type: "playSound", layer: "music", tracks: [file("a", 60)] });
  s.tick(61_000);
  assert.equal(layerPosition(s.table.sound!.music!, s.now()), undefined);
  // A track of unknown length plays until changed; a lone looping one repeats.
  s.act({ type: "playSound", layer: "ambience", tracks: [file("rain", 20)] });
  s.tick(45_000);
  assert.deepEqual(layerPosition(s.table.sound!.ambience!, s.now()), { index: 0, track: s.table.sound!.ambience!.tracks[0], atMs: 5000, looping: true });
});

test("pause, resume, skip and seek move every screen together", () => {
  const s = setup();
  s.act({ type: "playSound", layer: "music", tracks: [file("a", 60), file("b", 60), file("c", 60)] });
  s.tick(10_000);
  s.act({ type: "soundControl", layer: "music", op: "pause" });
  s.tick(500_000);
  assert.equal(layerPosition(s.table.sound!.music!, s.now())!.atMs, 10_000);
  s.act({ type: "soundControl", layer: "music", op: "resume" });
  s.tick(5000);
  assert.equal(layerPosition(s.table.sound!.music!, s.now())!.atMs, 15_000);
  s.act({ type: "soundControl", layer: "music", op: "next" });
  assert.deepEqual([layerPosition(s.table.sound!.music!, s.now())!.track.id, layerPosition(s.table.sound!.music!, s.now())!.atMs], ["b", 0]);
  s.tick(1000);
  s.act({ type: "soundControl", layer: "music", op: "previous" });
  assert.equal(layerPosition(s.table.sound!.music!, s.now())!.track.id, "a");
  s.act({ type: "soundControl", layer: "music", op: "seek", ms: 125_000 });
  assert.deepEqual([layerPosition(s.table.sound!.music!, s.now())!.track.id, layerPosition(s.table.sound!.music!, s.now())!.atMs], ["c", 5000]);
  // Past the last track without loop: next stops it.
  s.act({ type: "soundControl", layer: "music", op: "next" });
  assert.equal(s.table.sound!.music, undefined);
});

test("stop and fade reach every screen; the faded layer is tidied away", () => {
  const s = setup();
  s.act({ type: "playSound", layer: "music", tracks: [file("a", 60)] });
  s.act({ type: "playSound", layer: "ambience", tracks: [file("rain")] });
  s.act({ type: "soundControl", layer: "music", op: "fade" });
  const board = tableForPlayers(s.table, { sound: true });
  assert.equal(board.sound!.music!.fadeFrom, s.now());
  s.tick(FADE_MS / 2);
  assert.equal(layerGain(s.table.sound!.music!, s.now()), 0.5);
  s.tick(FADE_MS);
  s.act({ type: "soundEffect", track: file("bell") });
  assert.equal(s.table.sound!.music, undefined);
  s.act({ type: "soundControl", layer: "ambience", op: "stop" });
  assert.equal(tableForPlayers(s.table, { sound: true }).sound!.ambience, undefined);
});

test("phones stay silent while the setting is off; the GM's playlists never leave their screen", () => {
  const s = setup();
  assert.throws(() => s.act({ type: "playSound", layer: "music", tracks: [file("a")] }, ann), /GM only/);
  assert.throws(() => s.act({ type: "playSound", layer: "music", tracks: [] }), /Pick something/);
  s.act({ type: "saveSoundboard", playlists: [{ id: "p", name: "Combat", tracks: [file("a", 90), { id: "x", name: "bad", url: "nope" }] }], pads: [file("door"), file("shot")] });
  assert.equal(s.table.sound!.playlists![0].tracks.length, 1);
  s.act({ type: "playSound", layer: "music", tracks: [file("a", 90)], playlistId: "p", name: "Combat" });
  s.act({ type: "soundEffect", track: file("door") });
  s.act({ type: "soundVolume", layer: "music", volume: 2 });
  assert.equal(s.table.sound!.volume.music, 1);
  // A phone with the setting off: nothing.
  assert.equal(tableForPlayers(s.table).sound, undefined);
  // The board (or phones with it on): what's playing, not the playlists or pads.
  const board = tableForPlayers(s.table, { sound: true }).sound!;
  assert.equal(board.music!.name, "Combat");
  assert.equal(board.effect!.track.id, "door");
  assert.equal(board.playlists, undefined);
  assert.equal(board.pads, undefined);
  assert.equal(s.table.sound!.pads!.length, 2, "the GM's copy keeps them");
});

test("shuffle plays each track once, in a new order", () => {
  let i = 0;
  const r = () => [0.9, 0.1, 0.5, 0.3][i++ % 4];
  const order = shuffled(5, r);
  assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4]);
  const s = setup();
  s.act({ type: "playSound", layer: "music", tracks: [file("a"), file("b"), file("c")], shuffle: true, start: 2 });
  assert.equal(s.table.sound!.music!.order[0], 2);
  assert.deepEqual([...s.table.sound!.music!.order].sort(), [0, 1, 2]);
});

test("audio is saved as a secure link SoLP can play, never an upload", () => {
  assert.equal(audioLink("  https://www.youtube.com/watch?v=dQw4w9WgXcQ "), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(audioLink("https://soundcloud.com/artist/track"), "https://soundcloud.com/artist/track");
  assert.equal(audioLink("https://example.com/rain.ogg"), "https://example.com/rain.ogg");
  assert.equal(audioLink("http://example.com/rain.ogg"), undefined, "plain http isn't secure");
  assert.equal(audioLink("javascript:alert(1)"), undefined);
  assert.equal(audioLink("data:audio/mpeg;base64,AAAA"), undefined);
  assert.equal(audioLink("https://www.youtube.com/watch?v=<script>"), undefined, "a YouTube link must name a video");
  assert.equal(audioLink("https://example.com/" + "a".repeat(2100)), undefined, "too long");
  assert.equal(linkSite("https://www.youtube.com/watch?v=x"), "youtube.com");
  assert.equal(linkSite("not a link"), "");
});

test("a muted or silent screen doesn't load the music at all", () => {
  assert.equal(screenLoadsSound(false, 1), true);
  assert.equal(screenLoadsSound(true, 1), false);
  assert.equal(screenLoadsSound(false, 0), false);
});

test("players can't change what plays: every sound action is the GM's alone", () => {
  const { table, act } = setup();
  const tracks = [file("a", 60)];
  assert.throws(() => act({ type: "playSound", layer: "music", tracks } as TableAction, ann));
  assert.throws(() => act({ type: "soundEffect", track: file("b") } as TableAction, ann));
  assert.throws(() => act({ type: "saveSoundboard", pads: [{ id: "p", name: "Evil", url: "https://evil.example/x.mp3" }] } as TableAction, ann));
  assert.throws(() => act({ type: "soundControl", layer: "music", op: "stop" } as TableAction, ann));
  assert.throws(() => act({ type: "soundVolume", layer: "music", volume: 1 } as TableAction, ann));
  assert.equal(table.sound, undefined);
});
