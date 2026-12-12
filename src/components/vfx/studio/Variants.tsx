// The Studio's Variants tab: an Attack set's look for each die kind and clash outcome. Each is the
// base look, the base with a few changes (recolor, size, Strike look, words, shake), a look of its
// own (another VFX's layers), or nothing.
import { VARIANT_KEYS, cleanVfx, STRIKE_STYLES, TRAVEL_PATHS, MAX_HIT_STOP, MAX_SHAKE, MAX_TEXT, type VariantKey, type VfxDef, type VfxVariant } from "../../../../shared/vfx.ts";
import { VARIANT_INFO, variantSummary } from "../../../../shared/vfxStudio.ts";
import { Choice, Slider, times } from "./Controls.tsx";
import { Section } from "./Inspector.tsx";

type Mode = "base" | "changed" | "own" | "off";
const MODES: { value: Mode; label: string }[] = [
  { value: "base", label: "Base" },
  { value: "changed", label: "Changes" },
  { value: "own", label: "Own look" },
  { value: "off", label: "None" },
];

/** Sets one variant on the VFX (or takes it off), keeping the rest. */
export function setVariant(def: VfxDef, key: VariantKey, v: VfxVariant | undefined): VfxDef {
  const next = { ...(def.variants ?? {}) };
  if (v && Object.keys(v).length) next[key] = v;
  else delete next[key];
  const { variants: _old, ...rest } = def;
  return Object.keys(next).length ? { ...rest, variants: next } : rest;
}

export function VariantRows({ def, selected, onSelect, onChange }: { def: VfxDef; selected: VariantKey; onSelect: (k: VariantKey) => void; onChange: (d: VfxDef) => void }) {
  const group = (g: "die" | "outcome") => VARIANT_KEYS.filter((k) => VARIANT_INFO[k].group === g);
  const row = (k: VariantKey) => {
    const s = variantSummary(def, k);
    const sel = selected === k;
    return (
      <li key={k} className={"studio-variant" + (sel ? " selected" : "")}>
        <button type="button" className="studio-variant-name" aria-pressed={sel} onClick={() => onSelect(k)}>
          <strong>{VARIANT_INFO[k].label}</strong>
          <span className="muted small">{VARIANT_INFO[k].hint}</span>
        </button>
        <span className={`studio-mode mode-${s.mode}`}>{s.label}</span>
      </li>
    );
  };
  return (
    <section className="studio-variants" aria-label="Variants">
      {!def.perHit && (
        <div className="studio-callout">
          <p className="small">
            Variants play when this VFX is an <strong>Attack set</strong>: it plays on each die as it lands, with a look for each kind.
          </p>
          <button type="button" className="chip" onClick={() => onChange({ ...def, perHit: true })}>
            Make it an Attack set
          </button>
        </div>
      )}
      <h4 className="studio-group">Die kinds</h4>
      <ul className="plain">{group("die").map(row)}</ul>
      <h4 className="studio-group">Outcomes</h4>
      <ul className="plain">{group("outcome").map(row)}</ul>
      <p className="muted small">Outcomes left on Base use the game's look for them (Where it plays → Clash outcomes), if there is one.</p>
    </section>
  );
}

