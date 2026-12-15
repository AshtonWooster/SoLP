// The Weapon and Armor editor (design/item-editors): one item in one frame. A nameplate (kind, name,
// tappable stat line, Rank gem, status and actions) over the weapon's tabs (the Weapon itself and each
// of its Pages), then a live item card beside one sheet: Build (or Protection), Passives, Pages, Look
// and Lore. A Page opens in its tab, inside the Weapon, with the Page designer.
import { stackPassives } from "../../../shared/passiveStacks.ts";
import { StackCount } from "../StackCount.tsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Crosshair, Feather, Hand, Layers, Lock, Plus, Ruler, Shield, Sparkles, Swords, TriangleAlert, Zap } from "lucide-react";
import { armorFitsRank, armorLevels, describeLevels, fitArmorToRank } from "../../../shared/armorRank.ts";
import type { Armor, Equipment, OffensiveType, Weapon, WeaponProperty, WeaponStyle } from "../../../shared/character.ts";
import { armorStats, hasCustomRange, PROPERTY_SHORT, type ItemField, type ItemStat, weaponStats } from "../../../shared/itemEditor.ts";
import { addDiceCost, dieCost, extraWeaponPoints, MAX_ADDED_DICE, MAX_RAISES, newDieBaseRoll, RAISE_MAX_COST, RAISE_MIN_COST, weaponPagePoints } from "../../../shared/pagePoints.ts";
import { blankPage, equipmentMaxCost, MAX_WEAPON_RANGE, OFFENSIVE_TYPES, RANKS, WEAPON_PROPERTIES, WEAPON_STYLES, weaponRange, withWeaponProperty } from "../../../shared/ruleset.ts";
import { PassiveSlots, useLibrary } from "../effects/library.tsx";
import { VfxPick } from "../vfx/VfxPick.tsx";
import { NumberInput, Stepper } from "../Fields.tsx";
import { ResistanceGrid } from "../LorIcons.tsx";
import { ArtPicker, PageCardEditor, PvCard } from "../player/LorCard.tsx";
import { DiceIcon } from "../player/DiceIcon.tsx";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { MoreMenu, type MoreItem } from "../shell/MoreMenu.tsx";
import { dragSource } from "../dragDrop.ts";
import type { DeckHooks } from "../EquipmentEditor.tsx";
import "./item.css";

/** The drag kind for a Page dragged onto another weapon, which copies it there. */
export const PAGE_DRAG = "equipment-page";
export type PageDrag = { from: string; pageId: string };

const isWeaponItem = (e: Weapon | Armor): e is Weapon => "hands" in e;
const die = (kind: OffensiveType | "block" | "evade") => ({ id: kind, kind, counter: false, sides: 4, basePower: 1 });

function StatIcon({ icon }: { icon: ItemStat["icon"] }) {
  switch (icon) {
    case "sword":
      return <Swords aria-hidden="true" />;
    case "target":
      return <Crosshair aria-hidden="true" />;
    case "hand":
      return <Hand aria-hidden="true" />;
    case "ruler":
      return <Ruler aria-hidden="true" />;
    case "bolt":
      return <Zap aria-hidden="true" />;
    case "shield":
      return <Shield aria-hidden="true" />;
    case "pages":
      return <Layers aria-hidden="true" />;
    case "sparkle":
      return <Sparkles aria-hidden="true" />;
    case "feather":
      return <Feather aria-hidden="true" />;
    case "warn":
      return <TriangleAlert aria-hidden="true" />;
    default:
      return null;
  }
}

/** What's open: the item itself, or one of its Pages (a Weapon's tab). */
export type ItemTab = { pageId?: string };

