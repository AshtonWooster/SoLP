// The Studio's stage: the VFX playing on sample characters in a scene (one token, an attack from one
// to another, a clash, an E.G.O. activation, an area on the map, or a phone screen), with play,
// loop, scrub and slow motion. It plays the browser's own animations, so scrubbing just pauses them
// at a time; nothing is saved.
import { RangeInput } from "../../RangeInput.tsx";
import { Pause, Play, Repeat } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { TILE, type Point } from "../../../../shared/boardFx.ts";
import { FULL_STACKS, isBoardLayer, motionEndSeconds, onceMs, type VfxDef, type VfxLayer } from "../../../../shared/vfx.ts";
import { KIND_INFO, kindOf, type StudioScene } from "../../../../shared/vfxStudio.ts";
import { BoardFx, boardPlayMs, type BoardPlay } from "../BoardFx.tsx";
import { motionStyle, playScreenFx, VfxView } from "../VfxView.tsx";
import { Cinematic, WeatherView } from "../StudioFx.tsx";

export const SCENES: { value: StudioScene; label: string }[] = [
  { value: "token", label: "Token" },
  { value: "attack", label: "Attack" },
  { value: "clash", label: "Clash" },
  { value: "ego", label: "E.G.O." },
  { value: "area", label: "Area" },
  { value: "phone", label: "Phone" },
];
export const SPEEDS = [0.25, 0.5, 1];

/** The scene a VFX opens in: its kind's. */
export const sceneFor = (def: VfxDef): StudioScene => KIND_INFO[kindOf(def)].scene;

interface Layout {
  w: number;
  h: number;
  user: Point;
  target?: Point;
  extra?: Point[];
}
const tile = (x: number, y: number): Point => ({ x: x * TILE, y: y * TILE });
const LAYOUTS: Record<StudioScene, Layout> = {
  token: { w: 6, h: 3, user: tile(3, 1.5) },
  attack: { w: 8, h: 3, user: tile(1.5, 1.5), target: tile(6.5, 1.5) },
  clash: { w: 8, h: 3, user: tile(2.5, 1.5), target: tile(5.5, 1.5) },
  ego: { w: 8, h: 3, user: tile(1.5, 1.5), target: tile(6.5, 1.5) },
  area: { w: 9, h: 5, user: tile(1.5, 2.5), target: tile(5.5, 2.5), extra: [tile(4.5, 1.5), tile(6.5, 3.5), tile(6.5, 1.5)] },
  phone: { w: 4, h: 6, user: tile(2, 4.5), target: tile(2, 1.5) },
};

/** Whom the token layers play on in a scene with two characters: the target for VFX that play on "them", or for Attacks. */
function onTarget(def: VfxDef, scene: StudioScene): boolean {
  if (scene === "token") return false;
  const k = kindOf(def);
  return def.target === "them" || k === "attack" || k === "ego" || k === "map";
}

/** How long one pass lasts in a scene, in ms. */
export function passMs(def: VfxDef, scene: StudioScene, cinematic: boolean): number {
  const lay = LAYOUTS[scene];
  const to = (onTarget(def, scene) && lay.target) || lay.user;
  const board: BoardPlay = { key: "x", def: { ...def, layers: def.layers.filter(isBoardLayer) }, from: lay.target ? lay.user : undefined, to };
  const cin = cinematic && def.cinematic ? def.cinematic.seconds * 1000 : 0;
  const sounds = Math.max(0, ...def.layers.filter((l) => l.type === "sound").map((l) => (l.delay ?? 0) * 1000 + 600));
  // A looping VFX shows one 2.4 s stretch of its loop, longer when its Motion layer moves for longer.
  const looping = Math.max(2400, Math.round(motionEndSeconds(def) * 1000));
  return cin + Math.max(800, def.play === "loop" ? looping : onceMs(def), boardPlayMs(board), sounds);
}

const pct = (p: Point, lay: Layout): CSSProperties => ({ left: `${(p.x / (lay.w * TILE)) * 100}%`, top: `${(p.y / (lay.h * TILE)) * 100}%`, width: `${(0.82 / lay.w) * 100}%` });

/** Everything that needs the stage's animations: pause at a time, play, slow down. */
function animations(el: HTMLElement | null): Animation[] {
  if (!el || typeof el.getAnimations !== "function") return [];
  return el.getAnimations({ subtree: true });
}