export function VariantInspector({ def, k, library, onChange }: { def: VfxDef; k: VariantKey; library: Record<string, VfxDef>; onChange: (d: VfxDef) => void }) {
  const v = def.variants?.[k];
  const mode: Mode = !v ? "base" : v.off ? "off" : v.own ? "own" : "changed";
  const set = (patch: Partial<VfxVariant>) => {
    const next: VfxVariant = { ...(v ?? {}), ...patch };
    for (const key of Object.keys(next) as (keyof VfxVariant)[]) if (next[key] === undefined) delete next[key];
    onChange(setVariant(def, k, next));
  };
  const s = variantSummary(def, k);
  const others = Object.entries(library)
    .map(([id, d]) => [id, cleanVfx(d)] as const)
    .filter(([, d]) => d.layers.length)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const hasStrike = def.layers.some((l) => l.type === "strike");
  const hasTravel = def.layers.some((l) => l.type === "travel");
  return (
    <div className="studio-insp-body">
      <div className="studio-insp-head">
        <h3>{VARIANT_INFO[k].label}</h3>
      </div>
      <p className="muted small">{VARIANT_INFO[k].hint}.</p>
      <div className="segmented" role="radiogroup" aria-label="This one's look">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            className={"chip" + (mode === m.value ? " active" : "")}
            onClick={() => {
              if (m.value === "base") onChange(setVariant(def, k, undefined));
              else if (m.value === "off") onChange(setVariant(def, k, { off: true }));
              else if (m.value === "own") onChange(setVariant(def, k, { own: def.layers.map((l) => ({ ...l })) }));
              else onChange(setVariant(def, k, { hue: 30 }));
            }}
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === "changed" && (
        <>
          {s.changes.length > 0 && (
            <ul className="studio-changes small">
              {s.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <Section title="Quick recolor">
            <div className="studio-hue" style={{ "--hue": `${v?.hue ?? 0}deg` } as React.CSSProperties} aria-hidden="true" />
            <Slider label="Hue" value={v?.hue ?? 0} min={-180} max={180} step={5} show={(n) => `${n > 0 ? "+" : ""}${n}°`} onChange={(hue) => set({ hue: hue || undefined })} />
          </Section>
          <Section title="Changes">
            <Slider label="Size" value={v?.scale ?? 1} min={0.25} max={4} step={0.05} show={times} onChange={(scale) => set({ scale: scale === 1 ? undefined : scale })} />
            {hasStrike && (
              <Choice
                label="Strike look"
                value={v?.strike ?? ("" as never)}
                options={[{ value: "" as never, label: "Same as the base" }, ...STRIKE_STYLES]}
                onChange={(strike) => set({ strike: strike || undefined })}
              />
            )}
            {hasStrike && (
              <label className="row small">
                <input type="checkbox" checked={!!v?.follow} onChange={(e) => set({ follow: e.target.checked || undefined })} /> Cut along the attack
              </label>
            )}
            {hasTravel && (
              <Choice label="Travel path" value={v?.path ?? ("" as never)} options={[{ value: "" as never, label: "Same as the base" }, ...TRAVEL_PATHS]} onChange={(path) => set({ path: path || undefined })} />
            )}
            <label className="field">
              <span>Words</span>
              <input value={v?.text ?? ""} maxLength={MAX_TEXT} placeholder="None" onChange={(e) => set({ text: e.target.value || undefined })} />
            </label>
            <Slider label="Screen shake" value={v?.shake ?? def.screen?.shake ?? 0} min={0} max={MAX_SHAKE} step={0.5} show={(n) => (n <= 0 ? "Off" : times(n))} onChange={(shake) => set({ shake })} />
            <Slider label="Hit-stop" value={v?.hitStop ?? def.screen?.hitStop ?? 0} min={0} max={MAX_HIT_STOP} step={10} show={(n) => (n <= 0 ? "Off" : `${n} ms`)} onChange={(hitStop) => set({ hitStop })} />
          </Section>
        </>
      )}
      {mode === "own" && (
        <Section title="Own look">
          <p className="muted small">
            {v?.own?.length ?? 0} layer{v?.own?.length === 1 ? "" : "s"}. Take the layers of another VFX in your library:
          </p>
          <select
            aria-label="Use another VFX's layers"
            value=""
            onChange={(e) => {
              const d = library[e.target.value];
              if (d) onChange(setVariant(def, k, { own: cleanVfx(d).layers }));
            }}
          >
            <option value="">Pick a VFX…</option>
            {others.map(([id, d]) => (
              <option key={id} value={id}>
                {d.name || "Unnamed"}
              </option>
            ))}
          </select>
        </Section>
      )}
      {mode === "off" && <p className="muted small">Nothing plays for this one.</p>}
    </div>
  );
}
