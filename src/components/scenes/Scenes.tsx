// The GM screen's Scenes menu (shared/scenes.ts): the running order with Next scene, a preview of
// what a scene will change before it plays, one-step undo, and the scene editor.
import { refHealth, type Combatant } from "../../../shared/encounters.ts";
import { ArrowDown, ArrowUp, Play, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import type { NpcTemplate } from "../../../shared/character.ts";
import { cleanEncounter, encounterPlacement } from "../../../shared/encounters.ts";
import { canPopup, entryPopup, type LibraryEntry } from "../../../shared/library.ts";
import { POPUP_TEXT_MAX } from "../../../shared/popups.ts";
import { cleanScene, nextScene, sceneFromTable, scenePreview, type Scene } from "../../../shared/scenes.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { useStatFormulas } from "../../api.ts";
import { placeable } from "../library/EncounterParts.tsx";
import { useGmLibrary, type Entries } from "../library/LibraryParts.tsx";
import { libraryLookup } from "../library/RollTableParts.tsx";

type Act = (a: TableAction) => boolean;

/** The playScene action, with what the scene needs from the library. */
function playAction(scene: Scene, table: TableState, entries: Entries | undefined, kit: { templates: Record<string, NpcTemplate> | undefined; formulas: ReturnType<typeof useStatFormulas>; party: Combatant[] }): TableAction {
  const entry = scene.entryId ? entries?.[scene.entryId] : undefined;
  const enc = scene.encounterId ? entries?.[scene.encounterId] : undefined;
  const popup = entry && canPopup(entry) ? entryPopup(entry, POPUP_TEXT_MAX) : undefined;
  let encounter: Extract<TableAction, { type: "playScene" }>["encounter"];
  if (enc?.kind === "encounter") {
    const { type: _t, ...rest } = encounterPlacement(cleanEncounter(enc.encounter), {
      entryId: scene.encounterId!,
      name: enc.name,
      table,
      templates: placeable(kit.templates, kit.formulas),
      lookup: libraryLookup(entries),
      party: kit.party,
      refHp: refHealth(kit.formulas),
    }).action;
    encounter = rest;
  }
  return {
    type: "playScene",
    sceneId: scene.id,
    ...(popup ? { popup: { title: popup.title, text: popup.text, ...(popup.image ? { image: popup.image } : {}) } } : {}),
    ...(encounter ? { encounter } : {}),
  };
}

export function GmScenesMenu({ gameId, table, act, templates, party }: { gameId: string; table: TableState; act: Act; templates: Record<string, NpcTemplate> | undefined; party: Combatant[] }) {
  const entries = useGmLibrary(gameId);
  const formulas = useStatFormulas(gameId);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const scenes = table.scenes ?? [];
  const next = nextScene(table);
  const last = table.sceneLast;
  const names = (id: string) => entries?.[id]?.name;
  const play = (s: Scene) => {
    if (act(playAction(s, table, entries, { templates, formulas, party }))) setPreviewing(null);
  };
  const groups = useMemo(() => {
    const out: { group: string; list: { scene: Scene; index: number }[] }[] = [];
    scenes.forEach((scene, index) => {
      const g = scene.group ?? "";
      const at = out.at(-1);
      if (at && at.group === g) at.list.push({ scene, index });
      else out.push({ group: g, list: [{ scene, index }] });
    });
    return out;
  }, [scenes]);
  const editingScene = scenes.find((s) => s.id === editing);

  return (
    <div className="scenes-menu">
      {last && (
        <div className="scene-last">
          <p className="small">
            Played <strong>{last.name}</strong>.{" "}
            {last.canUndo && (
              <button type="button" className="link small" onClick={() => act({ type: "undoScene" })}>
                Undo
              </button>
            )}
          </p>
          {last.warnings?.length ? (
            <ul className="scene-warnings small">
              {last.warnings.map((w) => (
                <li key={w}><TriangleAlert aria-hidden="true" /> Skipped. {w}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {next && (
        <button type="button" className="big-button scene-next" onClick={() => setPreviewing(previewing === next.id ? null : next.id)}>
          Next scene: {next.name}
        </button>
      )}
      {previewing && scenes.find((s) => s.id === previewing) && (
        <Preview scene={scenes.find((s) => s.id === previewing)!} table={table} names={names} loading={!entries} onPlay={play} onCancel={() => setPreviewing(null)} />
      )}

      {!scenes.length && <p className="muted small">A scene switches the map, fog, music and clocks, shows a handout and places an encounter, all in one click. Put them in order for the session.</p>}
      {groups.map(({ group, list }, gi) => (
        <section key={`${group}-${gi}`} className="scene-group">
          {group && <h4>{group}</h4>}
          <ol className="plain scene-list">
            {list.map(({ scene, index }) => (
              <li key={scene.id} className={"scene-row" + (table.sceneAt === scene.id ? " current" : "")}>
                <button type="button" className="sound-play" title="Preview and play" aria-label={`Play ${scene.name}`} onClick={() => setPreviewing(previewing === scene.id ? null : scene.id)}>
                  <Play aria-hidden="true" />
                </button>
                <span className="scene-name">
                  {scene.name}
                  {table.sceneAt === scene.id && <span className="muted small"> · last played</span>}
                </span>
                <button type="button" className="icon small" aria-label="Move up" disabled={index === 0} onClick={() => act({ type: "moveScene", sceneId: scene.id, to: index - 1 })}>
                  <ArrowUp aria-hidden="true" />
                </button>
                <button type="button" className="icon small" aria-label="Move down" disabled={index === scenes.length - 1} onClick={() => act({ type: "moveScene", sceneId: scene.id, to: index + 1 })}>
                  <ArrowDown aria-hidden="true" />
                </button>
                <button type="button" className="small" onClick={() => setEditing(editing === scene.id ? null : scene.id)}>
                  {editing === scene.id ? "Close" : "Edit"}
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {editingScene && <SceneEditor key={editingScene.id} scene={editingScene} table={table} entries={entries} act={act} onDone={() => setEditing(null)} />}
      <div className="row wrap">
        <button
          type="button"
          onClick={() => {
            const s = cleanScene({ name: "New scene", group: scenes.at(-1)?.group });
            if (act({ type: "saveScene", scene: s })) setEditing(s.id);
          }}
        >
          + Scene
        </button>
        <button
          type="button"
          title="A scene with the map, fog, playlists and shown clocks as they are now"
          onClick={() => {
            const s = sceneFromTable(table, table.map.name);
            if (act({ type: "saveScene", scene: { ...s, ...(scenes.at(-1)?.group ? { group: scenes.at(-1)!.group } : {}) } })) setEditing(s.id);
          }}
        >
          Save current as scene
        </button>
      </div>
    </div>
  );
}

function Preview({ scene, table, names, loading, onPlay, onCancel }: { scene: Scene; table: TableState; names: (id: string) => string | undefined; loading: boolean; onPlay: (s: Scene) => void; onCancel: () => void }) {
  const { changes, warnings } = scenePreview(scene, table, names);
  return (
    <div className="scene-preview">
      <h4>{scene.name}</h4>
      {changes.length > 0 && (
        <ul className="small">
          {changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      {!loading && warnings.length > 0 && (
        <ul className="scene-warnings small">
          {warnings.map((w) => (
            <li key={w}><TriangleAlert aria-hidden="true" /> {w}</li>
          ))}
        </ul>
      )}
      {scene.notes && <p className="muted small scene-notes">{scene.notes}</p>}
      <div className="row wrap">
        <button type="button" className="big-button" disabled={loading} onClick={() => onPlay(scene)}>
          {loading ? "Loading the library…" : "Play scene"}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function SceneEditor({ scene, table, entries, act, onDone }: { scene: Scene; table: TableState; entries: Entries | undefined; act: Act; onDone: () => void }) {
  const [s, setS] = useState<Scene>(scene);
  const set = (patch: Partial<Scene>) => setS(cleanScene({ ...s, ...patch }));
  const maps = [{ id: table.map.id ?? "", name: table.map.name }, ...Object.values(table.maps ?? {}).map((m) => ({ id: m.id, name: m.name }))].filter((m) => m.id);
  const playlists = table.sound?.playlists ?? [];
  const list = (pred: (e: LibraryEntry) => boolean) =>
    Object.entries(entries ?? {})
      .filter(([, e]) => pred(e))
      .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const shows = list((e) => canPopup(e));
  const encounters = list((e) => e.kind === "encounter");
  const missing = (id: string | undefined, known: { id: string }[] | [string, unknown][]) => !!id && !known.some((k) => (Array.isArray(k) ? k[0] : k.id) === id);
  return (
    <form
      className="scene-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (act({ type: "saveScene", scene: s })) onDone();
      }}
    >
      <div className="row wrap">
        <label className="scene-field">
          <span className="small muted">Name</span>
          <input value={s.name} maxLength={60} onChange={(e) => setS({ ...s, name: e.target.value })} />
        </label>
        <label className="scene-field">
          <span className="small muted">Group</span>
          <input value={s.group ?? ""} maxLength={40} placeholder="Act 1" onChange={(e) => setS({ ...s, group: e.target.value || undefined })} />
        </label>
      </div>
      <div className="row wrap">
        <label className="inline small">
          Map
          <select value={s.mapId ?? ""} onChange={(e) => set({ mapId: e.target.value || undefined })}>
            <option value="">Keep the map</option>
            {missing(s.mapId, maps) && <option value={s.mapId}>(deleted map)</option>}
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="inline small">
          Fog
          <select value={s.fog ?? ""} onChange={(e) => set({ fog: (e.target.value || undefined) as Scene["fog"] })}>
            <option value="">Keep it</option>
            <option value="cover">Cover the map</option>
            <option value="clear">Clear it</option>
          </select>
        </label>
      </div>
      <div className="row wrap">
        {(["music", "ambience"] as const).map((layer) => (
          <label key={layer} className="inline small">
            {layer === "music" ? "Music" : "Ambience"}
            <select value={s[layer] ?? ""} onChange={(e) => set({ [layer]: e.target.value || undefined })}>
              <option value="">Keep playing</option>
              {missing(s[layer], playlists) && <option value={s[layer]}>(deleted playlist)</option>}
              {playlists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="inline small" title="Fade out a layer this scene doesn't set">
          <input type="checkbox" checked={!!s.silence} onChange={(e) => set({ silence: e.target.checked || undefined })} /> Fade out the rest
        </label>
      </div>
      <div className="row wrap">
        <label className="inline small">
          Show players
          <select value={s.entryId ?? ""} onChange={(e) => set({ entryId: e.target.value || undefined })}>
            <option value="">Nothing</option>
            {entries && missing(s.entryId, shows) && <option value={s.entryId}>(deleted entry)</option>}
            {shows.map(([id, e]) => (
              <option key={id} value={id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <label className="inline small">
          Encounter
          <select value={s.encounterId ?? ""} onChange={(e) => set({ encounterId: e.target.value || undefined })}>
            <option value="">None</option>
            {entries && missing(s.encounterId, encounters) && <option value={s.encounterId}>(deleted encounter)</option>}
            {encounters.map(([id, e]) => (
              <option key={id} value={id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        {s.encounterId && (
          <label className="inline small">
            <input type="checkbox" checked={!!s.startCombat} onChange={(e) => set({ startCombat: e.target.checked || undefined })} /> Start combat
          </label>
        )}
      </div>
      {(table.clocks?.length ?? 0) > 0 && (
        <fieldset className="scene-clocks">
          <legend className="small muted">Show clocks</legend>
          {table.clocks!.map((c) => (
            <label key={c.id} className="inline small">
              <input
                type="checkbox"
                checked={!!s.clocks?.includes(c.id)}
                onChange={(e) => set({ clocks: e.target.checked ? [...(s.clocks ?? []), c.id] : (s.clocks ?? []).filter((x) => x !== c.id) })}
              />{" "}
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      <label className="scene-field">
        <span className="small muted">Notes for you</span>
        <textarea rows={2} value={s.notes ?? ""} maxLength={2000} onChange={(e) => setS({ ...s, notes: e.target.value || undefined })} />
      </label>
      <div className="row wrap">
        <button type="submit" className="big-button">
          Save scene
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="link small danger" onClick={() => act({ type: "removeScene", sceneId: s.id }) && onDone()}>
          Delete scene
        </button>
      </div>
    </form>
  );
}
