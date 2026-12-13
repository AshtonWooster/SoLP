import { Check, ChevronDown, ChevronUp, Crosshair, Lock, Plus, Sparkle, Sparkles, Sword, Swords, X, Zap, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { Dice, DiceKind, Page, PageType, Weapon } from "../../../shared/character.ts";
import { blankDice } from "../../../shared/ruleset.ts";
import { NumberInput } from "../Fields.tsx";
import { IMAGE_ACCEPT, useImageUpload } from "../ImageUpload.tsx";
import { DiceIcon, DIE_NAMES, dieClass } from "./DiceIcon.tsx";
import { DieEffectNames, DieEffectSlots, PageEffectNames, PageEffectSlots, useDieEffectNames, useLibrary } from "../effects/library.tsx";
import { DieVfxPick, PageVfxSlots } from "../vfx/PageVfxSlots.tsx";
import { blankDieOf, dieBounds, moveItem, rangeBar, withRange } from "../../../shared/pageEditor.ts";
import { newDieBaseRoll } from "../../../shared/pagePoints.ts";
import { breaksOffensiveType, offensiveMismatches, offensiveTypeHint, pagePointsGuide, propertyLabel, reachNote, type DesignerWeapon } from "../../../shared/pageDesigner.ts";
import { OFFENSIVE_TYPES } from "../../../shared/ruleset.ts";
import { effectText } from "../effects/EffectBuilder.tsx";
import { moveDieTextToPage } from "../../../shared/pageLibrary.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { t, useT } from "../../i18n/index.ts";

const TYPE_ICON_SHAPES: Record<PageType, LucideIcon> = {
  melee: Swords,
  ranged: Crosshair,
  massSummation: Sparkle,
  massIndividual: Sparkles,
  instant: Zap,
};

/** A Page type's emblem: drawn, not an emoji, so it takes the theme's colours on every device. */
export function TypeIcon({ type, className }: { type: PageType; className?: string }) {
  const Icon = TYPE_ICON_SHAPES[type] ?? Swords;
  return <Icon className={className} aria-hidden="true" />;
}

export const TYPE_LABELS: Record<PageType, string> = {
  melee: "Melee",
  ranged: "Ranged",
  massSummation: "Mass Attack (Summation)",
  massIndividual: "Mass Attack (Individual)",
  instant: "Instant",
};

/**
 * A Page as a Library of Ruina card: Light cost, type, name banner, 4:3 art and dice icons.
 * "full" is the left side of the enlarged view, "hand" the cards in a player's hand, "thumb" a small preview.
 */
/** A Page type's name in the current language. */
export const typeLabel = (type: PageType) => t(`pageType.${type}`, undefined);

export function PvCard({
  page,
  size = "full",
  selected,
  dim,
  onClick,
  from,
}: {
  page: Page;
  size?: "full" | "hand" | "thumb";
  /** The Weapon this Page comes from, shown when a character has more than one (shared/ruleset.ts weaponOfPage). */
  from?: string;
  selected?: boolean;
  /** Can't be used right now (e.g. not enough Light). */
  dim?: boolean;
  onClick?: () => void;
}) {
  const className = `pv-card ${size} ${page.kind}${selected ? " selected" : ""}${dim ? " dim" : ""}`;
  useT();
  const body = (
    <>
      <div className="pv-top">
        <span className="pv-cost" aria-label={t("card.light", { n: page.cost })}>
          {page.cost}
        </span>
        <span className="pv-type" title={typeLabel(page.type)}>
          <TypeIcon type={page.type} />
        </span>
      </div>
      <div className="pv-name">{page.name || t("card.unnamed")}</div>
      {from && (
        <div className="pv-from" title={t("card.fromWeapon", { name: from })}>
          <Sword aria-hidden="true" />
          <span>{from}</span>
        </div>
      )}
      <div className="pv-art">{page.image ? <img src={page.image} alt="" /> : <span className="pc-icon big"><TypeIcon type={page.type} /></span>}</div>
      <div className="pv-bottom">
        {page.dice.map((d) => (
          <DiceIcon key={d.id} dice={d} size={size === "thumb" ? 14 : size === "hand" ? 20 : 24} />
        ))}
      </div>
      {size === "full" && (
        <div className="pv-kind">
          {page.kind === "special" ? t("card.special") : t("card.basic")} · {typeLabel(page.type)} · {t("card.light", { n: page.cost })}
        </div>
      )}
    </>
  );
  return onClick ? (
    <button type="button" className={className} onClick={onClick} aria-label={`${page.name || t("card.unnamedPage")}, ${t("card.light", { n: page.cost })}${from ? `, ${t("card.fromWeapon", { name: from })}` : ""}`} aria-pressed={selected}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

const KINDS: DiceKind[] = ["slash", "pierce", "blunt", "block", "evade"];

/**
 * One die on the card being edited, on one row: its type (tap one of the five icons), Power range (type
 * the two ends; the bar shows where it sits), Counter, and its Dice effects. What the Page does in words
 * goes in the Page's description; a die from an older Page that has its own text still shows it here, to
 * edit or (with `onMoveText`) move into the Page's description.
 */
export function DieEditor({
  dice,
  onChange,
  onRemove,
  onMoveText,
  onMove,
  weapon,
}: {
  dice: Dice;
  onChange: (d: Dice) => void;
  onRemove: () => void;
  onMoveText?: () => void;
  /** Reordering: move this die up (-1) or down (1). Missing at that end of the list. */
  onMove?: { up?: () => void; down?: () => void };
  /** The Weapon the Page is made for: dice types its Offensive Type doesn't allow are dimmed, with why. */
  weapon?: Pick<Weapon, "offensiveType" | "name">;
}) {
  // Kept while it's being edited, so clearing the text doesn't make the box vanish mid-word.
  const [hadText] = useState(() => !!dice.effect?.trim());
  const { lo, hi } = dieBounds(dice);
  const bar = rangeBar(lo, hi);
  return (
    <li className={`pv-edit-die die-row ${dieClass(dice.kind)}${breaksOffensiveType(dice.kind, weapon) ? " breaks" : ""}`}>
      {onMove && (
        <span className="die-move">
          <button type="button" className="icon" aria-label="Move this die up" disabled={!onMove.up} onClick={onMove.up}>
            <ChevronUp aria-hidden="true" />
          </button>
          <button type="button" className="icon" aria-label="Move this die down" disabled={!onMove.down} onClick={onMove.down}>
            <ChevronDown aria-hidden="true" />
          </button>
        </span>
      )}
      <span className="die-kinds" role="radiogroup" aria-label="Dice type">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={dice.kind === k}
            aria-label={DIE_NAMES[k]}
            title={offensiveTypeHint(k, weapon) || DIE_NAMES[k]}
            className={"die-kind" + (dice.kind === k ? " on" : "") + (breaksOffensiveType(k, weapon) ? " off" : "")}
            onClick={() => onChange({ ...dice, kind: k })}
          >
            <DiceIcon dice={{ ...dice, kind: k }} size={26} />
          </button>
        ))}
      </span>
      <span className="pv-range-edit" title={`1d${dice.sides}${dice.basePower >= 0 ? "+" : ""}${dice.basePower}`}>
        <NumberInput label="Lowest roll" value={lo} onChange={(n) => onChange(withRange(dice, n, hi))} />
        <span className="die-bar" aria-hidden="true">
          <i style={{ left: `${bar.left}%`, width: `${bar.width}%` }} />
        </span>
        <NumberInput label="Highest roll" value={hi} onChange={(n) => onChange(withRange(dice, lo, n))} />
      </span>
      <button
        type="button"
        role="switch"
        className={"die-counter die-switch" + (dice.counter ? " on" : "")}
        aria-checked={dice.counter}
        title="Counter Die: stored and used against One-Sided attacks"
        onClick={() => onChange({ ...dice, counter: !dice.counter })}
      >
        <span className="switch-track" aria-hidden="true" />
        Counter
      </button>
      <ConfirmButton className="icon die-remove" aria-label="Remove dice" confirmLabel={<X aria-hidden="true" />} confirmHint="Tap again to remove this die" onConfirm={onRemove}>
        <X aria-hidden="true" />
      </ConfirmButton>
      {(hadText || !!dice.effect) && (
        <span className="die-effect-old">
          <input
            className="die-effect-in"
            aria-label="This die's own text"
            title="Older Pages kept text on each die. New text goes in the Page description."
            placeholder="This die's own text (clear it to remove)"
            value={dice.effect ?? ""}
            onChange={(e) => onChange({ ...dice, effect: e.target.value || undefined })}
          />
          {onMoveText && dice.effect?.trim() && (
            <button type="button" className="link small" onClick={onMoveText} title="Add it to the bottom of the Page description and take it off this die">
              Move to Page description
            </button>
          )}
        </span>
      )}
      <DieEffectSlots dice={dice} onChange={onChange} />
      <DieVfxPick dice={dice} onChange={onChange} />
    </li>
  );
}

