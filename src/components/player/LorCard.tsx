import { ChevronDown, ChevronUp, Crosshair, Sparkle, Sparkles, Sword, Swords, X, Zap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { Dice, DiceKind, Page, PageType } from "../../../shared/character.ts";
import { blankDice } from "../../../shared/ruleset.ts";
import { NumberInput } from "../Fields.tsx";
import { IMAGE_ACCEPT, useImageUpload } from "../ImageUpload.tsx";
import { DiceIcon, DIE_NAMES, dieClass } from "./DiceIcon.tsx";
import { DieEffectNames, DieEffectSlots, PageEffectNames, PageEffectSlots, useDieEffectNames } from "../effects/library.tsx";
import { PageVfxSlots } from "../vfx/PageVfxSlots.tsx";
import { blankDieOf, dieBounds, moveItem, rangeBar, withRange } from "../../../shared/pageEditor.ts";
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
}: {
  dice: Dice;
  onChange: (d: Dice) => void;
  onRemove: () => void;
  onMoveText?: () => void;
  /** Reordering: move this die up (-1) or down (1). Missing at that end of the list. */
  onMove?: { up?: () => void; down?: () => void };
}) {
  // Kept while it's being edited, so clearing the text doesn't make the box vanish mid-word.
  const [hadText] = useState(() => !!dice.effect?.trim());
  const { lo, hi } = dieBounds(dice);
  const bar = rangeBar(lo, hi);
  return (
    <li className={`pv-edit-die die-row ${dieClass(dice.kind)}`}>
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
            title={DIE_NAMES[k]}
            className={"die-kind" + (dice.kind === k ? " on" : "")}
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
    </li>
  );
}

/** Buttons that add a die of each type to the end of a Page (or item). */
export function AddDieButtons({ onAdd, disabled }: { onAdd: (d: Dice) => void; disabled?: boolean }) {
  return (
    <div className="add-dice" role="group" aria-label="Add a die">
      <span className="muted small">Add a die:</span>
      {KINDS.map((k) => (
        <button key={k} type="button" className="add-die" disabled={disabled} aria-label={`Add a ${DIE_NAMES[k]} die`} onClick={() => onAdd(blankDieOf(k))}>
          <DiceIcon dice={{ id: k, kind: k, counter: false, sides: 4, basePower: 2 }} size={20} />
          {DIE_NAMES[k]}
        </button>
      ))}
    </div>
  );
}

/** The 4:3 art area of a card being edited: tap it to upload an image (without a folder, it only shows the art). */
export function ArtPicker({ folder, image, fallback, onChange }: { folder?: string; image?: string; fallback: React.ReactNode; onChange: (image: string | undefined) => void }) {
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
          aria-label="Page art"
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

/**
 * The Page editor: the card as players will see it on one side (tap its art to change it), and the
 * Page's parts on the other, each in its own section: name, Light cost, type and Basic or Special; its
 * dice, one row each; On Use effects and VFX that play when it's used; and one description for the
 * whole Page. Side by side when there's room, one above the other when there isn't.
 */
export function PageCardEditor({
  page,
  onChange,
  onRemove,
  artFolder,
}: {
  page: Page;
  onChange: (p: Page) => void;
  onRemove?: () => void;
  /** Where art uploads go; without it the art can't be changed. */
  artFolder?: string;
}) {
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
  return (
    <div className={`page-bench ${page.kind}`}>
      <div className="bench-grid">
      <div className="bench-preview" aria-label="Preview">
        <div className={`pv-card full bench-card ${page.kind}`}>
          <div className="pv-top">
            <span className="pv-cost">{page.cost}</span>
            <span className="pv-type" title={TYPE_LABELS[page.type]}>
              <TypeIcon type={page.type} />
            </span>
          </div>
          <div className="pv-name">{page.name || "Unnamed Page"}</div>
          <ArtPicker folder={artFolder} image={page.image} fallback={<TypeIcon type={page.type} />} onChange={(image) => set({ image })} />
          <div className="pv-bottom">
            {page.dice.map((d) => (
              <DiceIcon key={d.id} dice={d} size={24} />
            ))}
          </div>
          <div className="bench-text">
            <PageEffectNames page={page} />
            {page.dice.map((d) => (
              <PreviewDieLine key={d.id} dice={d} />
            ))}
            {page.effect.trim() && <p className="bench-desc">{page.effect}</p>}
          </div>
          <div className="pv-kind">
            {page.kind === "special" ? "Special" : "Basic"} · {TYPE_LABELS[page.type]} · {page.cost} Light
          </div>
        </div>
      </div>

      <div className="bench-form">
        <section className="bench-sec" aria-label="Basics">
          <div className="bench-row">
            <label className="bench-field grow">
              <span className="bench-label">Name</span>
              <input className="bench-name" aria-label="Page name" placeholder="Page name" value={page.name} onChange={(e) => set({ name: e.target.value })} />
            </label>
            <div className="bench-field">
              <span className="bench-label">Light cost</span>
              <span className="gem-stepper">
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
          {(page.type === "massSummation" || page.type === "massIndividual") && (
            <div className="bench-row">
              <label className="bench-field">
                <span className="bench-label">Targets</span>
                <span className="bench-inline">
                  <input
                    type="checkbox"
                    aria-label="Limit how many targets"
                    checked={!!page.maxTargets}
                    onChange={(e) => (e.target.checked ? set({ maxTargets: 2 }) : withoutKey("maxTargets"))}
                  />
                  {page.maxTargets ? (
                    <>
                      at most <NumberInput label="Most targets" value={page.maxTargets} min={1} max={20} onChange={(n) => set({ maxTargets: Math.min(20, Math.max(1, Math.round(n))) })} />
                    </>
                  ) : (
                    <span className="muted small">Any number in range</span>
                  )}
                </span>
              </label>
            </div>
          )}
          {page.type === "instant" && (
            <div className="bench-row">
              <label className="bench-field">
                <span className="bench-label">Range</span>
                <span className="bench-inline">
                  <NumberInput label="Instant range" value={page.instantRange ?? 0} min={0} max={50} onChange={(n) => (Math.round(n) > 0 ? set({ instantRange: Math.min(50, Math.round(n)) }) : withoutKey("instantRange"))} />
                  <span className="muted small">{page.instantRange ? "tiles" : "tiles (0: only its user)"}</span>
                </span>
              </label>
            </div>
          )}
        </section>

        <section className="bench-sec" aria-label="Dice">
          <h4 className="bench-head">
            Dice <span className="muted small">Final Power = roll + Base Power</span>
          </h4>
          <ul className="pv-edit-dice">
            {page.dice.map((d, i) => (
              <DieEditor
                key={d.id}
                dice={d}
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
          <AddDieButtons onAdd={(d) => setDice([...page.dice, d])} />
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
            Description <span className="muted small">One for the whole Page, at the bottom of the card</span>
          </h4>
          <textarea
            className="pv-effect-in"
            aria-label="Page description"
            placeholder="What this Page and its dice do (On Use, On Hit…)"
            value={page.effect}
            onChange={(e) => set({ effect: e.target.value })}
          />
        </section>

        {onRemove && (
          <div className="pv-edit-foot">
            <ConfirmButton className="danger" aria-label="Remove page" confirmLabel="Remove?" ms={3000} onConfirm={onRemove}>
              Remove Page
            </ConfirmButton>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
