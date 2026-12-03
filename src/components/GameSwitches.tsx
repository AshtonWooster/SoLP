// The Game settings switches and presets, shared by the Game settings page and the New Game popup
// (shared/gameSettings.ts). Both take a GameDoc: the popup passes one made from its own choices.
import { useState } from "react";
import { approvalState, matchingPreset, SETTINGS_PRESETS, type SettingsPreset, type SwitchKey, SWITCHES, switchOn, switchShown } from "../../shared/gameSettings.ts";
import type { GameDoc } from "../../shared/types.ts";

/** A labelled on/off switch, with a one-line hint and the whole story behind "More". */
export function Toggle({ label, hint, more, note, nested, on, onChange }: { label: string; hint: string; more?: string; note?: string; nested?: boolean; on: boolean; onChange: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={nested ? "toggle-item nested" : "toggle-item"}>
      <label className="toggle-row">
        <span>
          <strong>{label}</strong>
          <span className="muted small">
            {hint}
            {more && (
              <>
                {" "}
                <button type="button" className="link small toggle-more" aria-expanded={open} onClick={(e) => (e.preventDefault(), setOpen(!open))}>
                  {open ? "Less" : "More"}
                </button>
              </>
            )}
          </span>
          {open && <span className="muted small toggle-more-text">{more}</span>}
          {note && <span className="chip static warn toggle-note">{note}</span>}
        </span>
        <input type="checkbox" role="switch" className="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} />
      </label>
    </div>
  );
}

/** Shown under "Approve player edits" while a game's older settings approve only some of it. */
const MIXED_APPROVAL = "Right now only some of this waits for you, from this game's older settings. Turn it on or off to set it all at once.";

/** Every switch in one list; one that needs another tucks under it while that one is on. */
export function SwitchList({ game, onSet }: { game: GameDoc; onSet: (key: SwitchKey, on: boolean) => void }) {
  return (
    <section className="panel settings-section settings-switches" aria-label="Settings">
      <h2>Settings</h2>
      <div className="settings-switch-list">
        {SWITCHES.filter((s) => switchShown(game, s)).map((s) => (
          <Toggle
            key={s.key}
            label={s.label}
            hint={s.hint}
            more={s.more}
            note={s.key === "approvePlayerEdits" && approvalState(game) === "some" ? MIXED_APPROVAL : undefined}
            nested={!!s.parent}
            on={switchOn(game, s.key)}
            onChange={(on) => onSet(s.key, on)}
          />
        ))}
      </div>
    </section>
  );
}

const PRESET_ROWS: { kind: "players" | "rules"; title: string }[] = [
  { kind: "players", title: "Players" },
  { kind: "rules", title: "Combat rules" },
];

/** One-click presets for players and for combat rules, with the one the game matches marked (or Custom). */
export function Presets({ game, onApply }: { game: GameDoc; onApply: (p: SettingsPreset) => void }) {
  return (
    <section className="panel settings-section" aria-label="Presets">
      <h2>Presets</h2>
      {PRESET_ROWS.map(({ kind, title }) => {
        const current = matchingPreset(game, kind);
        return (
          <div key={kind} className="settings-preset-row">
            <h3 className="small">{title}</h3>
            <div className="settings-presets" role="radiogroup" aria-label={`${title} presets`}>
              {SETTINGS_PRESETS.filter((p) => p.kind === kind).map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={current?.id === p.id} className={current?.id === p.id ? "settings-preset active" : "settings-preset"} onClick={() => onApply(p)}>
                  <strong>{p.label}</strong>
                  <span className="muted small">{p.hint}</span>
                </button>
              ))}
              <div role="radio" aria-checked={!current} aria-disabled="true" className={!current ? "settings-preset custom active" : "settings-preset custom"}>
                <strong>Custom</strong>
                <span className="muted small">{current ? "Change any switch below to make your own mix." : "Your own mix of the switches below."}</span>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}

