// The Studio's Settings tab: what the VFX is for, how it plays, the Attack set switch, the E.G.O.
// cinematic, and its share code.
import { useState } from "react";
import { CINEMATIC_DEFAULT, MAX_CINEMATIC_SECONDS, MAX_DIM, MIN_CINEMATIC_SECONDS, PLAY_OPTIONS, VFX_KINDS, type Cinematic, type VfxDef } from "../../../../shared/vfx.ts";
import { encodeVfx, KIND_INFO, kindOf } from "../../../../shared/vfxStudio.ts";
import { CopyButton } from "../../CopyButton.tsx";
import { Choice, Color, percent, Slider } from "./Controls.tsx";
import { Section } from "./Inspector.tsx";

export function CinematicEditor({ def, onChange }: { def: VfxDef; onChange: (d: VfxDef) => void }) {
  const c = def.cinematic;
  const set = (patch: Partial<Cinematic>) => onChange({ ...def, cinematic: { ...(c ?? CINEMATIC_DEFAULT), ...patch } });
  if (!c) {
    return (
      <div className="studio-callout">
        <p className="small">An E.G.O. cinematic plays before the Page resolves: the map dims, a band sweeps in with the Page's name and a line, then the hit. Each person can turn cinematics off for their own screens in Account settings.</p>
        <button type="button" className="chip" onClick={() => onChange({ ...def, kind: def.kind ?? "ego", cinematic: { ...CINEMATIC_DEFAULT } })}>
          Add a cinematic
        </button>
      </div>
    );
  }
  return (
    <>
      <Slider label="Length" value={c.seconds} min={MIN_CINEMATIC_SECONDS} max={MAX_CINEMATIC_SECONDS} step={0.1} show={(n) => `${n}s`} onChange={(seconds) => set({ seconds })} />
      <Choice
        label="Comes in from"
        value={c.from}
        options={[
          { value: "right", label: "The right" },
          { value: "left", label: "The left" },
          { value: "top", label: "The top" },
        ]}
        onChange={(from) => set({ from })}
      />
      <Slider label="Tilt" value={c.tilt} min={-30} max={30} step={1} show={(n) => `${n}°`} onChange={(tilt) => set({ tilt })} />
      <div className="row wrap">
        <Color label="Band" value={c.colors[0]} onChange={(v) => set({ colors: [v, c.colors[1], c.colors[2]] })} />
        <Color label="Fade" value={c.colors[1]} onChange={(v) => set({ colors: [c.colors[0], v, c.colors[2]] })} />
        <Color label="Edge" value={c.colors[2]} onChange={(v) => set({ colors: [c.colors[0], c.colors[1], v] })} />
      </div>
      <label className="row small">
        <input type="checkbox" checked={c.lines} onChange={(e) => set({ lines: e.target.checked })} /> Speed lines
      </label>
      <Slider label="Dim the map" value={c.dim} min={0} max={MAX_DIM} step={0.05} show={percent} onChange={(dim) => set({ dim })} />
      <label className="field">
        <span>Title</span>
        <input value={c.title ?? ""} maxLength={60} placeholder="The Page's name" onChange={(e) => set({ title: e.target.value || undefined })} />
      </label>
      <label className="field">
        <span>Line they say</span>
        <input value={c.line ?? ""} maxLength={80} placeholder="None" onChange={(e) => set({ line: e.target.value || undefined })} />
      </label>
      <Choice
        label="Lettering"
        value={c.font ?? ("" as never)}
        options={[
          { value: "" as never, label: "The theme's" },
          { value: "brush", label: "Brush" },
          { value: "stencil", label: "Stencil" },
        ]}
        onChange={(font) => set({ font: font || undefined })}
      />
      <p className="muted small">The cut-in shows the character's portrait unless the band has a picture of its own.</p>
      <button
        type="button"
        className="link small"
        onClick={() => {
          const { cinematic: _c, ...rest } = def;
          onChange(rest);
        }}
      >
        Remove the cinematic
      </button>
    </>
  );
}

export function SettingsTab({ def, onChange }: { def: VfxDef; onChange: (d: VfxDef) => void }) {
  const kind = kindOf(def);
  const [code, setCode] = useState<string | null>(null);
  return (
    <div className="studio-settings">
      <Section title="What it's for">
        <div className="studio-kinds" role="radiogroup" aria-label="Kind">
          {VFX_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={"chip" + (kind === k ? " active" : "")} title={KIND_INFO[k].hint} onClick={() => onChange({ ...def, kind: k })}>
              {KIND_INFO[k].label}
            </button>
          ))}
        </div>
        <p className="muted small">Sets where it's filed and the scene it opens in. It can still play anywhere.</p>
      </Section>
      <Section title="How it plays">
        <Choice label="On status effects, it plays" value={def.play} options={PLAY_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} onChange={(play) => onChange({ ...def, play })} />
        <label className="row small">
          <input type="checkbox" checked={!!def.scaleWithStacks} onChange={(e) => onChange({ ...def, scaleWithStacks: e.target.checked || undefined })} /> Stronger with more stacks
        </label>
        <label className="row small">
          <input type="checkbox" checked={def.target === "them"} onChange={(e) => onChange({ ...def, target: e.target.checked ? "them" : undefined })} /> On a Page, Weapon or Dice effect: plays on the target, not the user
        </label>
        <label className="row small">
          <input type="checkbox" checked={!!def.perHit} onChange={(e) => onChange({ ...def, perHit: e.target.checked || undefined })} /> Attack set: plays on each die as it lands, with a look per die kind (Variants)
        </label>
      </Section>
      <Section title="E.G.O. cinematic" open={kind === "ego" || !!def.cinematic}>
        <CinematicEditor def={def} onChange={onChange} />
      </Section>
      <Section title="Share code" open={false}>
        <p className="muted small">A code anyone can paste into New VFX in their own game. Linked effects don't go with it.</p>
        {code ? (
          <div className="studio-code">
            <textarea readOnly value={code} rows={3} aria-label="Share code" onFocus={(e) => e.currentTarget.select()} />
            <CopyButton text={code} label="Copy code" />
          </div>
        ) : (
          <button type="button" className="chip" onClick={() => setCode(encodeVfx(def))}>
            Make a share code
          </button>
        )}
      </Section>
    </div>
  );
}
