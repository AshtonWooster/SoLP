// The Studio's "Where it plays" tab: every place a VFX can be hooked up, as cards. Status, Dice,
// Passive and Proficiency effects link here (saved on the VFX); Pages, Weapons and items pick their
// VFX in their own editors and are listed here; clash outcomes are game-wide (Game settings'
// vfxOutcomes). The Pages, Equipment and Items libraries are read while this tab is open.
import { Check, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { deleteField, doc, updateDoc } from "firebase/firestore";
import type { EffectDef } from "../../../../shared/effects.ts";
import type { ItemTemplate, Page } from "../../../../shared/character.ts";
import type { LibraryEquipment } from "../../../../shared/equipmentLibrary.ts";
import type { GameDoc } from "../../../../shared/types.ts";
import { linkStatus, PLAY_OPTIONS, TARGET_OPTIONS, type VfxDef } from "../../../../shared/vfx.ts";
import { OUTCOME_KEYS, type OutcomeKey } from "../../../../shared/vfxStudio.ts";
import { useCollection } from "../../../api.ts";
import { db, friendlyError } from "../../../firebase.ts";

type Entries = [string, EffectDef][];

/** How many places a VFX plays from its own links (effects); Pages, gear and outcomes are counted once read. */
export const linkCount = (def: VfxDef) => def.statuses.length;

function Chips({ def, effects, empty, onChange }: { def: VfxDef; effects: Entries; empty: string; onChange: (d: VfxDef) => void }) {
  return (
    <div className="row wrap">
      {effects.map(([id, e]) => {
        const on = def.statuses.includes(id);
        return (
          <button key={id} type="button" className={"chip" + (on ? " active" : "")} aria-pressed={on} onClick={() => onChange(linkStatus(def, id, !on))}>
            {on && <Check aria-hidden="true" />}
            {e.name || "Unnamed"}
          </button>
        );
      })}
      {effects.length === 0 && <span className="muted small">{empty}</span>}
    </div>
  );
}

function Card({ title, hint, count, children, wide }: { title: string; hint: string; count?: number; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={"studio-hook" + (wide ? " wide" : "")} aria-label={title}>
      <header>
        <h4>{title}</h4>
        {count !== undefined && <span className={"studio-count" + (count ? " on" : "")}>{count}</span>}
      </header>
      <p className="muted small">{hint}</p>
      {children}
    </section>
  );
}

export interface WherePlaysProps {
  gameId: string;
  game: GameDoc;
  id: string;
  def: VfxDef;
  statuses: Entries;
  dice: Entries;
  passives: Entries;
  onChange: (d: VfxDef) => void;
}

export function WherePlays({ gameId, game, id, def, statuses, dice, passives, onChange }: WherePlaysProps) {
  const pages = useCollection<Page>(`games/${gameId}/pages`);
  const equipment = useCollection<LibraryEquipment>(`games/${gameId}/equipment`);
  const items = useCollection<ItemTemplate>(`games/${gameId}/items`);
  const usedPages = Object.values(pages ?? {}).filter((p) => p.vfxIds?.includes(id) || p.dice?.some((d) => d.vfxId === id));
  const usedGear = Object.values(equipment ?? {}).filter((e) => e.vfxId === id);
  const usedItems = Object.values(items ?? {}).filter((i) => i.vfxId === id);
  const outcomes = game.settings?.vfxOutcomes ?? {};
  const setOutcome = (key: OutcomeKey, on: boolean) =>
    updateDoc(doc(db, "games", gameId), { [`settings.vfxOutcomes.${key}`]: on ? id : deleteField() }).catch((e) => alertError(e));
  const linkedDice = dice.some(([d]) => def.statuses.includes(d));
  const loading = <span className="muted small">Loading…</span>;
  return (
    <div className="studio-where">
      <div className="studio-resolve">
        <strong>What plays when a die lands</strong>
        <ol className="plain row wrap small">
          <li>The die's own VFX</li>
          <li>→ the Page's own VFX</li>
          <li>→ its Weapon's VFX</li>
          <li>→ the look for that die kind (Variants)</li>
          <li>→ the game's outcome looks</li>
        </ol>
      </div>
      <div className="studio-hooks">
        <Card title="Pages" hint="Pick VFX on a Page, or on one of its dice, in the Page editor. Attack sets play on each hit; other VFX play once as the Page is used, or as that die lands." count={pages ? usedPages.length : undefined}>
          {!pages ? loading : usedPages.length ? (
            <ul className="plain studio-uses">
              {usedPages.map((p) => (
                <li key={p.id}>
                  {p.name || "Unnamed Page"}
                  {!p.vfxIds?.includes(id) && <span className="muted"> · on {p.dice.filter((d) => d.vfxId === id).length === 1 ? "one die" : "some dice"}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <span className="muted small">No Page plays it yet.</span>
          )}
          <Link className="small" to={`/games/${gameId}/pages`}>
            Pages <ExternalLink aria-hidden="true" />
          </Link>
        </Card>
        <Card title="Weapons" hint="A Weapon's VFX plays for its Pages that have none of their own. Pick it in the Weapon's editor." count={equipment ? usedGear.length : undefined}>
          {!equipment ? loading : usedGear.length ? (
            <ul className="plain studio-uses">
              {usedGear.map((e) => (
                <li key={e.id}>{e.name || "Unnamed"}</li>
              ))}
            </ul>
          ) : (
            <span className="muted small">No Weapon uses it yet.</span>
          )}
          <Link className="small" to={`/games/${gameId}/equipment`}>
            Equipment <ExternalLink aria-hidden="true" />
          </Link>
        </Card>
        <Card title="Items" hint="Plays on the user when a Usable item is used in combat. Pick it in the item's editor." count={items ? usedItems.length : undefined}>
          {!items ? loading : usedItems.length ? (
            <ul className="plain studio-uses">
              {usedItems.map((i, n) => (
                <li key={n}>{i.name || "Unnamed"}</li>
              ))}
            </ul>
          ) : (
            <span className="muted small">No item uses it yet.</span>
          )}
          <Link className="small" to={`/games/${gameId}/items`}>
            Items <ExternalLink aria-hidden="true" />
          </Link>
        </Card>
        <Card title="Clash outcomes (whole game)" hint="Plays for every clash with this result, unless the Page's Attack set has its own look for it." count={Object.values(outcomes).filter((v) => v === id).length}>
          <div className="row wrap">
            {OUTCOME_KEYS.map((o) => {
              const on = outcomes[o.key] === id;
              const other = outcomes[o.key] && !on;
              return (
                <button key={o.key} type="button" className={"chip" + (on ? " active" : "")} aria-pressed={on} title={other ? "Another VFX plays for this now; this one would replace it" : o.hint} onClick={() => void setOutcome(o.key, !on)}>
                  {on && <Check aria-hidden="true" />}
                  {o.label}
                  {other ? " *" : ""}
                </button>
              );
            })}
          </div>
        </Card>
        <Card title="Status effects" hint="Plays on anyone who has one of these." count={statuses.filter(([s]) => def.statuses.includes(s)).length}>
          <Chips def={def} effects={statuses} empty="No status effects yet. Make them in the Effect library." onChange={onChange} />
          <div className="row wrap studio-play">
            <span className="muted small">Plays</span>
            <select aria-label="Plays" value={def.play} onChange={(e) => onChange({ ...def, play: e.target.value as VfxDef["play"] })}>
              {PLAY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </Card>
        <Card title="Dice effects" hint="Plays once each time one goes off, on a die or as a Page's On Use effect." count={dice.filter(([s]) => def.statuses.includes(s)).length}>
          <Chips def={def} effects={dice} empty="No Dice effects yet." onChange={onChange} />
          {linkedDice && (
            <div className="segmented" role="radiogroup" aria-label="Plays on whom">
              {TARGET_OPTIONS.map(({ value, label }) => {
                const active = (def.target ?? "me") === value;
                return (
                  <button key={value} type="button" role="radio" aria-checked={active} className={"chip" + (active ? " active" : "")} onClick={() => onChange({ ...def, target: value === "them" ? "them" : undefined })}>
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
        <Card title="Passives and Proficiencies" hint="Plays on the holder each time one of its rules goes off." count={passives.filter(([s]) => def.statuses.includes(s)).length}>
          <Chips def={def} effects={passives} empty="No Passives or Proficiencies with rules yet." onChange={onChange} />
        </Card>
        <Card title="On the map" hint="Weather layers play over a whole map: pick this VFX as a map's weather in the Map editor. Map items can loop a VFX too.">
          <Link className="small" to={`/games/${gameId}/maps`}>
            Maps <ExternalLink aria-hidden="true" />
          </Link>
        </Card>
      </div>
    </div>
  );
}

function alertError(e: unknown) {
  console.warn(friendlyError(e));
}