export interface StageProps {
  def: VfxDef;
  scene: StudioScene;
  onScene: (s: StudioScene) => void;
  /** Bumps to play again (a change, or the Play button elsewhere). */
  replay: number;
  /** The time and length of the pass, for the timeline. */
  onTime?: (ms: number, total: number) => void;
  /** Seek here (ms), paused; null: carry on. */
  seek?: number | null;
  /** Something on top-right (stacks, die kind). */
  corner?: ReactNode;
  stacks?: number;
  /** Sound layers play while previewing. */
  sound?: boolean;
  /** The name shown in the E.G.O. scene's cut-in. */
  title?: string;
  /** A token's label in the scene (the user's, the target's). */
  names?: [string, string];
  /** Token layers play on the user even in a two-character scene (Block and Evade). */
  onUser?: boolean;
  playing: boolean;
  onPlaying: (on: boolean) => void;
  loop: boolean;
  onLoop: (on: boolean) => void;
  speed: number;
  onSpeed: (n: number) => void;
}

/** The stage with its scene picker and transport (play, loop, time, scrub, speed). */
export function Stage({ def, scene, onScene, replay, onTime, seek, corner, stacks = 3, sound = false, title, names = ["User", "Target"], onUser = false, playing, onPlaying, loop, onLoop, speed, onSpeed }: StageProps) {
  const lay = LAYOUTS[scene];
  const total = useMemo(() => passMs(def, scene, scene === "ego"), [def, scene]);
  const [run, setRun] = useState(0);
  const [time, setTime] = useState(0);
  const [mounted, setMounted] = useState(true);
  const stage = useRef<HTMLDivElement>(null);
  const start = useRef(0);
  const offset = useRef(0);
  const timeRef = useRef(0);

  // A new pass: on a change, Play again, a scene change.
  const sig = JSON.stringify(def) + scene;
  useEffect(() => {
    setRun((r) => r + 1);
    offset.current = 0;
    start.current = performance.now();
    setMounted(true);
    onPlaying(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, replay]);

  // Screen shake, flash and sounds at the start of each pass.
  const cin = scene === "ego" && def.cinematic ? def.cinematic.seconds * 1000 : 0;
  useEffect(() => {
    if (!run) return;
    const t = setTimeout(() => playScreenFx(stage.current, def.screen), cin / speed);
    const audio: HTMLAudioElement[] = [];
    const timers = sound
      ? def.layers
          .filter((l) => l.type === "sound" && l.sound)
          .map((l) =>
            setTimeout(() => {
              const a = new Audio(l.sound);
              a.volume = Math.min(1, l.opacity);
              audio.push(a);
              void a.play().catch(() => undefined);
            }, (cin + (l.delay ?? 0) * 1000) / speed),
          )
      : [];
    return () => {
      clearTimeout(t);
      timers.forEach(clearTimeout);
      audio.forEach((a) => a.pause());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  // The clock: drives the scrub bar and the timeline's playhead; loops or stops at the end.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    start.current = performance.now() - offset.current / speed;
    const tick = () => {
      const t = (performance.now() - start.current) * speed;
      for (const a of animations(stage.current)) if (a.playbackRate !== speed) a.playbackRate = speed;
      if (t >= total) {
        if (loop) {
          offset.current = 0;
          setRun((r) => r + 1);
          start.current = performance.now();
        } else {
          offset.current = total;
          timeRef.current = total;
          setTime(total);
          onTime?.(total, total);
          onPlaying(false);
          if (def.play !== "loop") setMounted(false);
          return;
        }
      }
      timeRef.current = Math.min(total, t);
      setTime(timeRef.current);
      onTime?.(timeRef.current, total);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, run, speed, loop, total]);

  // Paused: hold every animation at the time.
  const holdAt = (ms: number) => {
    setMounted(true);
    offset.current = ms;
    timeRef.current = ms;
    setTime(ms);
    onTime?.(ms, total);
    requestAnimationFrame(() => {
      for (const a of animations(stage.current)) {
        a.pause();
        a.currentTime = ms;
      }
    });
  };
  useEffect(() => {
    if (seek === null || seek === undefined) return;
    onPlaying(false);
    holdAt(Math.min(total, Math.max(0, seek)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek]);
  useEffect(() => {
    if (playing) for (const a of animations(stage.current)) a.play();
    else if (mounted) for (const a of animations(stage.current)) a.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const play = () => {
    if (offset.current >= total) {
      offset.current = 0;
      setRun((r) => r + 1);
      setMounted(true);
    }
    onPlaying(true);
  };

  const target = !onUser && onTarget(def, scene) && lay.target ? lay.target : lay.user;
  const tokenLayers: VfxLayer[] = def.layers.filter((l) => !isBoardLayer(l) && l.type !== "sound" && l.type !== "weather");
  const tokenDef = { ...def, layers: tokenLayers };
  const once = def.play !== "loop";
  const board: BoardPlay = { key: `run-${run}`, def: { ...def, layers: def.layers.filter(isBoardLayer) }, from: lay.target ? (target === lay.user ? lay.target : lay.user) : undefined, to: target };
  const weather = def.layers.filter((l) => l.type === "weather");
  const delayed = cin > 0 && time < cin;
  const show = mounted && !delayed;
  const tok = (p: Point, name: string, side: string, withFx: boolean) => (
    // Keyed by the pass while it plays, so its Motion (the token's own CSS animation) starts again
    // each pass: a Motion layer with a duration would otherwise move once and never again.
    <span key={withFx ? `fx-${run}` : "still"} className={`token ${side} vfx-board-token studio-token`} style={{ ...pct(p, lay), ...(withFx && show ? motionStyle([{ def: tokenDef, stacks, once }]) : {}) }}>
      {withFx && show && tokenLayers.length > 0 && <VfxView key={`v-${run}`} def={tokenDef} stacks={stacks} once={once} />}
      <span className="token-name">{name}</span>
    </span>
  );
  const fmt = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
  const boardEl = (
    <div className="studio-board" style={{ "--ar": `${lay.w} / ${lay.h}`, "--cols": lay.w, "--rows": lay.h } as CSSProperties}>
      {weather.length > 0 && (
        <div className="vfx-weather-layer studio-weather" aria-hidden="true">
          {weather.map((l) => (
            <WeatherView key={l.id} layer={l} />
          ))}
        </div>
      )}
      {tok(lay.user, names[0], "player", target === lay.user)}
      {lay.target && tok(lay.target, names[1], "enemy", target === lay.target)}
      {lay.extra?.map((p, i) => <span key={i}>{tok(p, "", "enemy", false)}</span>)}
      {show && board.def.layers.length > 0 && <BoardFx key={`b-${run}`} plays={[board]} width={lay.w} height={lay.h} decals still={false} />}
      {scene === "ego" && def.cinematic && mounted && delayed && <Cinematic key={`c-${run}`} def={def} name={title ?? def.name} who={names[0]} still={false} />}
    </div>
  );
  return (
    <div className="studio-stage-wrap">
      <div ref={stage} className={`studio-stage scene-${scene}`} aria-label="Preview">
        <div className="studio-scenes" role="radiogroup" aria-label="Scene">
          {SCENES.map((s) => (
            <button key={s.value} type="button" role="radio" aria-checked={scene === s.value} className={"chip" + (scene === s.value ? " active" : "")} onClick={() => onScene(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
        {corner && <div className="studio-corner">{corner}</div>}
        {scene === "phone" ? <div className="studio-phone">{boardEl}</div> : boardEl}
        {scene === "ego" && !def.cinematic && <p className="studio-note muted small">No cinematic yet: turn it on in Settings.</p>}
      </div>
      <div className="studio-transport">
        <button type="button" className="icon" aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause (Space)" : "Play (Space)"} onClick={() => (playing ? onPlaying(false) : play())}>
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
        <button type="button" className={"chip" + (loop ? " active" : "")} aria-pressed={loop} onClick={() => onLoop(!loop)}>
          <Repeat aria-hidden="true" /> Loop
        </button>
        <span className="mono studio-time">
          {fmt(time)} / {fmt(total)}
        </span>
        <RangeInput
          className="studio-scrub"
          aria-label="Scrub"
          min={0}
          max={total}
          step={10}
          value={time}
          onChange={(e) => {
            onPlaying(false);
            holdAt(Number(e.target.value));
          }}
        />
        <div className="segmented" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={speed === s} className={"chip" + (speed === s ? " active" : "")} onClick={() => onSpeed(s)}>
              {s === 0.25 ? "¼×" : s === 0.5 ? "½×" : "1×"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export const clampStacks = (n: number) => Math.min(FULL_STACKS, Math.max(1, n));
