// How the Enemy autopilot plays this character (shared/behavior.ts): a preset, six traits, who it goes
// after, and notes on its Pages. Saved on the template; a template without one plays Balanced.
import { BEHAVIOR_PRESETS, PAGE_HINTS, TARGET_PRIORITIES, TRAITS, priorityOf, traitsOf, type Behavior, type PageHint, type TargetPriority, type Trait } from "../../../shared/behavior.ts";
import type { NpcTemplate } from "../../../shared/character.ts";
import { npcPages } from "../../../shared/ruleset.ts";
import { RangeInput } from "../RangeInput.tsx";

export function BehaviorEditor({ t, update }: { t: NpcTemplate; update: (fn: (d: NpcTemplate) => void) => void }) {
  const b: Behavior = t.behavior ?? { preset: "balanced" };
  const traits = traitsOf(b);
  const presetTraits = traitsOf({ preset: b.preset });
  const set = (fn: (b: Behavior) => void) =>
    update((d) => {
      const next: Behavior = structuredClone(d.behavior ?? { preset: "balanced" });
      fn(next);
      if (next.traits && !Object.keys(next.traits).length) delete next.traits;
      if (next.pageHints && !Object.keys(next.pageHints).length) delete next.pageHints;
      d.behavior = next;
    });
  const preset = BEHAVIOR_PRESETS.find((p) => p.value === b.preset) ?? BEHAVIOR_PRESETS[0];
  const pages = npcPages(t).map((x) => x.page);
  return (
    <details className="enemy-pages npc-behavior">
      <summary>
        Autopilot behaviour <span className="muted small">· {preset.label}</span>
      </summary>
      <p className="muted small">
        How the Enemy autopilot plays this character on your GM screen: it suggests each step and waits for your click. The
        autopilot needs Enemy autopilot on in Game settings.
      </p>
      <label className="field">
        <span>Plays like</span>
        <select aria-label="Behaviour preset" value={b.preset} onChange={(e) => set((x) => void ((x.preset = e.target.value as Behavior["preset"]), delete x.traits, delete x.priority))}>
          {BEHAVIOR_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <span className="muted small">{preset.hint}</span>
      </label>
      <div className="behavior-traits">
        {TRAITS.map((tr) => (
          <label key={tr.value} className="behavior-trait">
            <span className="row-between">
              <strong className="small">{tr.label}</strong>
              <span className="muted small">
                {traits[tr.value]}
                {traits[tr.value] !== presetTraits[tr.value] && (
                  <button type="button" className="link small" onClick={(e) => (e.preventDefault(), set((x) => void delete x.traits?.[tr.value]))}>
                    {" "}
                    Reset
                  </button>
                )}
              </span>
            </span>
            <RangeInput
              min={0}
              max={10}
              step={1}
              aria-label={tr.label}
              value={traits[tr.value]}
              onChange={(e) => set((x) => void ((x.traits ??= {})[tr.value as Trait] = Number(e.target.value)))}
            />
            <span className="row-between muted small">
              <span>{tr.low}</span>
              <span>{tr.high}</span>
            </span>
          </label>
        ))}
      </div>
      <label className="field">
        <span>Goes after first</span>
        <select aria-label="Target priority" value={priorityOf(b)} onChange={(e) => set((x) => void (x.priority = e.target.value as TargetPriority))}>
          {TARGET_PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="inline small">
        <input type="checkbox" checked={b.avoidDown !== false} onChange={(e) => set((x) => void (e.target.checked ? delete x.avoidDown : (x.avoidDown = false)))} />
        Leave Knocked Out characters alone
      </label>
      {pages.length > 0 && (
        <div className="behavior-pages">
          <strong className="small">Its Pages</strong>
          <span className="muted small">{PAGE_HINTS.map((h) => `${h.label}: ${h.hint.toLowerCase()}`).join(". ")}.</span>
          {pages.map((p) => (
            <label key={p.id} className="row-between small">
              <span>{p.name || "Page"}</span>
              <select aria-label={`How it uses ${p.name || "this Page"}`} value={b.pageHints?.[p.id] ?? ""} onChange={(e) => set((x) => void (e.target.value ? ((x.pageHints ??= {})[p.id] = e.target.value as PageHint) : delete x.pageHints?.[p.id]))}>
                <option value="">Whenever it's best</option>
                {PAGE_HINTS.map((h) => (
                  <option key={h.value} value={h.value} title={h.hint}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </details>
  );
}
