// The VFX Studio (GM only; design/vfx-studio): the game's VFX on a shelf by kind, and the one picked
// in an editor with an always-on stage (scenes), a timeline of layers, an inspector, and tabs for
// where it plays, an Attack set's variants and its settings. Saved per game, shortly after each change.
import { ChevronLeft, Redo2, Undo2, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { collection, deleteDoc, doc, setDoc } from "firebase/firestore";
import { entriesOf, useEffectLibrary } from "../components/effects/library.tsx";
import type { EffectDef } from "../../shared/effects.ts";
import type { GameDoc } from "../../shared/types.ts";
import { cleanLayer, cleanVfx, copyVfx, FULL_STACKS, MAX_LAYERS, moveLayer, newLayer, type VariantKey, type VfxDef, type VfxLayer, type VfxLayerType } from "../../shared/vfx.ts";
import { KIND_INFO, kindOf, variantDef, type StudioScene } from "../../shared/vfxStudio.ts";
import { newId } from "../../shared/id.ts";
import { useAuth, useDoc } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, gameCrumbs } from "../components/shell/GameShell.tsx";
import { NewButton } from "../components/shell/NewButton.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { useVfxLibrary } from "../components/vfx/useVfx.ts";
import { db, friendlyError } from "../firebase.ts";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { Shelf, Thumb } from "../components/vfx/studio/Shelf.tsx";
import { passMs, sceneFor, Stage } from "../components/vfx/studio/Stage.tsx";
import { Timeline } from "../components/vfx/studio/Timeline.tsx";
import { LayerInspector, ScreenInspector, Shortcuts, WeightMeter } from "../components/vfx/studio/Inspector.tsx";
import { VariantInspector, VariantRows } from "../components/vfx/studio/Variants.tsx";
import { WherePlays } from "../components/vfx/studio/WherePlays.tsx";
import { SettingsTab } from "../components/vfx/studio/SettingsTab.tsx";
import { NewVfxDialog } from "../components/vfx/studio/NewVfxDialog.tsx";
import { useHistory } from "../components/vfx/studio/useHistory.ts";
import { Slider } from "../components/vfx/studio/Controls.tsx";
import "../components/vfx/studio/studio.css";

const SAVE_DELAY_MS = 500;
type Tab = "design" | "where" | "variants" | "settings";

/** A copied layer, kept on this device only (pasted into another VFX). */
const CLIP_KEY = "solp.vfxLayerClip";
function readClip(): VfxLayer | null {
  try {
    const raw = localStorage.getItem(CLIP_KEY);
    return raw ? cleanLayer(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
function writeClip(l: VfxLayer) {
  try {
    localStorage.setItem(CLIP_KEY, JSON.stringify(l));
  } catch {
    // Private browsing: copy just doesn't work.
  }
}

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName)) && (t as HTMLInputElement).type !== "range" && (t as HTMLInputElement).type !== "checkbox";
};

interface EditorProps {
  gameId: string;
  game: GameDoc;
  id: string;
  def: VfxDef;
  library: Record<string, VfxDef>;
  statuses: [string, EffectDef][];
  dice: [string, EffectDef][];
  passives: [string, EffectDef][];
  onDuplicate: (d: VfxDef) => void;
  onDelete: () => void;
  onBack: () => void;
}