export function ItemEditor<T extends Weapon | Armor>({
  item,
  characterRank,
  artFolder,
  where,
  status,
  headActions,
  menu = [],
  breakable,
  deck,
  weaponProperties,
  armorByRank,
  pageId,
  onPage,
  otherWeapons = [],
  onCopyPage,
  onChange,
  onRemove,
}: {
  item: T;
  /** Equipment without its own Rank uses this. */
  characterRank: number;
  /** Where art uploads go (the item's card and its Pages); without it art can't be changed. */
  artFolder?: string;
  /** Whose it is, for the nameplate's eyebrow: "in the library", "Wren's". */
  where?: string;
  /** "Saving…", "Saved" or an error. */
  status?: string;
  /** Actions beside the ⋯ menu (Give a copy…). */
  headActions?: ReactNode;
  /** The host's ⋯ actions (Duplicate, Export…); Remove is added last. */
  menu?: MoreItem[];
  breakable?: "gm" | "view";
  deck?: DeckHooks;
  weaponProperties?: boolean;
  armorByRank?: boolean;
  /** The open Page tab (a Weapon's), or none for the item itself. */
  pageId?: string;
  onPage: (pageId: string | undefined) => void;
  /** Other Weapons a Page can be copied to. */
  otherWeapons?: Weapon[];
  onCopyPage?: (pageId: string, toWeaponId: string) => void;
  onChange: (item: T) => void;
  onRemove: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [jumpTo, setJumpTo] = useState<ItemField | null>(null);
  const weapon = isWeaponItem(item) ? item : undefined;
  const label = weapon ? "Weapon" : "Armor";
  const set = (patch: Partial<Equipment>) => onChange({ ...item, ...patch });
  const rank = item.rank ?? characterRank;
  const page = weapon && pageId ? weapon.pages.find((p) => p.id === pageId) : undefined;

  // Tapping a stat or a part of the card: back to the item's own tab, then scroll to the field and focus it.
  const jump = (field: ItemField) => {
    if (page) onPage(undefined);
    setJumpTo(field);
  };
  useEffect(() => {
    if (!jumpTo || page) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-field="${jumpTo}"]`);
    setJumpTo(null);
    if (!el) return;
    el.scrollIntoView?.({ block: "center", behavior: "smooth" });
    el.classList.remove("item-flash");
    void el.offsetWidth;
    el.classList.add("item-flash");
    el.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select, textarea, button:not([disabled])")?.focus({ preventScroll: true });
  }, [jumpTo, page]);

  const addPage = () => {
    if (!weapon) return;
    const fresh = blankPage("basic");
    onChange({ ...weapon, pages: [...weapon.pages, fresh] } as T);
    onPage(fresh.id);
  };
  const stats = weapon ? weaponStats(weapon) : armorStats(item as Armor);

  return (
    <div className={`item-editor ${weapon ? "weapon" : "armor"}`} ref={root}>
      <section className="item-plate" aria-label={`${label} name and Rank`}>
        <span className="item-kind" aria-hidden="true">
          {weapon ? <Swords /> : <Shield />}
        </span>
        <div className="item-plate-main">
          <div className="item-eyebrow">
            <span className="item-kind-word">{label}</span>
            {where && <span className="muted"> · {where}</span>}
            {breakable && item.broken && <span className="chip static warn equip-broken">Broken</span>}
          </div>
          <input className="item-name bench-name" aria-label={`${label} name`} placeholder={`${label} name`} value={item.name} onChange={(e) => set({ name: e.target.value })} />
          <div className="item-stats" role="group" aria-label={`${label} at a glance`}>
            {stats.map((s) => (
              <button key={s.key} type="button" className={"item-stat" + (s.warn ? " warn" : "")} title="Jump to it" onClick={() => jump(s.field)}>
                {s.key === "offensiveType" && weapon?.offensiveType ? <DiceIcon dice={die(weapon.offensiveType)} size={14} /> : <StatIcon icon={s.icon} />}
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <RankGem label={label} rank={rank} onRank={(r) => set({ rank: r })} />
        <div className="item-plate-side">
          {status && <span className={"item-status" + (status === "Saved" ? " saved" : "")}>{status === "Saved" && <Check aria-hidden="true" />}{status}</span>}
          <div className="item-plate-actions">
            {headActions}
            <MoreMenu
              label={`More for this ${label.toLowerCase()}`}
              items={[...menu, { label: `Remove ${label.toLowerCase()}`, danger: true, onPick: onRemove }]}
            />
          </div>
        </div>
      </section>
      {breakable === "gm" && (
        <label className="inline check equip-broken-switch item-broken" title="Its Passives do nothing until it's repaired">
          <input type="checkbox" checked={!!item.broken} onChange={(e) => set({ broken: e.target.checked || undefined })} />
          Broken: its Passives do nothing until it's repaired
        </label>
      )}
      {breakable === "view" && item.broken && <p className="warn-text small item-broken">Broken: its Passives do nothing until it's repaired.</p>}

      {weapon && (
        <div className="item-tabs" role="tablist" aria-label={`${weapon.name || "This weapon"} and its Pages`}>
          <button type="button" role="tab" aria-selected={!page} className={"item-tab" + (!page ? " on" : "")} onClick={() => onPage(undefined)}>
            <Swords aria-hidden="true" /> Weapon
          </button>
          {weapon.pages.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={p.id === page?.id} className={"item-tab" + (p.id === page?.id ? " on" : "")} onClick={() => onPage(p.id)} {...dragSource<PageDrag>(PAGE_DRAG, { from: weapon.id, pageId: p.id })}>
              <span className="item-tab-cost">{p.cost}</span>
              {p.name || "Unnamed Page"}
              <span className="item-tab-dice" aria-hidden="true">
                {p.dice.slice(0, 5).map((d) => (
                  <DiceIcon key={d.id} dice={d} size={13} />
                ))}
              </span>
            </button>
          ))}
          <button type="button" className="item-tab add" aria-label={`Add a Page to ${weapon.name || "this weapon"}`} onClick={addPage}>
            <Plus aria-hidden="true" /> New Page
          </button>
        </div>
      )}

      <div className={"item-body" + (weapon ? " tabbed" : "")}>
        {page && weapon ? (
          <PageCardEditor
            key={page.id}
            page={page}
            artFolder={artFolder}
            context={{ weapon, characterRank }}
            onChange={(np) => onChange({ ...weapon, pages: weapon.pages.map((p) => (p.id === np.id ? np : p)) } as T)}
            onRemove={() => {
              onChange({ ...weapon, pages: weapon.pages.filter((p) => p.id !== page.id) } as T);
              onPage(undefined);
            }}
            actions={
              <>
                {deck && (
                  <fieldset className="editor-deck" disabled={deck.locked}>
                    <span>Copies in the Combat Deck</span>
                    <Stepper label={`deck copies of ${page.name || "page"}`} value={deck.copies(page.id)} max={deck.max(page)} onChange={(n) => deck.set(page.id, n)} />
                  </fieldset>
                )}
                {onCopyPage && otherWeapons.length > 0 && (
                  <label className="editor-copy">
                    <span>Copy this Page to</span>
                    <select aria-label="Copy this Page to" value="" onChange={(e) => e.target.value && onCopyPage(page.id, e.target.value)}>
                      <option value="">Pick a weapon…</option>
                      {otherWeapons.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name || "Unnamed weapon"}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            }
          />
        ) : (
          <div className="item-split">
            <div className="item-card-col">
              <ItemCard item={item} characterRank={characterRank} artFolder={artFolder} onArt={(image) => set({ image })} onJump={jump} />
            </div>
            <div className="item-sheet">
              {weapon ? (
                <BuildSection weapon={weapon} weaponProperties={weaponProperties} onChange={(w) => onChange(w as T)} />
              ) : (
                <ProtectionSection armor={item as Armor} rank={rank} armorByRank={armorByRank} onChange={(a) => onChange(a as T)} />
              )}
              <SheetSection title="Passives" field="passives" note={`Rank ${rank} lets it hold up to ${equipmentMaxCost(item, characterRank)} Passive Cost, plus Negative Passives up to the same.`}>
                <PassiveSlots passives={item.passives} max={equipmentMaxCost(item, characterRank)} slot={weapon ? "weapon" : "armor"} onChange={(passives) => set({ passives })} />
              </SheetSection>
              {weapon && <PagesSection weapon={weapon} characterRank={characterRank} deck={deck} onOpen={onPage} onAdd={addPage} />}
              <SheetSection title="Look" field="look" note={weapon ? "Art on its card, and what plays on the board." : "Art on its card."}>
                <div className="item-look">
                  {artFolder && (
                    <div className="item-look-art">
                      <span className="bench-label">Art</span>
                      <ArtPicker folder={artFolder} image={item.image} label={`${label} art`} fallback={weapon ? <Swords /> : <Shield />} onChange={(image) => set({ image })} />
                    </div>
                  )}
                  {weapon && (
                    <WeaponVfx
                      value={weapon.vfxId}
                      onChange={(vfxId) => {
                        const { vfxId: _old, ...rest } = weapon;
                        onChange((vfxId ? { ...rest, vfxId } : rest) as T);
                      }}
                    />
                  )}
                </div>
              </SheetSection>
              <SheetSection title="Lore" field="set" note="Shown on the card and the character sheet.">
                <label className="inline item-set">
                  <span className="bench-label">Set</span>
                  <input aria-label={`${label} set`} placeholder="None (e.g. Ashen Vow)" maxLength={40} value={item.set ?? ""} onChange={(e) => set({ set: e.target.value || undefined })} />
                  <span className="muted small">Passives can count how many pieces of a set someone wears.</span>
                </label>
                <textarea className="item-flavour" aria-label={`${label} description`} placeholder="A line of flavour, or what it is" value={item.description} onChange={(e) => set({ description: e.target.value })} />
              </SheetSection>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The Rank as a gem with − and +, and a menu of Ranks. Lower Ranks are stronger. */
function RankGem({ label, rank, onRank }: { label: string; rank: number; onRank: (r: number) => void }) {
  const i = RANKS.indexOf(rank);
  return (
    <div className="item-rank rank-stepper" data-field="rank">
      <span className="bench-label">Rank</span>
      <button type="button" className="icon" aria-label="Lower Rank (stronger)" disabled={i >= RANKS.length - 1} onClick={() => onRank(RANKS[Math.min(RANKS.length - 1, i + 1)])}>
        −
      </button>
      <span className="item-gem">
        <select aria-label={`${label} rank`} value={rank} onChange={(e) => onRank(Number(e.target.value))}>
          {RANKS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </span>
      <button type="button" className="icon" aria-label="Higher Rank (weaker)" disabled={i <= 0} onClick={() => onRank(RANKS[Math.max(0, i - 1)])}>
        +
      </button>
    </div>
  );
}

function SheetSection({ title, note, field, children }: { title: string; note?: string; field: string; children: ReactNode }) {
  return (
    <section className="item-sec" data-field={field} aria-label={title}>
      <div className="item-sec-head">
        <h3>{title}</h3>
        {note && <p>{note}</p>}
      </div>
      <div className="item-sec-body">{children}</div>
    </section>
  );
}

/**
 * The item's card, as players see it, live: Rank gem, kind, name, art, its stats (or the armor's six
 * resistances), Passives, flavour and set. Each part jumps to its field.
 */
export function ItemCard({ item, characterRank, artFolder, onArt, onJump, compact }: { item: Weapon | Armor; characterRank: number; artFolder?: string; onArt?: (image: string | undefined) => void; onJump?: (f: ItemField) => void; compact?: boolean }) {
  const weapon = isWeaponItem(item) ? item : undefined;
  const rank = item.rank ?? characterRank;
  const max = equipmentMaxCost(item, characterRank);
  const used = item.passives.reduce((a, p) => a + Math.max(0, p.cost), 0);
  const hot = (field: ItemField, cls: string, body: ReactNode, title: string) =>
    onJump ? (
      <button type="button" className={`item-card-hot ${cls}`} title={title} onClick={() => onJump(field)}>
        {body}
      </button>
    ) : (
      <div className={cls}>{body}</div>
    );
  const res = (item as Armor).resistances ?? { slash: 1, pierce: 1, blunt: 1 };
  const stg = (item as Armor).staggerResistances ?? { slash: 1, pierce: 1, blunt: 1 };
  return (
    <div className={`item-card ${weapon ? "weapon" : "armor"}${compact ? " compact" : ""}`} aria-label={`${item.name || "Unnamed"}'s card`}>
      <div className="item-card-top">
        <span className="item-card-rank" title={`Rank ${rank}`}>
          <b>{rank}</b>
        </span>
        <span className="item-card-kind">{weapon ? <Swords aria-hidden="true" /> : <Shield aria-hidden="true" />}</span>
      </div>
      <div className="item-card-name">{item.name || "Unnamed"}</div>
      {onArt && artFolder && !compact ? (
        <ArtPicker folder={artFolder} image={item.image} label="Card art" fallback={weapon ? <Swords /> : <Shield />} onChange={onArt} />
      ) : (
        <div className="pv-art">{item.image ? <img src={item.image} alt="" /> : <span className="pc-icon big">{weapon ? <Swords /> : <Shield />}</span>}</div>
      )}
      {weapon
        ? hot(
            "property",
            "item-card-stats",
            <>
              {weapon.property && <span>{WEAPON_PROPERTIES[weapon.property].category === "ranged" ? <Crosshair aria-hidden="true" /> : <Swords aria-hidden="true" />} {WEAPON_PROPERTIES[weapon.property].label}</span>}
              <span>
                <Hand aria-hidden="true" /> {weapon.hands === 2 ? "2H" : "1H"}
              </span>
              <span>
                <Ruler aria-hidden="true" /> {weaponRange(weapon, "melee")}
                {(weapon.hybrid || (weapon.property && WEAPON_PROPERTIES[weapon.property].category === "ranged")) && ` / ${weaponRange(weapon, "ranged")}`}
              </span>
              {weapon.style && (
                <span>
                  {weapon.style === "offensive" ? <Zap aria-hidden="true" /> : <Shield aria-hidden="true" />} {WEAPON_STYLES[weapon.style].label}
                </span>
              )}
              {weapon.offensiveType && (
                <span>
                  <DiceIcon dice={die(weapon.offensiveType)} size={13} /> {OFFENSIVE_TYPES[weapon.offensiveType]}
                </span>
              )}
            </>,
            "Edit its build",
          )
        : hot(
            "resistances",
            "item-card-res",
            <>
              <span />
              <span className="lab">Slash</span>
              <span className="lab">Pierce</span>
              <span className="lab">Blunt</span>
              <span className="lab">HP</span>
              {(["slash", "pierce", "blunt"] as const).map((t) => (
                <span key={t} className="hp">
                  {res[t]}
                </span>
              ))}
              <span className="lab">Stagger</span>
              {(["slash", "pierce", "blunt"] as const).map((t) => (
                <span key={t} className="st">
                  {stg[t]}
                </span>
              ))}
            </>,
            "Edit its resistances",
          )}
      {hot(
        "passives",
        "item-card-passives",
        item.passives.length ? (
          stackPassives(item.passives).map(({ passive: p, count }) => (
            <span key={p.id} className={p.cost < 0 ? "neg" : ""}>
              <i aria-hidden="true" />
              <b>{p.name || "Unnamed"}</b>
              <StackCount count={count} /> <span className="muted">{p.description}</span>
            </span>
          ))
        ) : (
          <span className="muted">
            <i aria-hidden="true" className="empty" />
            No Passives yet
          </span>
        ),
        "Edit its Passives",
      )}
      {hot("set", "item-card-flavour", item.description ? <i>{item.description}</i> : <span className="muted">Add a line of flavour</span>, "Edit its description")}
      <div className="item-card-foot">
        <span>
          {weapon ? "Weapon" : "Armor"}
          {item.set ? ` · Set: ${item.set}` : ""}
        </span>
        <span>
          Passives {used} / {max}
        </span>
      </div>
    </div>
  );
}

/** Build: the kind of weapon (its property), its type, its attack dice's Damage Type, hands and range. */
function BuildSection({ weapon, weaponProperties, onChange }: { weapon: Weapon; weaponProperties?: boolean; onChange: (w: Weapon) => void }) {
  const [rangeOpen, setRangeOpen] = useState(() => hasCustomRange(weapon));
  const prop = weapon.property ? WEAPON_PROPERTIES[weapon.property] : undefined;
  const setByProperty = !!weaponProperties && !!prop;
  const tile = (k: WeaponProperty) => {
    const p = WEAPON_PROPERTIES[k];
    return (
      <button key={k} type="button" role="radio" aria-checked={weapon.property === k} title={p.note} className={"item-kind-tile" + (weapon.property === k ? " on" : "")} onClick={() => onChange(withWeaponProperty(weapon, k))}>
        <span className="item-kind-grp">{p.category === "melee" ? "Melee" : "Ranged"}</span>
        <b>
          {p.category === "melee" ? <Swords aria-hidden="true" /> : <Crosshair aria-hidden="true" />} {p.label}
        </b>
        <small>{PROPERTY_SHORT[k]}</small>
      </button>
    );
  };
  const melee = weaponRange(weapon, "melee");
  const ranged = weaponRange(weapon, "ranged");
  const meleeKind = prop?.category === "melee";
  return (
    <SheetSection title="Build" field="build" note="What kind of weapon it is. Hands and range follow from it.">
      {weaponProperties && (
        <div className="item-kinds" data-field="property" role="group" aria-label="Weapon property">
          <div className="item-kind-row" role="radiogroup" aria-label="Melee properties">
            {(Object.keys(WEAPON_PROPERTIES) as WeaponProperty[]).filter((k) => WEAPON_PROPERTIES[k].category === "melee").map(tile)}
          </div>
          <div className="item-kind-row" role="radiogroup" aria-label="Ranged properties">
            {(Object.keys(WEAPON_PROPERTIES) as WeaponProperty[]).filter((k) => WEAPON_PROPERTIES[k].category === "ranged").map(tile)}
          </div>
        </div>
      )}
      <div className="item-build-row">
        {weaponProperties && (
          <div className="item-field" data-field="style">
            <span className="bench-label">Type</span>
            <span className="seg-tiles flat" role="radiogroup" aria-label="Weapon type">
              {(Object.keys(WEAPON_STYLES) as WeaponStyle[]).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={weapon.style === k} className={weapon.style === k ? "on" : ""} onClick={() => onChange({ ...weapon, style: k })}>
                  {k === "offensive" ? <Zap aria-hidden="true" /> : <Shield aria-hidden="true" />} {WEAPON_STYLES[k].label}
                </button>
              ))}
            </span>
            <span className="muted small">{weapon.style ? WEAPON_STYLES[weapon.style].note : "Offensive or Defensive."}</span>
          </div>
        )}
        {weaponProperties && (
          <div className="item-field" data-field="offensiveType">
            <span className="bench-label">Its attack dice deal</span>
            <span className="seg-tiles flat" role="radiogroup" aria-label="Offensive Type">
              {(Object.keys(OFFENSIVE_TYPES) as OffensiveType[]).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={weapon.offensiveType === k} className={weapon.offensiveType === k ? "on" : ""} onClick={() => onChange({ ...weapon, offensiveType: k })}>
                  <DiceIcon dice={die(k)} size={16} /> {OFFENSIVE_TYPES[k]}
                </button>
              ))}
            </span>
            <span className="muted small">{weapon.offensiveType ? "Block and Evade dice are always fine." : "The one Damage Type its attack dice deal."}</span>
          </div>
        )}
        <div className="item-field" data-field="hands">
          <span className="bench-label">Hands</span>
          <span className="seg-tiles flat" role="radiogroup" aria-label="Hands">
            {([1, 2] as const).map((h) => (
              <button key={h} type="button" role="radio" aria-checked={weapon.hands === h} className={weapon.hands === h ? "on" : ""} disabled={setByProperty} onClick={() => onChange({ ...weapon, hands: h })}>
                <Hand aria-hidden="true" /> {h === 1 ? "One" : "Two"}
              </button>
            ))}
          </span>
          {setByProperty && (
            <span className="muted small item-lock">
              <Lock aria-hidden="true" /> Set by {prop!.label}
            </span>
          )}
        </div>
      </div>
      <div className="item-range" data-field="range">
        <span className="bench-label">Range</span>
        {!rangeOpen ? (
          <span className="item-range-sum">
            <span className="chip static">
              <Ruler aria-hidden="true" /> Melee {melee} tile{melee === 1 ? "" : "s"}
            </span>
            {(prop?.category === "ranged" || weapon.hybrid || (!prop && weapon.rangedRange !== undefined)) && (
              <span className="chip static">
                <Crosshair aria-hidden="true" /> Ranged {ranged} tiles
              </span>
            )}
            <span className="muted small item-lock">
              <Lock aria-hidden="true" /> {prop ? `Set by ${prop.label}` : "The defaults"} ·{" "}
              <button type="button" className="link" onClick={() => setRangeOpen(true)}>
                Change range
              </button>
            </span>
          </span>
        ) : (
          <span className="item-range-edit">
            <label className="item-range-field" title="How many tiles this weapon's Melee Pages reach">
              <span className="small">Melee range</span>
              <NumberInput label="Melee range" value={melee} min={0} max={MAX_WEAPON_RANGE} onChange={(v) => onChange({ ...weapon, meleeRange: Math.max(0, Math.min(MAX_WEAPON_RANGE, Math.round(v))) })} />
            </label>
            <label className="item-range-field" title="How many tiles this weapon's Ranged Pages reach">
              <span className="small">Ranged range</span>
              <NumberInput label="Ranged range" value={ranged} min={0} max={MAX_WEAPON_RANGE} onChange={(v) => onChange({ ...weapon, rangedRange: Math.max(0, Math.min(MAX_WEAPON_RANGE, Math.round(v))) })} />
            </label>
            {meleeKind && (
              <label className="inline check small item-hybrid" title="A melee weapon that also fires Ranged Pages">
                <input
                  type="checkbox"
                  checked={!!weapon.hybrid}
                  onChange={(e) => {
                    const { hybrid: _h, ...rest } = weapon;
                    onChange(e.target.checked ? { ...rest, hybrid: true } : rest);
                  }}
                />
                Hybrid: it can carry Ranged Pages too
              </label>
            )}
            {prop && (
              <button
                type="button"
                className="link small"
                onClick={() => {
                  const { hybrid: _h, ...rest } = withWeaponProperty(weapon, weapon.property!);
                  onChange(rest);
                  setRangeOpen(false);
                }}
              >
                Back to {prop.label}'s range
              </button>
            )}
          </span>
        )}
        {meleeKind && !weapon.hybrid && !rangeOpen && <span className="muted small">Melee weapons can't carry Ranged Pages unless they're a hybrid.</span>}
      </div>
    </SheetSection>
  );
}

