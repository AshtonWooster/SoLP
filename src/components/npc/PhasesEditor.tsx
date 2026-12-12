// Boss phases on a GM character (shared/bossPhases.ts): up to four phases that start one after
// another in combat, each once, when their condition is met. Saved on the template; each copy placed
// on the map carries them. Players never see them.
import { Plus, X } from "lucide-react";
import type { NpcTemplate } from "../../../shared/character.ts";
import { MAX_PHASE_STATUSES, MAX_PHASES, newPhase, PHASE_LINE_MAX, PHASE_NAME_MAX, PHASE_WHENS, type BossPhase, type PhaseWhen } from "../../../shared/bossPhases.ts";
import { alphabetical, PRESET_EFFECTS } from "../../../shared/effects.ts";
import { linkedEffects, npcPages } from "../../../shared/ruleset.ts";
import { statusOptions } from "../effects/EffectBuilder.tsx";
import { useLibrary } from "../effects/library.tsx";
import { useVfxLibrary } from "../vfx/useVfx.ts";
import { NumberInput } from "../Fields.tsx";

function whenFor(kind: PhaseWhen["kind"], old: PhaseWhen): PhaseWhen {
  if (kind === old.kind) return old;
  if (kind === "hp") return { kind, pct: 50 };
  if (kind === "round") return { kind, n: 3 };
  return { kind } as PhaseWhen;
}

