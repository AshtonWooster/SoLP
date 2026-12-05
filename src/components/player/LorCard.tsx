import { Crosshair, Sparkle, Sparkles, Swords, X, Zap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { Dice, DiceKind, Page, PageType } from "../../../shared/character.ts";
import { blankDice } from "../../../shared/ruleset.ts";
import { NumberInput } from "../Fields.tsx";
import { IMAGE_ACCEPT, useImageUpload } from "../ImageUpload.tsx";
import { DiceIcon, DIE_NAMES, dieClass } from "./DiceIcon.tsx";
import { DieEffectSlots, PageEffectSlots } from "../effects/library.tsx";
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
}: {
  page: Page;
  size?: "full" | "hand" | "thumb";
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
    <button type="button" className={className} onClick={onClick} aria-label={`${page.name || t("card.unnamedPage")}, ${t("card.light", { n: page.cost })}`} aria-pressed={selected}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

const KINDS: DiceKind[] = ["slash", "pierce", "blunt", "block", "evade"];

/**
 * One die on the card being edited: type (tap the icon), Power range, Counter, and its Dice effects.
 * What the Page does in words goes in the Page's description; a die from an older Page that has its own
 * text still shows it here, to edit or (with `onMoveText`) move into the Page's description.
 */
export function DieEditor({ dice, onChange, onRemove, onMoveText }: { dice: Dice; onChange: (d: Dice) => void; onRemove: () => void; onMoveText?: () => void }) {
  // Kept while it's being edited, so clearing the text doesn't make the box vanish mid-word.
  const [hadText] = useState(() => !!dice.effect?.trim());
  const lo = 1 + dice.basePower;
  const hi = dice.sides + dice.basePower;
  // Typing a range sets the die: the low end fixes Base Power, the spread fixes the die size.
  const setRange = (min: number, max: number) => {
    const a = Math.round(min);
    const b = Math.max(a, Math.round(max));
    onChange({ ...dice, basePower: a - 1, sides: b - a + 1 });
  };
  return (
    <li className={`pv-edit-die ${dieClass(dice.kind)}`}>
      <span className="die-kind-pick">
        <DiceIcon dice={dice} size={30} />
        <select aria-label="Dice type" value={dice.kind} onChange={(e) => onChange({ ...dice, kind: e.target.value as DiceKind })}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {DIE_NAMES[k]}
            </option>
          ))}
        </select>
      </span>
      <span className="pv-range-edit" title={`1d${dice.sides}${dice.basePower >= 0 ? "+" : ""}${dice.basePower}`}>
        <NumberInput label="Lowest roll" value={lo} onChange={(n) => setRange(n, hi)} />
        <span>-</span>
        <NumberInput label="Highest roll" value={hi} onChange={(n) => setRange(lo, n)} />
      </span>
      <button
        type="button"
        className={"die-counter" + (dice.counter ? " on" : "")}
        aria-pressed={dice.counter}
        title="Counter Die: stored and used against One-Sided attacks"
        onClick={() => onChange({ ...dice, counter: !dice.counter })}
      >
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

/**
 * Edit a Page right on the card: type the cost and name where they show, tap the art to upload
 * an image, tap a die's icon to change its type, and type its range and effect.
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
  return (
    <div className={`pv-card edit full ${page.kind}`}>
      <div className="pv-top">
        <span className="pv-cost edit">
          <NumberInput label="Light cost" value={page.cost} min={0} onChange={(cost) => set({ cost: Math.max(0, Math.round(cost)) })} />
        </span>
        <select className="pv-type-select" aria-label="Page type" value={page.type} onChange={(e) => set({ type: e.target.value as PageType })}>
          {(Object.keys(TYPE_LABELS) as PageType[]).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <input className="pv-name pv-name-input" aria-label="Page name" placeholder="Page name" value={page.name} onChange={(e) => set({ name: e.target.value })} />
      <ArtPicker folder={artFolder} image={page.image} fallback=<TypeIcon type={page.type} /> onChange={(image) => set({ image })} />
      <ul className="pv-edit-dice">
        {page.dice.map((d, i) => (
          <DieEditor
            key={d.id}
            dice={d}
            onChange={(nd) => set({ dice: page.dice.map((x, j) => (j === i ? nd : x)) })}
            onRemove={() => set({ dice: page.dice.filter((_, j) => j !== i) })}
            onMoveText={() => onChange(moveDieTextToPage(page, i))}
          />
        ))}
      </ul>
      <button type="button" className="pv-add-die" onClick={() => set({ dice: [...page.dice, blankDice()] })}>
        + Add dice
      </button>
      <textarea
        className="pv-effect-in"
        aria-label="Page description"
        placeholder="Page description: what this Page and its dice do (On Use, On Hit…)"
        value={page.effect}
        onChange={(e) => set({ effect: e.target.value })}
      />
      <PageEffectSlots page={page} onChange={onChange} />
      <div className="pv-edit-foot">
        <select aria-label="Basic or Special" value={page.kind} onChange={(e) => set({ kind: e.target.value as Page["kind"] })}>
          <option value="basic">Basic Page</option>
          <option value="special">Special Page</option>
        </select>
        {onRemove && (
          <ConfirmButton className="danger" aria-label="Remove page" confirmLabel="Remove?" ms={3000} onConfirm={onRemove}>
            Remove Page
          </ConfirmButton>
        )}
      </div>
    </div>
  );
}