function StudioEditor({ gameId, game, id, def, library, statuses, dice, passives, onDuplicate, onDelete, onBack }: EditorProps) {
  const h = useHistory(def);
  const d = h.value;
  const [status, setStatus] = useState("Saved");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  const [tab, setTab] = useState<Tab>("design");
  const [scene, setScene] = useState<StudioScene>(() => sceneFor(def));
  const [selected, setSelected] = useState<string | null>(null);
  const [variant, setVariantKey] = useState<VariantKey>("slash");
  const [playing, setPlaying] = useState(true);
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [seek, setSeek] = useState<number | null>(null);
  const [replay, setReplay] = useState(0);
  const [solo, setSolo] = useState<Set<string>>(new Set());
  const [muted, setMuted] = useState<Set<string>>(new Set());
  const [snap, setSnap] = useState(true);
  const [stacks, setStacks] = useState(3);
  const [sound, setSound] = useState(false);
  const [clip, setClip] = useState<VfxLayer | null>(readClip);

  // Someone else's change (another screen) comes in; our own saves coming back keep the undo steps.
  const same = (a: VfxDef, b: VfxDef) => JSON.stringify({ ...cleanVfx(a), updatedAt: 0 }) === JSON.stringify({ ...cleanVfx(b), updatedAt: 0 });
  useEffect(() => {
    if (!dirty.current && !same(def, h.value)) h.reset(def);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = useCallback(
    (next: VfxDef) => {
      dirty.current = true;
      setStatus("Saving…");
      clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        try {
          await setDoc(doc(db, "games", gameId, "vfx", id), cleanVfx({ ...next, updatedAt: Date.now() }));
          dirty.current = false;
          setStatus("Saved");
        } catch (err) {
          setStatus(friendlyError(err));
        }
      }, SAVE_DELAY_MS);
    },
    [gameId, id],
  );
  const update = (next: VfxDef) => {
    // A field losing focus re-sends what it already shows: not a change, not an undo step.
    if (same(next, h.value)) return;
    h.set(next);
    save(next);
  };
  const undo = () => {
    const prev = h.undo();
    if (prev) save(prev);
  };
  const redo = () => {
    const next = h.redo();
    if (next) save(next);
  };

  const layer = d.layers.find((l) => l.id === selected) ?? null;
  const setLayer = (l: VfxLayer) => update({ ...d, layers: d.layers.map((x) => (x.id === l.id ? l : x)) });
  const addLayer = (l: VfxLayer) => {
    if (d.layers.length >= MAX_LAYERS) return;
    if (l.type === "motion" && d.layers.some((x) => x.type === "motion")) return;
    update({ ...d, layers: [...d.layers, l] });
    setSelected(l.id);
  };
  const duplicateLayer = (l: VfxLayer) => addLayer({ ...l, id: newId() });
  const removeLayer = (l: VfxLayer) => {
    update({ ...d, layers: d.layers.filter((x) => x.id !== l.id) });
    setSelected(null);
  };
  const copyLayer = (l: VfxLayer) => {
    writeClip(l);
    setClip(l);
  };
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, lid: string) => {
    const next = new Set(set);
    if (next.has(lid)) next.delete(lid);
    else next.add(lid);
    setter(next);
  };

  // What the stage plays: the variant on the Variants tab, else the VFX with solo and mute.
  const preview = useMemo(() => {
    if (tab === "variants") return variantDef(d, variant) ?? { ...d, layers: [] };
    if (!solo.size && !muted.size) return d;
    return { ...d, layers: d.layers.filter((l) => !muted.has(l.id) && (!solo.size || solo.has(l.id))) };
  }, [d, tab, variant, solo, muted]);
  const stageScene: StudioScene = tab === "variants" && scene !== "phone" ? "clash" : scene;
  const total = passMs(preview, stageScene, stageScene === "ego");

  // Keyboard: Space plays, arrows step, Ctrl+Z undoes, D duplicates the layer, Ctrl+C/V copy a layer.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e: KeyboardEvent) => {
    if (typing(e) || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === " " && !mod) {
      if ((e.target as HTMLElement)?.tagName === "BUTTON") return;
      e.preventDefault();
      if (playing) setPlaying(false);
      else {
        if (time >= total - 1) setReplay((r) => r + 1);
        setPlaying(true);
      }
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !mod) {
      if ((e.target as HTMLElement)?.getAttribute("role") === "slider" || (e.target as HTMLElement)?.getAttribute("role") === "radio") return;
      e.preventDefault();
      setSeek(Math.max(0, Math.min(total, time + (e.key === "ArrowRight" ? 100 : -100))) + Math.random() * 0.001);
    } else if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (!mod && e.key.toLowerCase() === "d" && layer && tab === "design") {
      e.preventDefault();
      duplicateLayer(layer);
    } else if (mod && e.key.toLowerCase() === "c" && layer && tab === "design" && !window.getSelection()?.toString()) {
      copyLayer(layer);
    } else if (mod && e.key.toLowerCase() === "v" && clip && tab === "design") {
      e.preventDefault();
      addLayer({ ...clip, id: newId() });
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const kind = kindOf(d);
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: "design", label: "Design" },
    { value: "where", label: "Where it plays", count: d.statuses.length || undefined },
    { value: "variants", label: "Variants", count: d.variants ? Object.keys(d.variants).length : undefined },
    { value: "settings", label: "Settings" },
  ];
  const stage = (
    <Stage
      def={preview}
      scene={stageScene}
      onScene={(s) => {
        setScene(s);
        setReplay((r) => r + 1);
      }}
      replay={replay}
      onTime={(t) => setTime(t)}
      seek={seek}
      stacks={stacks}
      sound={sound}
      title={d.cinematic?.title || d.name}
      onUser={tab === "variants" && (variant === "block" || variant === "evade" || variant === "won")}
      playing={playing}
      onPlaying={setPlaying}
      loop={loop}
      onLoop={setLoop}
      speed={speed}
      onSpeed={setSpeed}
      corner={
        <>
          {d.play === "loop" && stageScene === "token" && (
            <span className="studio-stacks">
              <Slider label="Stacks" value={stacks} min={1} max={FULL_STACKS} step={1} onChange={setStacks} />
            </span>
          )}
          {d.layers.some((l) => l.type === "sound") && (
            <button type="button" className={"chip" + (sound ? " active" : "")} aria-pressed={sound} onClick={() => setSound(!sound)} title="Play the Sound layers here">
              {sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />} Sound
            </button>
          )}
        </>
      }
    />
  );
  const full = tab === "where" || tab === "settings";
  return (
    <div className={"studio-editor tab-" + tab}>
      <header className="studio-head">
        <button type="button" className="icon studio-back" aria-label="All VFX" onClick={onBack}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <Thumb def={d} />
        <input className="studio-name" aria-label="Name" value={d.name} maxLength={60} onChange={(e) => update({ ...d, name: e.target.value })} />
        <span className="studio-kind-tag">{KIND_INFO[kind].label}</span>
        {d.perHit && <span className="studio-kind-tag set">Attack set</span>}
        <span className={"save-state " + (status === "Saved" ? "saved" : "")} role="status">
          {status}
        </span>
        <span className="studio-spacer" />
        <button type="button" className="icon" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!h.canUndo} onClick={undo}>
          <Undo2 aria-hidden="true" />
        </button>
        <button type="button" className="icon" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!h.canRedo} onClick={redo}>
          <Redo2 aria-hidden="true" />
        </button>
        <button type="button" onClick={() => onDuplicate(d)}>
          Duplicate
        </button>
        <Link className="button" to={`/games/${gameId}/packages`} title="Share it in a package or on the Workshop">
          Publish
        </Link>
        <ConfirmButton className="danger" confirmLabel="Delete?" confirmHint="Everything it plays on keeps working, without it" ms={3000} onConfirm={onDelete}>
          Delete
        </ConfirmButton>
      </header>
      <nav className="studio-tabs" role="tablist" aria-label="VFX">
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            className={tab === t.value ? "active" : ""}
            onClick={() => {
              setTab(t.value);
              setReplay((r) => r + 1);
            }}
          >
            {t.label}
            {t.count ? <span className="studio-count on">{t.count}</span> : null}
          </button>
        ))}
      </nav>
      {full ? (
        <div className="studio-full">
          {tab === "where" ? (
            <WherePlays gameId={gameId} game={game} id={id} def={d} statuses={statuses} dice={dice} passives={passives} onChange={update} />
          ) : (
            <div className="studio-settings-grid">
              <SettingsTab def={d} onChange={update} />
              <div className="studio-settings-stage">{stage}</div>
            </div>
          )}
        </div>
      ) : (
        <div className="studio-work">
          <div className="studio-center">
            {stage}
            {tab === "design" ? (
              <Timeline
                def={d}
                total={total}
                time={time}
                selected={selected}
                onSelect={setSelected}
                onChange={update}
                onSeek={(ms) => setSeek(ms + Math.random() * 0.001)}
                solo={solo}
                muted={muted}
                onSolo={(lid) => toggle(solo, setSolo, lid)}
                onMute={(lid) => toggle(muted, setMuted, lid)}
                onAdd={(t: VfxLayerType) => addLayer(newLayer(t, d.layers.find((l) => l.type !== "motion" && l.type !== "sound")?.color))}
                onPaste={clip ? () => addLayer({ ...clip, id: newId() }) : undefined}
                snap={snap}
                onSnap={setSnap}
              />
            ) : (
              <VariantRows
                def={d}
                selected={variant}
                onSelect={(k) => {
                  setVariantKey(k);
                  setReplay((r) => r + 1);
                }}
                onChange={update}
              />
            )}
          </div>
          <aside className="studio-insp" aria-label="Inspector">
            {tab === "variants" ? (
              <VariantInspector def={d} k={variant} library={library} onChange={update} />
            ) : layer ? (
              <LayerInspector
                key={layer.id}
                gameId={gameId}
                def={d}
                layer={layer}
                onChange={setLayer}
                onMove={(dir) => update(moveLayer(d, layer.id, dir))}
                onDuplicate={() => duplicateLayer(layer)}
                onRemove={() => removeLayer(layer)}
                onCopy={() => copyLayer(layer)}
              />
            ) : (
              <ScreenInspector def={d} onChange={update} />
            )}
            <WeightMeter def={d} />
            <Shortcuts />
          </aside>
        </div>
      )}
    </div>
  );
}