/** The weapon's Pages as cards (tap to open its tab), deck copies, and the Page Points rule beside them. */
function PagesSection({ weapon, characterRank, deck, onOpen, onAdd }: { weapon: Weapon; characterRank: number; deck?: DeckHooks; onOpen: (id: string) => void; onAdd: () => void }) {
  return (
    <SheetSection title="Pages" field="pages" note={deck ? "Its moves. Tap one to design it; pick how many copies go in your Combat Deck." : "Its moves. Tap one to design it: it opens as a tab of this weapon."}>
      <div className="item-pages">
        {weapon.pages.map((p) => (
          <div key={p.id} className={"thumb-wrap" + (deck?.copies(p.id) ? " in-deck" : "")} title="Drag onto another weapon to copy it there (press and hold on a touchscreen)" {...dragSource<PageDrag>(PAGE_DRAG, { from: weapon.id, pageId: p.id })}>
            <PvCard page={p} size="thumb" onClick={() => onOpen(p.id)} />
            {deck && (
              <fieldset className="thumb-deck" data-no-drag disabled={deck.locked} title="Copies in the Combat Deck">
                <Stepper label={`copies of ${p.name || "page"}`} value={deck.copies(p.id)} max={deck.max(p)} onChange={(n) => deck.set(p.id, n)} />
              </fieldset>
            )}
          </div>
        ))}
        <button type="button" className="item-page-add" aria-label={`Add a Page to ${weapon.name || "this weapon"}`} onClick={onAdd}>
          <Plus aria-hidden="true" />
          New Page
        </button>
        <WeaponPointsGuide weapon={weapon} characterRank={characterRank} />
      </div>
    </SheetSection>
  );
}