/**
 * Buttons that add a die of each type to the end of a Page (or item). With a character's Rank, a new die
 * rolls that Rank's base range (Act 6, "New Dice Base Rolls"); types the Weapon's Offensive Type doesn't
 * allow are dimmed, with why.
 */
export function AddDieButtons({ onAdd, disabled, rank, weapon, note }: { onAdd: (d: Dice) => void; disabled?: boolean; rank?: number; weapon?: Pick<Weapon, "offensiveType" | "name">; note?: string }) {
  const base = rank ? newDieBaseRoll(rank) : undefined;
  return (
    <div className="add-dice" role="group" aria-label="Add a die">
      <span className="muted small">Add a die:</span>
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          className={"add-die" + (breaksOffensiveType(k, weapon) ? " off" : "")}
          disabled={disabled}
          aria-label={`Add a ${DIE_NAMES[k]} die`}
          title={offensiveTypeHint(k, weapon) || undefined}
          onClick={() => onAdd(base ? withRange(blankDieOf(k), base.min, base.max) : blankDieOf(k))}
        >
          <DiceIcon dice={{ id: k, kind: k, counter: false, sides: 4, basePower: 2 }} size={20} />
          {DIE_NAMES[k]}
        </button>
      ))}
      {note && <span className="muted small add-dice-note">{note}</span>}
    </div>
  );
}