export function Vfx() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const own = useVfxLibrary(isGm ? id : null);
  const effectLibrary = useEffectLibrary(isGm ? id : null, true);
  const statuses = useMemo(() => entriesOf(effectLibrary, "status"), [effectLibrary]);
  const dice = useMemo(() => entriesOf(effectLibrary, "die"), [effectLibrary]);
  const passives = useMemo(() => [...entriesOf(effectLibrary, "passive"), ...entriesOf(effectLibrary, "proficiency")].filter(([, e]) => e.rules?.length), [effectLibrary]);
  // ?open=<id> (from the Campaign library) opens that one straight away.
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("open"));
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");

  const library = own ?? {};
  const first = useMemo(() => Object.entries(own ?? {}).sort((a, b) => (a[1].name ?? "").localeCompare(b[1].name ?? ""))[0]?.[0] ?? null, [own]);
  // On a wide screen the first VFX opens straight away; on a phone the shelf shows first.
  const wide = typeof matchMedia !== "function" || !matchMedia("(max-width: 760px)").matches;
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (!autoOpened && own && wide && !selected && first) {
      setSelected(first);
      setAutoOpened(true);
    }
  }, [own, first, selected, wide, autoOpened]);

  if (game.loading) return <PageLoader />;
  if (!isGm) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only the GM can make VFX.</p>
          <Link to={`/games/${id}`}>Back</Link>
        </main>
      </>
    );
  }
  const effectName = (sid: string) => effectLibrary[sid]?.name;
  const whereLabel = (d: VfxDef) => {
    const names = d.statuses.map(effectName).filter(Boolean);
    return names.length ? `On ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}` : "Picked on Pages, gear or maps";
  };
  const create = async (from: VfxDef) => {
    const ref = doc(collection(db, "games", id, "vfx"));
    try {
      await setDoc(ref, cleanVfx({ ...from, updatedAt: Date.now() }));
      setSelected(ref.id);
      setAdding(false);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };
  const current = selected && own?.[selected] ? selected : null;
  const def = current ? cleanVfx(own![current]) : undefined;
  const crumbs = gameCrumbs(id, game.data!.name, "Prep");

  return (
    <GameShell gameId={id} iconRail>
      <main className={"vfx-page studio" + (current ? " has-open" : "")}>
        <Shelf
          library={library}
          selected={current}
          onSelect={setSelected}
          whereLabel={whereLabel}
          head={
            <div className="studio-shelf-head">
              <nav className="page-crumbs" aria-label="You are here">
                {crumbs.map((c, i) => (
                  <span key={i}>
                    {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
                    <span className="page-crumb-sep" aria-hidden="true">
                      ›
                    </span>
                  </span>
                ))}
              </nav>
              <div className="row-between">
                <h1>{PLACE_NAMES.vfx}</h1>
                <NewButton label="New" choices={[{ label: "VFX", onPick: () => setAdding(true) }]} />
              </div>
              {message && (
                <p className="error small" role="status">
                  {message}
                </p>
              )}
            </div>
          }
        />
        <section className="studio-main">
          {current && def ? (
            <StudioEditor
              key={current}
              gameId={id}
              game={game.data!}
              id={current}
              def={def}
              library={library}
              statuses={statuses}
              dice={dice}
              passives={passives}
              onDuplicate={(d) => void create(copyVfx(d))}
              onBack={() => setSelected(null)}
              onDelete={async () => {
                await deleteDoc(doc(db, "games", id, "vfx", current)).catch((e) => setMessage(friendlyError(e)));
                setSelected(null);
              }}
            />
          ) : (
            <div className="studio-welcome">
              <h2>VFX Studio</h2>
              <p className="muted">Looks for attacks, E.G.O., items, status effects and the map, built from layers on a timeline. Make one once, then play it anywhere.</p>
              <button type="button" className="primary" onClick={() => setAdding(true)}>
                New VFX
              </button>
            </div>
          )}
        </section>
        {adding && <NewVfxDialog library={library} onCreate={(d) => void create(d)} onClose={() => setAdding(false)} />}
      </main>
    </GameShell>
  );
}