/**
 * Page Points and Weapon Points, as far as the rulebook defines them (shared/pagePoints.ts), beside
 * the Pages they're for. A guide: nothing is checked.
 */
function WeaponPointsGuide({ weapon, characterRank }: { weapon: Weapon; characterRank: number }) {
  const rank = weapon.rank ?? characterRank;
  const per = dieCost(weapon.property);
  const lines = weaponPagePoints(weapon, characterRank);
  const weaponPoints = extraWeaponPoints(weapon.property, rank);
  const label = weapon.property ? WEAPON_PROPERTIES[weapon.property].label : "";
  const base = newDieBaseRoll(characterRank);
  const adds = Array.from({ length: MAX_ADDED_DICE }, (_, i) => addDiceCost(i + 1, weapon.property));
  return (
    <div className="item-points weapon-points" aria-label="Page Points">
      <span className="bench-label">Page Points</span>
      <p className="small">
        {label ? <b>{label}: </b> : null}a new die costs <b>{per}</b>
        {weaponPoints ? `, plus ${weaponPoints} Weapon Point${weaponPoints === 1 ? "" : "s"}` : ""}.
      </p>
      {lines.length > 0 && (
        <ul className="plain small">
          {lines.map((l) => (
            <li key={l.pageId}>
              {l.name || "Unnamed Page"}: {l.budget + l.extra} to make it Special
            </li>
          ))}
        </ul>
      )}
      <details className="small muted">
        <summary>How Page Points work</summary>
        Page Points = (10 − your Rank) × 2 + (10 − Weapon Rank {rank}) × (Light − 1). Adding 1, 2 or 3 dice costs {adds.join(", ")}; a new die rolls {base.min}-{base.max} at Rank {characterRank}. Raising a die&apos;s Max costs {RAISE_MAX_COST} and its Min (and Max) {RAISE_MIN_COST}, up to {MAX_RAISES} times. A guide, as in the rulebook: nothing is checked.
      </details>
    </div>
  );
}