function PhaseCard({ p, i, t, passives, statuses, vfx, onChange, onRemove }: { p: BossPhase; i: number; t: NpcTemplate; passives: { value: string; label: string }[]; statuses: { value: string; label: string }[]; vfx: { value: string; label: string }[]; onChange: (p: BossPhase) => void; onRemove: () => void }) {
  const set = (patch: Partial<BossPhase>) => onChange({ ...p, ...patch });
  const pages = npcPages(t).map((x) => x.page);
  const own = linkedEffects(t);
  const copies = (id: string) => p.deck?.find((e) => e.pageId === id)?.copies ?? 0;
  const setCopies = (id: string, n: number) => {
    const deck = (p.deck ?? t.deck).filter((e) => e.pageId !== id);
    if (n > 0) deck.push({ pageId: id, copies: n });
    set({ deck });
  };
  const toggle = (key: "addPassives" | "removePassives", id: string, on: boolean) => {
    const list = (p[key] ?? []).filter((x) => x !== id);
    if (on) list.push(id);
    set({ [key]: list.length ? list : undefined });
  };
  return (
    <li className="phase-card">
      <div className="row-between">
        <strong>
          {i + 2}. <input className="phase-name" aria-label={`Phase ${i + 2} name`} value={p.name} maxLength={PHASE_NAME_MAX} onChange={(e) => set({ name: e.target.value })} />
        </strong>
        <button type="button" className="icon" aria-label={`Remove phase ${i + 2}`} onClick={onRemove}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="row wrap phase-when">
        <span className="muted small">Starts</span>
        <select aria-label="Starts when" value={p.when.kind} onChange={(e) => set({ when: whenFor(e.target.value as PhaseWhen["kind"], p.when) })}>
          {PHASE_WHENS.map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </select>
        {p.when.kind === "hp" && (
          <label className="inline small">
            <NumberInput aria-label="Health %" min={1} max={99} value={p.when.pct} onChange={(pct) => set({ when: { kind: "hp", pct } })} /> %
          </label>
        )}
        {p.when.kind === "round" && <NumberInput aria-label="Round" min={1} max={99} value={p.when.n} onChange={(n) => set({ when: { kind: "round", n } })} />}
      </div>
      <details className="phase-part" open={!!p.deck}>
        <summary>
          New Combat Deck <span className="muted small">{p.deck ? `· ${p.deck.reduce((n, e) => n + e.copies, 0)} Pages` : "· keeps its deck"}</span>
        </summary>
        {pages.length === 0 ? (
          <p className="muted small">Give it Pages first (Weapons or its own Pages).</p>
        ) : (
          <>
            <ul className="plain phase-deck">
              {pages.map((pg) => (
                <li key={pg.id} className="row-between">
                  <span>{pg.name || "Unnamed Page"}</span>
                  <NumberInput aria-label={`${pg.name} copies in phase ${i + 2}`} min={0} max={12} value={copies(pg.id)} onChange={(n) => setCopies(pg.id, n)} />
                </li>
              ))}
            </ul>
            {p.deck && (
              <button type="button" className="link small" onClick={() => set({ deck: undefined })}>
                Keep its deck instead
              </button>
            )}
          </>
        )}
      </details>
      <div className="row wrap">
        <label className="row small">
          <input type="checkbox" checked={!!p.recoverStagger} onChange={(e) => set({ recoverStagger: e.target.checked || undefined })} /> Recover all Stagger
        </label>
        <label className="inline small">
          Heal <NumberInput aria-label="Heal %" min={0} max={100} value={p.healPct ?? 0} onChange={(n) => set({ healPct: n || undefined })} /> % Health
        </label>
      </div>
      {passives.length > 0 && (
        <div className="phase-passives">
          <span className="muted small">Passives</span>
          <div className="row wrap">
            {passives.map((o) => {
              const has = own.includes(o.value);
              const add = p.addPassives?.includes(o.value);
              const remove = p.removePassives?.includes(o.value);
              return has ? (
                <button key={o.value} type="button" className={"chip" + (remove ? " active" : "")} aria-pressed={!!remove} onClick={() => toggle("removePassives", o.value, !remove)}>
                  {remove ? "Loses " : ""}
                  {o.label}
                </button>
              ) : (
                <button key={o.value} type="button" className={"chip" + (add ? " active" : "")} aria-pressed={!!add} onClick={() => toggle("addPassives", o.value, !add)}>
                  {add ? "Gains " : "+ "}
                  {o.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="phase-statuses">
        <span className="muted small">Gains statuses</span>
        {(p.statuses ?? []).map((s, k) => (
          <div key={k} className="row">
            <select aria-label="Status" value={s.defId} onChange={(e) => set({ statuses: p.statuses!.map((x, j) => (j === k ? { ...x, defId: e.target.value } : x)) })}>
              {statuses.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <NumberInput aria-label="Stacks" min={1} max={99} value={s.count} onChange={(count) => set({ statuses: p.statuses!.map((x, j) => (j === k ? { ...x, count } : x)) })} />
            <button type="button" className="icon" aria-label="Remove status" onClick={() => set({ statuses: p.statuses!.filter((_, j) => j !== k) })}>
              <X aria-hidden="true" />
            </button>
          </div>
        ))}
        {(p.statuses?.length ?? 0) < MAX_PHASE_STATUSES && statuses.length > 0 && (
          <button type="button" className="chip" onClick={() => set({ statuses: [...(p.statuses ?? []), { defId: statuses[0].value, count: 1 }] })}>
            + Status
          </button>
        )}
      </div>
      <div className="row wrap">
        <label className="inline small">
          VFX
          <select aria-label="VFX" value={p.vfxId ?? ""} onChange={(e) => set({ vfxId: e.target.value || undefined })}>
            <option value="">None</option>
            {vfx.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>It says</span>
        <input value={p.line ?? ""} maxLength={PHASE_LINE_MAX} placeholder="Enough playing around." onChange={(e) => set({ line: e.target.value || undefined })} />
      </label>
    </li>
  );
}

export function PhasesEditor({ gameId, t, update }: { gameId: string; t: NpcTemplate; update: (fn: (d: NpcTemplate) => void) => void }) {
  const library = useLibrary()?.library ?? PRESET_EFFECTS;
  const vfxLib = useVfxLibrary(gameId);
  const phases = t.phases ?? [];
  const setPhases = (list: BossPhase[]) => update((d) => void (list.length ? (d.phases = list) : delete d.phases));
  const passives = alphabetical(
    Object.entries(library)
      .filter(([, d]) => d.kind === "passive")
      .map(([id, d]) => ({ value: id, label: d.name || "Unnamed" })),
  );
  const vfx = alphabetical(Object.entries(vfxLib ?? {}).map(([id, d]) => ({ value: id, label: d.name || "Unnamed VFX" })));
  return (
    <details className="enemy-pages npc-phases" open={phases.length > 0}>
      <summary>
        Boss phases <span className="muted small">· {phases.length ? `${phases.length} phase${phases.length === 1 ? "" : "s"}` : "none"}</span>
      </summary>
      <p className="muted small">
        In combat, each phase starts once, in order, when its condition is met: it can swap the Combat Deck, change Passives, recover, gain statuses, play a VFX and say a line. Players never see the phases coming. You can also start the next phase from its token on the GM screen.
      </p>
      <ol className="plain phase-list">
        {phases.map((p, i) => (
          <PhaseCard
            key={p.id}
            p={p}
            i={i}
            t={t}
            passives={passives}
            statuses={statusOptions(library)}
            vfx={vfx}
            onChange={(next) => setPhases(phases.map((x) => (x.id === p.id ? next : x)))}
            onRemove={() => setPhases(phases.filter((x) => x.id !== p.id))}
          />
        ))}
      </ol>
      {phases.length < MAX_PHASES && (
        <button type="button" className="chip" onClick={() => setPhases([...phases, newPhase(phases.length)])}>
          <Plus aria-hidden="true" /> Add a phase
        </button>
      )}
    </details>
  );
}