/** The 4:3 art area of a card being edited: tap it to upload an image (without a folder, it only shows the art). */
export function ArtPicker({ folder, image, fallback, onChange, label = "Page art" }: { folder?: string; image?: string; fallback: React.ReactNode; onChange: (image: string | undefined) => void; label?: string }) {
  const { busy, error, pick, editor } = useImageUpload(folder ?? "", "art", (url) => onChange(url));
  if (!folder) return <div className="pv-art">{image ? <img src={image} alt="" /> : <span className="pc-icon big">{fallback}</span>}</div>;
  return (
    <>
      <label className={"pv-art pickable" + (busy ? " busy" : "")} title={image ? "Change art" : "Add art"}>
        {image ? <img src={image} alt="" /> : <span className="pv-art-hint">{busy ? "Uploading…" : "Tap to add art (4:3)"}</span>}
        {busy && image && <span className="pv-art-hint over">Uploading…</span>}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          hidden
          aria-label={label}
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            pick(file);
          }}
        />
      </label>
      {image && (
        <button type="button" className="link small pv-art-remove" onClick={() => onChange(undefined)}>
          Remove art
        </button>
      )}
      {error && <span className="error small">{error}</span>}
      {editor}
    </>
  );
}

/** One line of a die's Dice effects on the preview card: hover a name for what it does. */
function PreviewDieLine({ dice }: { dice: Dice }) {
  const names = useDieEffectNames(dice);
  if (!names.length) return null;
  return (
    <p className="bench-line">
      <DiceIcon dice={dice} size={15} />
      <DieEffectNames dice={dice} />
    </p>
  );
}


const TYPES = Object.keys(TYPE_LABELS) as PageType[];
const SHORT_TYPE: Record<PageType, string> = { melee: "Melee", ranged: "Ranged", massSummation: "Mass · Sum", massIndividual: "Mass · Each", instant: "Instant" };

/** Where a Page is being made, for the Page designer's context strip and its rule hints. */
export interface PageContext {
  /** The Weapon the Page is on: its name, property, Offensive Type and ranges. */
  weapon?: DesignerWeapon;
  /** The character's Rank, for Page Points and a new die's range. */
  characterRank?: number;
  /** Chips for a host without a Weapon ("Proficiency: Keen Eye", "Game library"). */
  chips?: string[];
}