/** Protection: the armor's six resistances, and how they compare with its Rank. */
function ProtectionSection({ armor, rank, armorByRank, onChange }: { armor: Armor; rank: number; armorByRank?: boolean; onChange: (a: Armor) => void }) {
  return (
    <SheetSection title="Protection" field="resistances" note="Damage (red) and Stagger damage (yellow) taken are multiplied by these. Lower is tougher.">
      <div className="equip-res">
        <ResistanceGrid
          resistances={armor.resistances ?? { slash: 1, pierce: 1, blunt: 1 }}
          staggerResistances={armor.staggerResistances ?? { slash: 1, pierce: 1, blunt: 1 }}
          labelFor={(field, k) => `${field === "resistances" ? "" : "stagger "}${k} resistance`}
          onChange={(field, r) => onChange({ ...armor, [field]: r })}
        />
      </div>
      {armorByRank && <ArmorRankHint armor={armor} rank={rank} onFit={onChange} />}
      {armor.pages.length > 0 && <OldArmorPages armor={armor} onClear={() => onChange({ ...armor, pages: [] })} />}
    </SheetSection>
  );
}

function ArmorRankHint({ armor, rank, onFit }: { armor: Armor; rank: number; onFit: (a: Armor) => void }) {
  const r = { resistances: armor.resistances ?? { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: armor.staggerResistances ?? { slash: 1, pierce: 1, blunt: 1 } };
  const fits = armorFitsRank(r, rank);
  const ok = fits.hp && fits.stagger;
  return (
    <div className={"armor-rank-hint item-rank-hint small" + (ok ? " ok" : "")} role="status">
      <Ruler aria-hidden="true" />
      <span>
        Rank {rank}: Health {describeLevels(armorLevels(rank, "hp"))}; Stagger {describeLevels(armorLevels(rank, "stagger"))}. {ok ? "This armor fits." : "This armor doesn't match yet."}
      </span>
      {!ok && (
        <button type="button" className="quiet" onClick={() => onFit(fitArmorToRank({ ...armor, ...r }, rank))}>
          Fit to Rank {rank}
        </button>
      )}
    </div>
  );
}

/**
 * Armor slots Passives and resistances only. Pages saved on Armor before that rule stay in the data
 * but aren't in the Combat Deck or combat; this says so and clears them.
 */
function OldArmorPages({ armor, onClear }: { armor: Armor; onClear: () => void }) {
  const n = armor.pages.length;
  return (
    <p className="warn-text small equip-no-pages" role="status">
      {n} old Page{n === 1 ? "" : "s"} on this armor {n === 1 ? "isn't" : "aren't"} used: armor has no Pages now.{" "}
      <ConfirmButton className="link" confirmLabel="Clear them?" ms={3000} onConfirm={onClear}>
        Clear {n === 1 ? "it" : "them"}
      </ConfirmButton>
    </p>
  );
}

/** A Weapon's VFX (the VFX Studio): plays for its Pages that have no VFX of their own. Only in a game, for the GM. */
function WeaponVfx({ value, onChange }: { value?: string; onChange: (id: string | undefined) => void }) {
  const lib = useLibrary();
  if (!lib?.gameId || !lib.isGm) return null;
  return (
    <div className="equip-vfx item-look-vfx" aria-label="Weapon VFX">
      <VfxPick gameId={lib.gameId} label="VFX when its Pages are used" value={value} onChange={onChange} want={["attack"]} hint="Plays when its Pages are used, unless a Page has its own. An Attack set plays on each hit." />
    </div>
  );
}