/** The other Pages beside this one (a Weapon's), as a ribbon to switch between them, and + to add one. */
export interface PageRibbon {
  pages: Page[];
  onSelect: (pageId: string) => void;
  onAdd?: () => void;
}

/**
 * Page Points for a Page on a Weapon (Act 6, "Creating Special Pages"): its budget, how it's worked
 * out, and what each change costs. A guide, as in the rulebook: nothing is checked or blocked.
 */
export function PagePointsPanel({ page, weapon, characterRank }: { page: Page; weapon: Pick<Weapon, "property" | "rank">; characterRank: number }) {
  const g = pagePointsGuide(page, weapon, characterRank);
  const rankPart = (10 - g.characterRank) * 2;
  return (
    <section className="pd-points" aria-label="Page Points">
      <div className="pd-points-top">
        <span className="bench-label">Page Points</span>
        <strong className="pd-points-total">{g.total}</strong>
      </div>
      <p className="small pd-points-lead">{page.kind === "special" ? "To spend on this Special Page's changes." : "Make it a Special Page to spend these on its changes."}</p>
      <ul className="plain small pd-points-lines">
        <li>
          <span>(10 − Rank {g.characterRank}) × 2</span>
          <b>{rankPart}</b>
        </li>
        <li>
          <span>
            (10 − Weapon Rank {g.weaponRank}) × ({g.light} Light − 1)
          </span>
          <b>{g.budget - rankPart}</b>
        </li>
        {g.extra > 0 && (
          <li>
            <span>Extra for its Light Cost ({weapon.property === "heavy" ? "Heavy" : "High Caliber"})</span>
            <b>{g.extra}</b>
          </li>
        )}
      </ul>
      <ul className="plain small pd-points-prices">
        <li>
          New dice: {g.addDice.map((c, i) => `${i + 1} for ${c}`).join(" · ")}, each rolling {g.newDie.min}–{g.newDie.max} at Rank {g.characterRank}
        </li>
        <li>
          Raise a die&apos;s Max: {g.raiseMax} · its Min (and Max): {g.raiseMin}, up to {g.maxRaises} times
        </li>
      </ul>
      <p className="muted small">A guide, as in the rulebook: nothing is checked.</p>
    </section>
  );
}

/** The lines the slotted effects write on the card, for the Card text section: "On Use: …", "Slash 1: …". */
function AutoLines({ page }: { page: Page }) {
  const lib = useLibrary();
  if (!lib) return null;
  const line = (ids: string[] | undefined) =>
    (ids ?? [])
      .map((id) => lib.library[id])
      .filter((d) => !!d?.name)
      .map((d) => effectText(d, lib.library) || d.note || d.name)
      .join(" ");
  const lines = [
    ...(page.effectIds?.length ? [`On Use: ${line(page.effectIds)}`] : []),
    ...page.dice.flatMap((d, i) => (d.effectIds?.length ? [`${DIE_NAMES[d.kind]} ${i + 1}: ${line(d.effectIds)}`] : [])),
  ].filter((l) => !l.endsWith(": "));
  if (!lines.length) return null;
  return (
    <div className="pd-autolines small" aria-label="Written for you from the slotted effects">
      <span className="muted">Written on the card for you, from the slotted effects:</span>
      {lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
    </div>
  );
}

/**
 * The Page designer: one workbench for every place a Page is made (a Weapon, the Page library, a
 * Proficiency, an NPC, E.G.O., the Learn lessons). Across the top, where it is (the Weapon and the rules
 * it brings) and the other Pages beside it; then the card as players will see it, narrow, with its Page
 * Points under it (tap a part of the card to jump to it), beside a wide form: name, Light, type (with
 * that type's own settings) and Basic or Special; one row per die; On Use effects and VFX; and the card
 * text. An action bar at the bottom holds the host's controls, Remove and Done. Hosts that pass nothing
 * but the Page get the card and the form, as before.
 */
export function PageCardEditor({
  page,
  onChange,
  onRemove,
  artFolder,
  context,
  ribbon,
  actions,
  status,
  onDone,
  doneLabel = "Done",
}: {
  page: Page;
  onChange: (p: Page) => void;
  onRemove?: () => void;
  /** Where art uploads go; without it the art can't be changed. */
  artFolder?: string;
  context?: PageContext;
  ribbon?: PageRibbon;
  /** Host controls for the action bar (copy to another Weapon, copies in the deck…). */
  actions?: React.ReactNode;
  /** "Saving…", "Saved" or an error, shown in the action bar. */
  status?: string;
  onDone?: () => void;
  doneLabel?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const weapon = context?.weapon;
  const rank = context?.characterRank;
  const set = (patch: Partial<Page>) => onChange({ ...page, ...patch });
  /** A new type drops the fields only the old type uses (a Mass Attack's target limit, an Instant Page's range). */
  const setType = (type: Page["type"]) => {
    const { maxTargets, instantRange, ...rest } = page;
    const mass = type === "massSummation" || type === "massIndividual";
    onChange({ ...rest, type, ...(mass && maxTargets ? { maxTargets } : {}), ...(type === "instant" && instantRange !== undefined ? { instantRange } : {}) });
  };
  const withoutKey = <K extends keyof Page>(k: K) => {
    const next = { ...page };
    delete next[k];
    onChange(next);
  };
  const setDice = (dice: Dice[]) => set({ dice });
  /** Tapping a part of the card jumps to its field. */
  const jump = (selector: string) => {
    const el = root.current?.querySelector<HTMLElement>(selector);
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    el.focus({ preventScroll: true });
  };
  const mass = page.type === "massSummation" || page.type === "massIndividual";
  const reach = reachNote(page.type, weapon);
  const mismatched = offensiveMismatches(page.dice, weapon);
  const base = rank ? newDieBaseRoll(rank) : undefined;
  const chips = [
    ...(weapon ? [weapon.name?.trim() || "Unnamed Weapon"] : []),
    ...(weapon?.property ? [propertyLabel(weapon)] : []),
    ...(weapon?.offensiveType ? [`Offensive Type ${OFFENSIVE_TYPES[weapon.offensiveType]}`] : []),
    ...(weapon && rank ? [`Weapon Rank ${weapon.rank ?? rank} · your Rank ${rank}`] : []),
    ...(context?.chips ?? []),
  ];
  const hasBar = !!(actions || status || onDone || onRemove);
  return (
    <div className={`page-bench page-designer ${page.kind}`} ref={root}>
      {(chips.length > 0 || ribbon) && (
        <div className="pd-head">
          {chips.length > 0 && (
            <div className="pd-context" aria-label="Where this Page is made">
              {chips.map((c, i) => (
                <span key={i} className={"pd-chip" + (i === 0 && weapon ? " main" : "")}>
                  {i === 0 && weapon && <Sword aria-hidden="true" />}
                  {c}
                </span>
              ))}
            </div>
          )}
          {ribbon && (
            <div className="pd-ribbon" role="tablist" aria-label="Pages">
              {ribbon.pages.map((p) => (
                <button key={p.id} type="button" role="tab" aria-selected={p.id === page.id} className={`pd-rib ${p.kind}` + (p.id === page.id ? " on" : "")} onClick={() => ribbon.onSelect(p.id)}>
                  <span className="pv-cost">{p.cost}</span>
                  <span className="pd-rib-name">{p.name || "Unnamed Page"}</span>
                  <span className="pd-rib-dice" aria-hidden="true">
                    {p.dice.map((d) => (
                      <DiceIcon key={d.id} dice={d} size={15} />
                    ))}
                  </span>
                  <span className="pd-rib-kind">{p.kind === "special" ? "Special" : "Basic"}</span>
                </button>
              ))}
              {ribbon.onAdd && (
                <button type="button" className="pd-rib new" onClick={ribbon.onAdd}>
                  <Plus aria-hidden="true" />
                  New Page
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <div className="bench-grid">
        <div className="bench-preview" aria-label="Preview">
          <div className="pd-caption">
            <span className="bench-label">Live card</span>
            <span className="muted small">tap a part to edit it</span>
          </div>
          <div className={`pv-card full bench-card ${page.kind}`}>
            <div className="pv-top">
              <button type="button" className="pd-hot pv-cost" aria-label="Edit the Light cost" onClick={() => jump('[data-pd="cost"] input')}>
                {page.cost}
              </button>
              <button type="button" className="pd-hot pv-type" title={TYPE_LABELS[page.type]} aria-label="Edit the Page type" onClick={() => jump('[aria-label="Page type"] [aria-checked="true"]')}>
                <TypeIcon type={page.type} />
              </button>
            </div>
            <button type="button" className="pd-hot pv-name" aria-label="Edit the name" onClick={() => jump('[data-pd="name"]')}>
              {page.name || "Unnamed Page"}
            </button>
            {weapon?.name?.trim() && (
              <div className="pv-from">
                <Sword aria-hidden="true" />
                <span>{weapon.name}</span>
              </div>
            )}
            <ArtPicker folder={artFolder} image={page.image} fallback={<TypeIcon type={page.type} />} onChange={(image) => set({ image })} />
            <div className="pv-bottom">
              {page.dice.map((d, i) => (
                <button key={d.id} type="button" className="pd-hot pd-die" aria-label={`Edit die ${i + 1}`} onClick={() => jump(`.pv-edit-dice > li:nth-child(${i + 1}) .die-kind.on`)}>
                  <DiceIcon dice={d} size={24} />
                </button>
              ))}
              <button type="button" className="pd-hot pd-die add" aria-label="Go to Add a die" onClick={() => jump(".add-dice .add-die")}>
                <Plus aria-hidden="true" />
              </button>
            </div>
            <div className="bench-text">
              <PageEffectNames page={page} />
              {page.dice.map((d) => (
                <PreviewDieLine key={d.id} dice={d} />
              ))}
              {page.effect.trim() && (
                <button type="button" className="pd-hot bench-desc" aria-label="Edit the card text" onClick={() => jump('[aria-label="Page description"]')}>
                  {page.effect}
                </button>
              )}
            </div>
            <div className="pv-kind">
              {page.kind === "special" ? "Special" : "Basic"} · {TYPE_LABELS[page.type]} · {page.cost} Light
            </div>
          </div>
          {weapon && rank ? <PagePointsPanel page={page} weapon={weapon} characterRank={rank} /> : null}
        </div>

        <div className="bench-form">
          <section className="bench-sec" aria-label="Basics">
            <div className="bench-row">
              <label className="bench-field grow">
                <span className="bench-label">Name</span>
                <input className="bench-name" data-pd="name" aria-label="Page name" placeholder="Page name" value={page.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <div className="bench-field">
                <span className="bench-label">Light cost</span>
                <span className="gem-stepper" data-pd="cost">
                  <button type="button" className="icon" aria-label="Less Light" disabled={page.cost <= 0} onClick={() => set({ cost: Math.max(0, page.cost - 1) })}>
                    −
                  </button>
                  <span className="pv-cost edit">
                    <NumberInput label="Light cost" value={page.cost} min={0} onChange={(cost) => set({ cost: Math.max(0, Math.round(cost)) })} />
                  </span>
                  <button type="button" className="icon" aria-label="More Light" onClick={() => set({ cost: page.cost + 1 })}>
                    +
                  </button>
                </span>
              </div>
            </div>
            <div className="bench-row">
              <div className="bench-field">
                <span className="bench-label">Type</span>
                <span className="seg-tiles" role="radiogroup" aria-label="Page type">
                  {TYPES.map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={page.type === t} title={TYPE_LABELS[t]} className={page.type === t ? "on" : ""} onClick={() => setType(t)}>
                      <TypeIcon type={t} />
                      {SHORT_TYPE[t]}
                    </button>
                  ))}
                </span>
              </div>
              <div className="bench-field">
                <span className="bench-label">Rarity</span>
                <span className="seg-tiles flat" role="radiogroup" aria-label="Basic or Special">
                  {(["basic", "special"] as const).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={page.kind === k} className={(page.kind === k ? "on " : "") + k} onClick={() => set({ kind: k })}>
                      {k === "basic" ? "Basic" : "Special"}
                    </button>
                  ))}
                </span>
              </div>
            </div>
            <div className="pd-typeopt" role="group" aria-label={`${SHORT_TYPE[page.type]} settings`}>
              <span className="pd-typeopt-name">{SHORT_TYPE[page.type]}</span>
              {reach && <span>{reach}</span>}
              {mass && (
                <label className="bench-inline">
                  <input
                    type="checkbox"
                    aria-label="Limit how many targets"
                    checked={!!page.maxTargets}
                    onChange={(e) => (e.target.checked ? set({ maxTargets: 2 }) : withoutKey("maxTargets"))}
                  />
                  {page.maxTargets ? (
                    <>
                      at most <NumberInput label="Most targets" value={page.maxTargets} min={1} max={20} onChange={(n) => set({ maxTargets: Math.min(20, Math.max(1, Math.round(n))) })} /> targets
                    </>
                  ) : (
                    <span className="muted">Any number in range</span>
                  )}
                </label>
              )}
              {page.type === "instant" && (
                <label className="bench-inline">
                  Reaches
                  <NumberInput label="Instant range" value={page.instantRange ?? 0} min={0} max={50} onChange={(n) => (Math.round(n) > 0 ? set({ instantRange: Math.min(50, Math.round(n)) }) : withoutKey("instantRange"))} />
                  <span className="muted">{page.instantRange ? "tiles" : "tiles (0: only its user)"}</span>
                </label>
              )}
            </div>
          </section>

          <section className="bench-sec" aria-label="Dice">
            <h4 className="bench-head">
              Dice <span className="muted small">Top to bottom is Clash order · Final Power = roll + Base Power</span>
            </h4>
            <ul className="pv-edit-dice">
              {page.dice.map((d, i) => (
                <DieEditor
                  key={d.id}
                  dice={d}
                  weapon={weapon}
                  onChange={(nd) => setDice(page.dice.map((x, j) => (j === i ? nd : x)))}
                  onRemove={() => setDice(page.dice.filter((_, j) => j !== i))}
                  onMoveText={() => onChange(moveDieTextToPage(page, i))}
                  onMove={
                    page.dice.length > 1
                      ? {
                          up: i > 0 ? () => setDice(moveItem(page.dice, i, i - 1)) : undefined,
                          down: i < page.dice.length - 1 ? () => setDice(moveItem(page.dice, i, i + 1)) : undefined,
                        }
                      : undefined
                  }
                />
              ))}
            </ul>
            {page.dice.length === 0 && <p className="muted small">No dice yet.</p>}
            <AddDieButtons onAdd={(d) => setDice([...page.dice, d])} rank={rank} weapon={weapon} note={base ? `A new die rolls ${base.min}–${base.max} at Rank ${rank}.` : undefined} />
            {mismatched.length > 0 && (
              <p className="pd-warn small" role="status">
                <Lock aria-hidden="true" />
                {mismatched.length === 1 ? `Die ${mismatched[0] + 1} breaks` : `Dice ${mismatched.map((i) => i + 1).join(", ")} break`} {weapon?.name?.trim() || "the Weapon"}&apos;s Offensive Type ({OFFENSIVE_TYPES[weapon!.offensiveType!]}). Block and Evade are always fine.
              </p>
            )}
          </section>

          <section className="bench-sec" aria-label="On Use">
            <h4 className="bench-head">
              On Use <span className="muted small">Effects and VFX when the Page is used, no die needed</span>
            </h4>
            <PageEffectSlots page={page} onChange={onChange} />
            <PageVfxSlots page={page} onChange={onChange} />
          </section>

          <section className="bench-sec" aria-label="Description">
            <h4 className="bench-head">
              Card text <span className="muted small">One description for the whole Page, at the bottom of the card</span>
            </h4>
            <AutoLines page={page} />
            <textarea
              className="pv-effect-in"
              aria-label="Page description"
              placeholder="What this Page and its dice do (On Use, On Hit…), or a line of flavour"
              value={page.effect}
              onChange={(e) => set({ effect: e.target.value })}
            />
          </section>
        </div>
      </div>
      {hasBar && (
        <div className="pd-actions">
          {status && (
            <span className={"save-state" + (status === "Saved" ? " saved" : "")} role="status">
              {status === "Saved" && <Check aria-hidden="true" />}
              {status}
            </span>
          )}
          <span className="pd-actions-host">{actions}</span>
          {onRemove && (
            <ConfirmButton className="danger" aria-label="Remove page" confirmLabel="Remove?" ms={3000} onConfirm={onRemove}>
              Remove Page
            </ConfirmButton>
          )}
          {onDone && (
            <button type="button" className="primary" onClick={onDone}>
              {doneLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
