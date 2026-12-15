// The sentence builder for automated effects: every blank is a menu, and the card text is written
// from the picks as you go. See shared/effects.ts for what each piece does at the table.
import { Cpu, Play, Shield, Swords, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import {
  ACTION_OPTIONS,
  CHOICE_ACTIONS,
  MAX_CHOICES,
  MAX_CHOICE_ACTIONS,
  type Choice,
  alphabetical,
  AMOUNT_OPTIONS,
  blankAction,
  blankActionFor,
  blankCheck,
  blankRule,
  withLibraryStatuses,
  blankNear,
  CHECK_OPTIONS,
  DECAY_OPTIONS,
  DICE_PICKS,
  CAP_SELF,
  IGNORE_OPTIONS,
  IGNORE_WHOSE_OPTIONS,
  MAX_SKIP_TURNS,
  isPageDiceAction,
  actionFits,
  RELATIVE_DICE_PICKS,
  PAGE_DICE_WHENS,
  MAX_STACKS,
  MAX_COPIES,
  NEAR_EVENTS,
  DIE_SIZES,
  describeEffect,
  describeRule,
  EFFECT_KINDS,
  EFFECT_WHENS,
  effectWarnings,
  isAlwaysOn,
  MAX_REQUIRES,
  LIMIT_OPTIONS,
  PAGE_IS_OPTIONS,
  PERCENT_ACTIONS,
  RESIST_LEVELS,
  whenOptions,
  WHO_OPTIONS,
  type Action,
  type ActionKind,
  type Amount,
  type Check,
  type CheckKind,
  type EffectDef,
  type EffectKind,
  PASSIVE_SLOTS,
  type PassiveSlot,
  type Pool,
  type Rule,
  type Whose,
} from "../../../shared/effects.ts";
import { tryEffect, type TryResult } from "../../../shared/effects-try.ts";
import { blankPage, PRIMARY_STATS, SECONDARY_STATS } from "../../../shared/ruleset.ts";
import { proficiencyPaths, wouldLoop } from "../../../shared/proficiencies.ts";
import { PageCardEditor } from "../player/LorCard.tsx";
import { NumberInput } from "../Fields.tsx";

/** The icon on each "Made for" tile of a Passive. */
const SLOT_ICONS: Record<PassiveSlot, LucideIcon> = { augment: Cpu, weapon: Swords, armor: Shield };

const STATS = alphabetical([...PRIMARY_STATS, ...SECONDARY_STATS].map((s) => ({ value: s.key, label: s.label })));
const STAT_NAMES = Object.fromEntries(STATS.map((s) => [s.value, s.label]));

/** The effect's card text, written from its pieces. */
export function effectText(def: EffectDef, library: Record<string, EffectDef>) {
  return describeEffect(def, library, STAT_NAMES);
}

function Select<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <select
      aria-label={label}
      className="piece"
      value={String(value)}
      onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const dice = DIE_SIZES.map((n) => ({ value: n, label: `d${n}` }));
const WHOSE_OPTIONS: { value: Whose; label: string }[] = [
  { value: "me", label: "my" },
  { value: "them", label: "their" },
];
const POOL_OPTIONS: { value: Pool; label: string }[] = [
  { value: "me", label: "on me" },
  { value: "them", label: "on them" },
  { value: "allies", label: "on my allies" },
  { value: "enemies", label: "on my enemies" },
];
const GAUGES = [
  { value: "health" as const, label: "Health" },
  { value: "stagger" as const, label: "Stagger Resist" },
  { value: "sanity" as const, label: "Sanity" },
];
const WHO_IS: { value: Whose; label: string }[] = [
  { value: "me", label: "I" },
  { value: "them", label: "they" },
];

/** The library's status Effects, for the menus that name one. */
export const statusOptions = (library: Record<string, EffectDef>) =>
  alphabetical(
    Object.entries(library)
      .filter(([, d]) => d.kind === "status")
      .map(([id, d]) => ({ value: id, label: d.name || "Unnamed" })),
  );

/** A small number box inside a sentence. */
function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <span className="piece-num">
      <NumberInput label={label} value={value} min={min} max={max} onChange={(n) => onChange(Math.max(min, Math.min(max, Math.round(n))))} />
    </span>
  );
}

/** Divide, add and cap any amount: "1 per 3 Burn, at most 3". Tucked away; most effects never need it. */
function AmountAdjust({ amount, onChange, label }: { amount: Amount; onChange: (a: Amount) => void; label: string }) {
  const set = (key: "per" | "plus" | "max", n: number, none: number) => {
    const next = { ...amount };
    if (n === none) delete next[key];
    else next[key] = n;
    if (key === "per" && n === none) delete next.round;
    onChange(next);
  };
  // "For every X stacks" shows its X in the sentence itself.
  const inline = amount.kind === "effectStacks";
  const on = (!inline && (amount.per ?? 1) > 1) || !!amount.plus || !!amount.max;
  return (
    <details className="piece-adjust" open={on || undefined}>
      <summary aria-label={`${label} adjust`}>±</summary>
      {!inline && (
        <>
          ÷ <Num label={`${label} divided by`} value={amount.per ?? 1} min={1} max={99} onChange={(n) => set("per", n, 1)} />{" "}
        </>
      )}
      {(amount.per ?? 1) > 1 && (
        <>
          <Round amount={amount} onChange={onChange} label={label} />{" "}
        </>
      )}
      + <Num label={`${label} plus`} value={amount.plus ?? 0} min={-99} max={99} onChange={(n) => set("plus", n, 0)} /> at most{" "}
      <Num label={`${label} at most`} value={amount.max ?? 0} min={0} max={999} onChange={(n) => set("max", n, 0)} /> <span className="muted small">(0: no limit)</span>
    </details>
  );
}

/** Rounding after dividing: down (as it always was) or up. */
function Round({ amount, onChange, label }: { amount: Amount; onChange: (a: Amount) => void; label: string }) {
  return (
    <Select
      label={`${label} rounded`}
      value={amount.round ?? "down"}
      options={[{ value: "down", label: "rounded down" }, { value: "up", label: "rounded up" }]}
      onChange={(v) => {
        const { round: _r, ...rest } = amount;
        onChange(v === "up" ? { ...rest, round: "up" } : rest);
      }}
    />
  );
}

/** How much: a menu, plus the one number it needs (if any). */
function AmountPicker({ amount, onChange, label, library }: { amount: Amount; onChange: (a: Amount) => void; label: string; library: Record<string, EffectDef> }) {
  const keep = { ...(amount.per ? { per: amount.per } : {}), ...(amount.round ? { round: amount.round } : {}), ...(amount.plus ? { plus: amount.plus } : {}), ...(amount.max ? { max: amount.max } : {}) };
  const set = (kind: Amount["kind"]) => {
    if (kind === "number") onChange({ kind, n: amount.n ?? 1, ...keep });
    else if (kind === "perStack") onChange({ kind, n: 1, ...keep });
    else if (kind === "roll") onChange({ kind, sides: 6, ...keep });
    else if (kind === "rolls") onChange({ kind, sides: 10, ...keep });
    else if (kind === "stat") onChange({ kind, stat: "justice", ...keep });
    else if (kind === "effectStacks") onChange(withLibraryStatuses({ kind, n: 1, effectId: "preset:burn", whose: "me", ...keep }, library));
    else if (kind === "maxHealth" || kind === "maxStagger") onChange({ kind, n: 10, ...keep });
    else if (kind === "speed") onChange({ kind, whose: "them", ...keep });
    else if (kind === "percent") onChange({ kind, gauge: "health", whose: "them", ...keep });
    else if (kind === "moved") onChange({ kind, whose: "me", ...keep });
    else onChange({ kind, ...keep });
  };
  const statuses = statusOptions(library);
  return (
    <span className="piece-group">
      {amount.kind === "number" && (
        <span className="piece-num">
          <NumberInput label={`${label} number`} value={amount.n ?? 0} min={0} max={999} onChange={(n) => onChange({ ...amount, n: Math.max(0, Math.min(999, Math.round(n))) })} />
        </span>
      )}
      {amount.kind === "perStack" && (
        <span className="piece-num">
          <NumberInput label={`${label} per stack`} value={amount.n ?? 1} min={1} max={20} onChange={(n) => onChange({ ...amount, n: Math.max(1, Math.min(20, Math.round(n))) })} />
        </span>
      )}
      {(amount.kind === "maxHealth" || amount.kind === "maxStagger") && (
        <span className="piece-num">
          <NumberInput label={`${label} percent`} value={amount.n ?? 10} min={1} max={100} onChange={(n) => onChange({ ...amount, n: Math.max(1, Math.min(100, Math.round(n))) })} />
        </span>
      )}
      {amount.kind === "speed" && <Select label={`${label} whose Speed`} value={(amount.whose as Whose) ?? "me"} options={WHOSE_OPTIONS} onChange={(whose) => onChange({ ...amount, whose })} />}
      <Select label={label} value={amount.kind} options={alphabetical(AMOUNT_OPTIONS)} onChange={set} />
      {amount.kind === "roll" && <Select label={`${label} die`} value={amount.sides ?? 6} options={dice} onChange={(sides) => onChange({ ...amount, sides })} />}
      {amount.kind === "stat" && <Select label={`${label} Stat`} value={amount.stat ?? "justice"} options={STATS} onChange={(stat) => onChange({ ...amount, stat })} />}
      {amount.kind === "effectStacks" && (
        <>
          {" "}
          <Num label={`${label} times`} value={amount.n ?? 1} min={1} max={20} onChange={(n) => onChange({ ...amount, n })} /> for every{" "}
          <Num
            label={`${label} for every`}
            value={amount.per ?? 1}
            min={1}
            max={99}
            onChange={(per) => {
              const { per: _p, round: _r, ...rest } = amount;
              onChange(per > 1 ? { ...rest, per, ...(amount.round ? { round: amount.round } : {}) } : rest);
            }}
          />{" "}
          <Select label={`${label} Effect`} value={amount.effectId ?? ""} options={statuses} onChange={(effectId) => onChange({ ...amount, effectId })} />{" "}
          <Select label={`${label} whose`} value={amount.whose ?? "me"} options={POOL_OPTIONS} onChange={(whose) => onChange({ ...amount, whose })} />
        </>
      )}
      {amount.kind === "percent" && (
        <>
          {" "}
          <Select label={`${label} whose`} value={(amount.whose as Whose) ?? "me"} options={WHOSE_OPTIONS} onChange={(whose) => onChange({ ...amount, whose })} />{" "}
          <Select label={`${label} gauge`} value={amount.gauge ?? "health"} options={GAUGES} onChange={(gauge) => onChange({ ...amount, gauge })} />{" "}
          <Select
            label={`${label} left or lost`}
            value={amount.lost ? "lost" : "left"}
            options={[{ value: "left", label: "% left" }, { value: "lost", label: "% lost" }]}
            onChange={(v) => {
              const { lost: _l, ...rest } = amount;
              onChange(v === "lost" ? { ...rest, lost: true } : rest);
            }}
          />
        </>
      )}
      {amount.kind === "moved" && (
        <>
          {" "}by <Select label={`${label} who moved`} value={(amount.whose as Whose) ?? "me"} options={WHO_IS} onChange={(whose) => onChange({ ...amount, whose })} />
        </>
      )}
      {amount.kind === "rolls" && (
        <>
          <Select label={`${label} die`} value={amount.sides ?? 10} options={dice} onChange={(sides) => onChange({ ...amount, sides })} /> per{" "}
          <Select
            label={`${label} stacks of`}
            value={amount.effectId ? `${amount.whose ?? "me"}:${amount.effectId}` : ""}
            options={alphabetical(
              [
                { value: "", label: "stack of this" },
                ...statuses.map((o) => ({ value: `me:${o.value}`, label: `${o.label} on me` })),
                ...statuses.map((o) => ({ value: `them:${o.value}`, label: `${o.label} on them` })),
              ],
              1,
            )}
            onChange={(v) => {
              const { effectId: _e, whose: _w, ...rest } = amount;
              if (!v) return onChange(rest);
              const [whose, ...id] = v.split(":");
              onChange({ ...rest, whose: whose as Whose, effectId: id.join(":") });
            }}
          />
        </>
      )}
      <AmountAdjust amount={amount} onChange={onChange} label={label} />
    </span>
  );
}

const CMP = [
  { value: "atMost" as const, label: "at most" },
  { value: "atLeast" as const, label: "at least" },
];
const DIE_KINDS = [
  { value: "offensive" as const, label: "Offensive" },
  { value: "defensive" as const, label: "Defensive" },
  { value: "slash" as const, label: "Slash" },
  { value: "pierce" as const, label: "Pierce" },
  { value: "blunt" as const, label: "Blunt" },
  { value: "block" as const, label: "Block" },
  { value: "evade" as const, label: "Evade" },
];

/** One "only if": reads as a sentence with menus for its blanks. */
export function CheckPiece({ check, index, library, onChange, onRemove }: { check: Check; index: number; library: Record<string, EffectDef>; onChange: (c: Check) => void; onRemove: () => void }) {
  let body;
  const cmp = <Select label="Check compare" value={check.cmp ?? "atLeast"} options={CMP} onChange={(cmp) => onChange({ ...check, cmp })} />;
  const whose = (options: { value: Whose; label: string }[]) => (
    <Select label="Check whose" value={check.whose ?? "me"} options={options} onChange={(w) => onChange({ ...check, whose: w === "them" ? "them" : undefined })} />
  );
  const statuses = statusOptions(library);
  switch (check.kind) {
    case "effect":
      body = (
        <>
          {whose(WHO_IS)} have {cmp} <Num label="Check stacks" value={check.n ?? 1} min={0} max={99} onChange={(n) => onChange({ ...check, n })} />{" "}
          <Select label="Check Effect" value={check.effectId ?? ""} options={statuses} onChange={(effectId) => onChange({ ...check, effectId })} />{" "}
          <Select label="Check from" value={check.mine ? "mine" : "any"} options={[{ value: "any", label: "from anyone" }, { value: "mine", label: "from me" }]} onChange={(v) => onChange({ ...check, mine: v === "mine" || undefined })} />
        </>
      );
      break;
    case "sanity":
      body = (
        <>
          {whose(WHOSE_OPTIONS)} Sanity is {cmp} <Num label="Sanity" value={check.n ?? 0} min={-99} max={99} onChange={(n) => onChange({ ...check, n })} />
        </>
      );
      break;
    case "state":
      body = (
        <>
          {whose(WHO_IS)}{" "}
          <Select label="Check is" value={check.is === false ? "no" : "yes"} options={[{ value: "yes", label: "am / are" }, { value: "no", label: "am not / aren't" }]} onChange={(v) => onChange({ ...check, is: v === "no" ? false : undefined })} />{" "}
          <Select label="Check state" value={check.state ?? "staggered"} options={[{ value: "staggered" as const, label: "Staggered" }, { value: "panic" as const, label: "Panicking" }]} onChange={(state) => onChange({ ...check, state })} />
        </>
      );
      break;
    case "round":
      body = (
        <>
          the round is {cmp} <Num label="Round" value={check.n ?? 1} min={1} max={99} onChange={(n) => onChange({ ...check, n })} />
        </>
      );
      break;
    case "count":
      body = (
        <>
          {cmp} <Num label="How many" value={check.n ?? 1} min={0} max={20} onChange={(n) => onChange({ ...check, n })} />{" "}
          <Select label="Check side" value={check.side ?? "allies"} options={[{ value: "allies" as const, label: "allies" }, { value: "enemies" as const, label: "enemies" }]} onChange={(side) => onChange({ ...check, side })} />{" "}
          <Select label="Check Knocked Out" value={check.down ? "down" : "up"} options={[{ value: "up", label: "still fighting" }, { value: "down", label: "Knocked Out" }]} onChange={(v) => onChange({ ...check, down: v === "down" || undefined })} />{" "}
          <Select
            label="Check where"
            value={check.range ? "near" : "any"}
            options={[{ value: "any", label: "anywhere" }, { value: "near", label: "within" }]}
            onChange={(v) => {
              const { range: _r, ...rest } = check;
              onChange(v === "near" ? { ...rest, range: 2 } : rest);
            }}
          />
          {check.range ? (
            <>
              {" "}
              <Num label="Check tiles" value={check.range} min={1} max={20} onChange={(range) => onChange({ ...check, range })} /> tiles
            </>
          ) : null}
        </>
      );
      break;
    case "damage":
      body = (
        <>
          it's{" "}
          <Select label="Damage type" value={check.damageType ?? "any"} options={[{ value: "any" as const, label: "any" }, { value: "health" as const, label: "Health" }, { value: "stagger" as const, label: "Stagger" }]} onChange={(damageType) => onChange({ ...check, damageType })} />{" "}
          damage from{" "}
          <Select
            label="Damage source"
            value={check.source === "effect" ? `effect:${check.effectId ?? ""}` : (check.source ?? "any")}
            options={[{ value: "any", label: "anything" }, { value: "attack", label: "an attack" }, { value: "effect:", label: "any Effect" }, ...statuses.map((o) => ({ value: `effect:${o.value}`, label: o.label }))]}
            onChange={(v) => {
              const { effectId: _e, ...rest } = check;
              if (v.startsWith("effect:")) onChange({ ...rest, source: "effect", ...(v.length > 7 ? { effectId: v.slice(7) } : {}) });
              else onChange({ ...rest, source: v as "any" | "attack" });
            }}
          />
        </>
      );
      break;
    case "roll":
      body = (
        <>
          a <Select label="Check die" value={check.sides ?? 10} options={dice} onChange={(sides) => onChange({ ...check, sides })} /> roll is{" "}
          <Select label="Check compare" value={check.cmp ?? "atMost"} options={CMP} onChange={(cmp) => onChange({ ...check, cmp })} />{" "}
          <AmountPicker label="Check amount" library={library} amount={check.amount ?? { kind: "perStack", n: 1 }} onChange={(amount) => onChange({ ...check, amount })} />
        </>
      );
      break;
    case "stacks":
      body = (
        <>
          I have <Select label="Check compare" value={check.cmp ?? "atLeast"} options={CMP} onChange={(cmp) => onChange({ ...check, cmp })} />{" "}
          <span className="piece-num">
            <NumberInput label="Stacks" value={check.n ?? 0} min={0} max={99} onChange={(n) => onChange({ ...check, n: Math.max(0, Math.round(n)) })} />
          </span>{" "}
          stacks
        </>
      );
      break;
    case "health":
      body = (
        <>
          {whose(WHOSE_OPTIONS)}{" "}
          <Select
            label="Check gauge"
            value={check.gauge ?? "health"}
            options={GAUGES}
            onChange={(g) => {
              const { gauge: _g, ...rest } = check;
              onChange(g === "health" ? { ...rest, n: Math.max(0, check.n ?? 50) } : { ...rest, gauge: g });
            }}
          />{" "}
          is <Select label="Check compare" value={check.cmp ?? "atMost"} options={CMP} onChange={(cmp) => onChange({ ...check, cmp })} />{" "}
          <span className="piece-num">
            <NumberInput label="Health percent" value={check.n ?? 50} min={check.gauge === "sanity" ? -100 : 0} max={100} onChange={(n) => onChange({ ...check, n: Math.max(check.gauge === "sanity" ? -100 : 0, Math.min(100, Math.round(n))) })} />
          </span>
          %
        </>
      );
      break;
    case "die":
      body = (
        <>
          the die is <Select label="Die kind" value={check.dieKind ?? "offensive"} options={DIE_KINDS} onChange={(dieKind) => onChange({ ...check, dieKind })} />
        </>
      );
      break;
    case "speed":
      body = (
        <>
          {whose(WHOSE_OPTIONS)} Speed is {cmp} <AmountPicker label="Speed amount" library={library} amount={check.amount ?? { kind: "number", n: 5 }} onChange={(amount) => onChange({ ...check, amount })} />
        </>
      );
      break;
    case "hand":
    case "used":
    case "light": {
      const [before, after, max] = {
        hand: ["I have", "Pages in my hand", 20],
        used: ["I've used", "Pages this round", 20],
        light: ["I have", "Light", 20],
      }[check.kind] as [string, string, number];
      body = (
        <>
          {before} {cmp} <Num label={CHECK_OPTIONS.find((o) => o.value === check.kind)!.label} value={check.n ?? 0} min={0} max={max} onChange={(n) => onChange({ ...check, n })} /> {after}
        </>
      );
      break;
    }
    case "page":
      body = (
        <>
          the Page{" "}
          <Select
            label="Page check"
            value={check.pageIs ?? "melee"}
            options={alphabetical(PAGE_IS_OPTIONS)}
            onChange={(pageIs) => {
              const { n: _n, cmp: _c, text: _t, effectId: _e, ...rest } = check;
              onChange({ ...rest, pageIs, ...(pageIs === "cost" || pageIs === "dice" || pageIs === "kinds" ? { cmp: "atLeast" as const, n: pageIs === "cost" ? 3 : 1 } : {}), ...(pageIs === "named" ? { text: "" } : {}), ...(pageIs === "gives" ? withLibraryStatuses({ effectId: "preset:burn" }, library) : {}) });
            }}
          />{" "}
          {(check.pageIs === "cost" || check.pageIs === "dice" || check.pageIs === "kinds") && (
            <>
              {cmp} <Num label="Page number" value={check.n ?? 1} min={0} max={20} onChange={(n) => onChange({ ...check, n })} />
            </>
          )}
          {check.pageIs === "named" && <input className="piece" aria-label="Page name has" placeholder="part of its name" value={check.text ?? ""} onChange={(e) => onChange({ ...check, text: e.target.value })} />}
          {check.pageIs === "gives" && <Select label="Page mentions" value={check.effectId ?? ""} options={statuses} onChange={(effectId) => onChange({ ...check, effectId })} />}
        </>
      );
      break;
    case "lethal":
      body = <>the damage would Knock me Out</>;
      break;
    case "resist":
      body = (
        <>
          {whose(WHOSE_OPTIONS)} Resistance to the die is {cmp} <Select label="Resistance" value={check.n ?? 150} options={RESIST_LEVELS} onChange={(n) => onChange({ ...check, n })} />
        </>
      );
      break;
    case "side":
      body = (
        <>
          they're{" "}
          <Select label="Check side" value={check.side ?? "allies"} options={[{ value: "allies" as const, label: "my ally" }, { value: "enemies" as const, label: "my enemy" }]} onChange={(side) => onChange({ ...check, side })} />
        </>
      );
      break;
    case "rolled":
      body = (
        <>
          the die rolled {cmp} <Num label="Rolled" value={check.n ?? 4} min={0} max={99} onChange={(n) => onChange({ ...check, n })} />
        </>
      );
      break;
    case "setPieces":
      body = (
        <>
          I wear {cmp} <Num label="Pieces of the set" value={check.n ?? 2} min={0} max={9} onChange={(n) => onChange({ ...check, n })} /> pieces of the set{" "}
          <input className="piece" aria-label="Set name" placeholder="Set name" maxLength={40} value={check.text ?? ""} onChange={(e) => onChange({ ...check, text: e.target.value })} />
        </>
      );
      break;
    case "unique":
      body = (
        <>
          I have {cmp} <Num label="Different Pages" value={check.n ?? 6} min={0} max={99} onChange={(n) => onChange({ ...check, n })} /> different Pages{" "}
          <Select
            label="Which decks"
            value={check.all ? "all" : "combat"}
            options={[{ value: "combat", label: "in my Combat Deck" }, { value: "all", label: "across all my decks" }]}
            onChange={(v) => onChange({ ...check, all: v === "all" || undefined })}
          />
        </>
      );
      break;
    case "moved":
      body = (
        <>
          {whose(WHO_IS)} moved {cmp} <Num label="Tiles moved" value={check.n ?? 3} min={0} max={99} onChange={(n) => onChange({ ...check, n })} /> tiles in a straight line this turn
        </>
      );
      break;
    case "oneSided":
      body = (
        <>
          it's{" "}
          <Select label="Check attack" value={check.is === false ? "clash" : "one"} options={[{ value: "one", label: "a One-Sided attack" }, { value: "clash", label: "a Clash" }]} onChange={(v) => onChange({ ...check, is: v === "clash" ? false : undefined })} />
        </>
      );
      break;
  }
  return (
    <div className={"piece-row check" + (check.or ? " or" : "")}>
      {index === 0 ? (
        <span className="piece-tag">if</span>
      ) : (
        <select
          aria-label="And or or"
          className="piece-tag piece-join"
          value={check.or ? "or" : "and"}
          onChange={(e) => {
            const { or: _o, ...rest } = check;
            onChange(e.target.value === "or" ? { ...rest, or: true } : rest);
          }}
        >
          <option value="and">and</option>
          <option value="or">or</option>
        </select>
      )}
      <span className="piece-sentence">{body}</span>
      <button type="button" className="icon" aria-label="Remove check" onClick={onRemove}>
        <X aria-hidden="true" />
      </button>
    </div>
  );
}

/** A few Effects picked from the library, for "one at random". */
function EffectList({ label, ids, options, onChange }: { label: string; ids: string[]; options: { value: string; label: string }[]; onChange: (ids: string[]) => void }) {
  return (
    <span className="piece-group" aria-label={label}>
      {ids.map((id, i) => (
        <span key={i} className="piece-group">
          {i > 0 && " or "}
          <Select label={`${label} ${i + 1}`} value={id} options={options} onChange={(v) => onChange(ids.map((x, j) => (j === i ? v : x)))} />
          <button type="button" className="icon" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(ids.filter((_, j) => j !== i))}>
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
      {ids.length < 6 && (
        <button type="button" className="chip" onClick={() => onChange([...ids, options[0]?.value ?? "preset:burn"])}>
          + or
        </button>
      )}
    </span>
  );
}

/** One "do": what happens, to whom, and how much. */
function ActionPiece({
  action,
  rule,
  library,
  isPassive,
  allowed,
  onDie,
  onChange,
  onRemove,
}: {
  action: Action;
  rule: Rule;
  library: Record<string, EffectDef>;
  isPassive: boolean;
  /** Inside a choice of "Let them choose": only the actions that can wait for a pick. */
  allowed?: ActionKind[];
  /** A Dice effect: its rules run for a die, so "the next die" and the like make sense. */
  onDie?: boolean;
  onChange: (a: Action) => void;
  onRemove: () => void;
}) {
  const opt = ACTION_OPTIONS.find((o) => o.value === action.kind)!;
  // Show the actions that fit this When first; the rest still work but warn.
  const options = ACTION_OPTIONS.filter(
    (o) => actionFits(o.value, rule.when, onDie ? "die" : "status") && (!isPassive || (o.value !== "gainStacks" && o.value !== "loseStacks")) && (!allowed || allowed.includes(o.value)),
  );
  if (!options.includes(opt)) options.push(opt);
  const statuses = statusOptions(library);
  // An Always Resistance holds while its owner has it: it's theirs, with no "who" or "how long".
  const standing = rule.when === "always" && action.kind === "resist";
  return (
    <div className="piece-row action">
      <span className="piece-tag">do</span>
      <span className="piece-sentence">
        {opt.targets && !standing && (
          <>
            <Select
              label="Who"
              value={action.target?.who ?? "me"}
              options={alphabetical(WHO_OPTIONS)}
              onChange={(who) =>
                onChange({
                  ...action,
                  target: {
                    who,
                    ...(who === "alliesNear" || who === "enemiesNear" ? { range: action.target?.range ?? 2 } : {}),
                    ...(who === "randomAllies" || who === "randomEnemies" ? { count: action.target?.count ?? 1 } : {}),
                  },
                })
              }
            />
            {(action.target?.who === "alliesNear" || action.target?.who === "enemiesNear") && (
              <>
                {" "}within{" "}
                <span className="piece-num">
                  <NumberInput label="Tiles" value={action.target.range ?? 2} min={1} max={99} onChange={(n) => onChange({ ...action, target: { ...action.target!, range: Math.max(1, Math.min(99, Math.round(n))) } })} />
                </span>{" "}
                tiles{" "}
              </>
            )}
            {(action.target?.who === "randomAllies" || action.target?.who === "randomEnemies") && (
              <>
                {" "}×{" "}
                <span className="piece-num">
                  <NumberInput label="How many at random" value={action.target.count ?? 1} min={1} max={10} onChange={(n) => onChange({ ...action, target: { ...action.target!, count: Math.max(1, Math.min(10, Math.round(n))) } })} />
                </span>{" "}
              </>
            )}
          </>
        )}{" "}
        <Select label="Action" value={action.kind} options={alphabetical(options.map((o) => ({ value: o.value, label: o.label })))} onChange={(kind: ActionKind) => onChange({ ...withLibraryStatuses(blankAction(kind), library), ...(ACTION_OPTIONS.find((o) => o.value === kind)!.targets ? { target: action.target ?? { who: "me" } } : {}) })} />{" "}
        {opt.effect && <Select label="Effect given" value={action.effectId ?? ""} options={statuses} onChange={(effectId) => onChange({ ...action, effectId })} />}{" "}
        {!opt.noAmount && <AmountPicker label="Amount" library={library} amount={action.amount} onChange={(amount) => onChange({ ...action, amount })} />}
        {PERCENT_ACTIONS.includes(action.kind) && (
          <>
            {" "}
            <Select label="Points or percent" value={action.percent ? "pct" : "pts"} options={[{ value: "pts", label: "points" }, { value: "pct", label: "% of the damage" }]} onChange={(v) => onChange({ ...action, percent: v === "pct" || undefined })} />
          </>
        )}
        {action.kind === "ignorePower" && (
          <>
            {" "}
            <Select
              label="Which changes"
              value={action.ignore ?? "both"}
              options={IGNORE_OPTIONS}
              onChange={(v) => {
                const { ignore: _i, ...rest } = action;
                onChange(v === "both" ? rest : { ...rest, ignore: v });
              }}
            />{" "}
            <Select
              label="Whose die"
              value={action.whose ?? "mine"}
              options={IGNORE_WHOSE_OPTIONS}
              onChange={(v) => {
                const { whose: _w, ...rest } = action;
                onChange(v === "mine" ? rest : { ...rest, whose: v });
              }}
            />
          </>
        )}
        {action.kind === "skipTurn" && (
          <>
            {" "}for{" "}
            <span className="piece-num">
              <NumberInput
                label="Turns in a row"
                value={action.turns ?? 1}
                min={1}
                max={MAX_SKIP_TURNS}
                onChange={(n) => {
                  const { turns: _t, ...rest } = action;
                  const turns = Math.max(1, Math.min(MAX_SKIP_TURNS, Math.round(n) || 1));
                  onChange(turns > 1 ? { ...rest, turns } : rest);
                }}
              />
            </span>{" "}
            {(action.turns ?? 1) === 1 ? "turn" : "turns"},{" "}
            <Select
              label="Starting"
              value={action.now ? "now" : "next"}
              options={[
                { value: "next", label: "starting with their next turn" },
                { value: "now", label: "starting with the current turn" },
              ]}
              onChange={(v) => {
                const { now: _n, ...rest } = action;
                onChange(v === "now" ? { ...rest, now: true } : rest);
              }}
            />
          </>
        )}
        {(action.kind === "giveRandom" || action.kind === "cancelNext") && <EffectList label="Effects to pick from" ids={action.effectIds ?? []} options={statuses} onChange={(effectIds) => onChange({ ...action, effectIds })} />}
        {(action.kind === "give" || action.kind === "giveRandom") && (
          <>
            {" "}
            <Select label="When it arrives" value={action.later ? "later" : "now"} options={[{ value: "now", label: "now" }, { value: "later", label: "next round" }]} onChange={(v) => onChange({ ...action, later: v === "later" || undefined })} />
          </>
        )}
        {isPageDiceAction(action.kind) && (
          <>
            {" "}to{" "}
            {(action.pick ?? "random") === "random" && (
              // How many dice: a number, or an amount (1 per stack, their Bleed…).
              <AmountPicker
                label="How many dice"
                library={library}
                amount={action.countBy ?? { kind: "number", n: action.count ?? 1 }}
                onChange={(by) => {
                  const { count: _c, countBy: _b, ...rest } = action;
                  onChange(by.kind === "number" ? { ...rest, count: Math.max(1, Math.min(6, by.n ?? 1)) } : { ...rest, countBy: by });
                }}
              />
            )}{" "}
            <Select
              label="Which dice"
              value={action.pick ?? "random"}
              // "The next die" and the like count from the die the rule runs for: only where there is one.
              options={DICE_PICKS.filter((d) => !RELATIVE_DICE_PICKS.includes(d.value) || onDie || PAGE_DICE_WHENS.includes(rule.when) || d.value === action.pick)}
              onChange={(pick) => {
                const { count: _c, countBy: _b, ...rest } = action;
                onChange(
                  pick === "random"
                    ? { ...rest, pick, ...(action.countBy ? { countBy: action.countBy } : { count: action.count ?? 1 }) }
                    : pick === "nth"
                      ? { ...rest, pick, count: 2 }
                      : { ...rest, pick },
                );
              }}
            />
            {action.pick === "nth" && (
              <>
                {" "}
                <Num label="Die number" value={action.count ?? 1} min={1} max={6} onChange={(n) => onChange({ ...action, count: Math.max(1, Math.min(6, Math.round(n))) })} />
              </>
            )}
          </>
        )}
        {action.kind === "addPage" && (
          <input className="piece" aria-label="Page name" placeholder="Page name (several: split with commas)" value={action.text ?? ""} onChange={(e) => onChange({ ...action, text: e.target.value })} />
        )}
        {action.kind === "counterDie" && (
          <>
            {" "}sided,{" "}
            <Select label="Counter die kind" value={action.dieKind ?? "block"} options={DIE_KINDS.filter((k) => k.value !== "offensive" && k.value !== "defensive") as { value: "slash" | "pierce" | "blunt" | "block" | "evade"; label: string }[]} onChange={(dieKind) => onChange({ ...action, dieKind })} />{" "}
            Base Power <Num label="Counter die base" value={action.base ?? 0} min={-20} max={20} onChange={(base) => onChange({ ...action, base })} />
          </>
        )}
        {action.kind === "resist" && (
          <>
            {" "}
            <Select label="Resistance which" value={action.which ?? "both"} options={[{ value: "both" as const, label: "Resistance and Stagger Resistance" }, { value: "health" as const, label: "Resistance" }, { value: "stagger" as const, label: "Stagger Resistance" }]} onChange={(which) => onChange({ ...action, which })} />{" "}
            to{" "}
            <Select
              label="Resistance type"
              value={action.dmgType ?? "die"}
              options={
                standing
                  ? [{ value: "die" as const, label: "every type" }, { value: "random" as const, label: "a random type (once a combat)" }, { value: "slash" as const, label: "Slash" }, { value: "pierce" as const, label: "Pierce" }, { value: "blunt" as const, label: "Blunt" }]
                  : [{ value: "die" as const, label: "the die's type" }, { value: "random" as const, label: "a random type" }, { value: "slash" as const, label: "Slash" }, { value: "pierce" as const, label: "Pierce" }, { value: "blunt" as const, label: "Blunt" }]
              }
              onChange={(dmgType) => onChange({ ...action, dmgType })}
            />{" "}
            {standing && action.dmgType === "random" && (
              <>
                {" "}how many:{" "}
                <AmountPicker label="How many types" library={library} amount={action.countBy ?? { kind: "number", n: 1 }} onChange={(by) => onChange(by.kind === "number" && (by.n ?? 1) === 1 ? (({ countBy: _b, ...rest }) => rest)(action) : { ...action, countBy: by })} />{" "}
              </>
            )}
            becomes <Select label="Resistance level" value={action.level ?? 100} options={RESIST_LEVELS} onChange={(level) => onChange({ ...action, level })} />{" "}
            {standing ? (
              <span className="muted">while I have this</span>
            ) : (
              <Select label="Resistance for" value={action.until ?? "round"} options={[{ value: "round" as const, label: "this round" }, { value: "nextRound" as const, label: "until the end of next round" }, { value: "combat" as const, label: "for the rest of combat" }]} onChange={(until) => onChange({ ...action, until })} />
            )}
          </>
        )}
      </span>
      <button type="button" className="icon" aria-label="Remove action" onClick={onRemove}>
        <X aria-hidden="true" />
      </button>
      {action.kind === "choose" && <ChoicesEditor action={action} rule={rule} library={library} isPassive={isPassive} onChange={onChange} />}
    </div>
  );
}

/** "Let them choose": 2 or 3 choices, each a label and up to 3 actions, and which happens if nobody picks. */
function ChoicesEditor({ action, rule, library, isPassive, onChange }: { action: Action; rule: Rule; library: Record<string, EffectDef>; isPassive: boolean; onChange: (a: Action) => void }) {
  const choices = action.choices ?? [];
  const fallback = action.fallback ?? 0;
  const setChoice = (i: number, c: Choice) => onChange({ ...action, choices: choices.map((x, j) => (j === i ? c : x)) });
  return (
    <div className="choices-editor">
      {choices.map((c, i) => (
        <fieldset key={i} className="choice-card">
          <legend className="sr-only">Choice {i + 1}</legend>
          <div className="choice-head">
            <input aria-label={`Choice ${i + 1} name`} value={c.label} maxLength={40} onChange={(e) => setChoice(i, { ...c, label: e.target.value })} />
            <label className="inline small">
              <input type="radio" name={`fallback-${rule.id}`} checked={fallback === i} onChange={() => onChange({ ...action, fallback: i })} /> if nobody picks
            </label>
            {choices.length > 2 && (
              <button type="button" className="icon" aria-label={`Remove choice ${i + 1}`} onClick={() => onChange({ ...action, choices: choices.filter((_, j) => j !== i), fallback: fallback >= i && fallback > 0 ? fallback - 1 : fallback })}>
                <X aria-hidden="true" />
              </button>
            )}
          </div>
          {c.actions.map((a, k) => (
            <ActionPiece
              key={k}
              action={a}
              rule={rule}
              library={library}
              isPassive={isPassive}
              allowed={CHOICE_ACTIONS}
              onChange={(next) => setChoice(i, { ...c, actions: c.actions.map((x, j) => (j === k ? next : x)) })}
              onRemove={() => setChoice(i, { ...c, actions: c.actions.filter((_, j) => j !== k) })}
            />
          ))}
          {c.actions.length < MAX_CHOICE_ACTIONS && (
            <button type="button" className="link small" onClick={() => setChoice(i, { ...c, actions: [...c.actions, withLibraryStatuses(blankAction("heal"), library)] })}>
              + Do something else
            </button>
          )}
        </fieldset>
      ))}
      {choices.length < MAX_CHOICES && (
        <button type="button" className="link small" onClick={() => onChange({ ...action, choices: [...choices, { label: `Choice ${choices.length + 1}`, actions: [] }] })}>
          + Another choice
        </button>
      )}
      <p className="muted small">The character's player (or you) picks on their screen. Combat doesn't wait: if nobody picks before the turn ends, the marked choice happens.</p>
    </div>
  );
}

function RuleCard({
  rule,
  index,
  library,
  kind,
  onChange,
  onRemove,
}: {
  rule: Rule;
  index: number;
  library: Record<string, EffectDef>;
  kind: EffectKind;
  onChange: (r: Rule) => void;
  onRemove: () => void;
}) {
  const whens = whenOptions(kind);
  const isPassive = isAlwaysOn(kind);
  return (
    <section className="rule-card" aria-label={`Rule ${index + 1}`}>
      <div className="piece-row when">
        <span className="piece-tag">when</span>
        <Select
          label="When"
          value={rule.when}
          options={alphabetical(whens.some((o) => o.value === rule.when) ? whens : [...whens, { value: rule.when, label: rule.when, hint: "" }])}
          onChange={(when) => {
            const { effectId: _e, near: _n, ...rest } = rule;
            if (when === "always") {
              // Always on: only actions that can work every time it matters, and no "how often".
              const { limit: _l, every: _v, ...plain } = rest;
              const kept = rule.actions.filter((a) => actionFits(a.kind, "always", kind));
              onChange({ ...plain, when, actions: kept.length ? kept : [blankActionFor("always")] });
            } else if (when === "nearby") onChange({ ...rest, when, near: rule.near ?? blankNear() });
            else onChange(EFFECT_WHENS.includes(when) ? { ...rest, when, ...(rule.effectId ? { effectId: rule.effectId } : {}) } : { ...rest, when });
          }}
        />
        {rule.when === "nearby" && (
          <span className="piece-group">
            someone within <Num label="Near tiles" value={rule.near?.range ?? 2} min={0} max={20} onChange={(range) => onChange({ ...rule, near: { ...(rule.near ?? blankNear()), range } })} /> tiles of{" "}
            <Select
              label="Near whom"
              value={rule.near?.of ?? "me"}
              options={[{ value: "me" as const, label: "me" }, { value: "ally" as const, label: "one of my allies" }, { value: "enemy" as const, label: "one of my enemies" }]}
              onChange={(of) => onChange({ ...rule, near: { ...(rule.near ?? blankNear()), of } })}
            />{" "}
            <Select
              label="What happens"
              value={rule.near?.event ?? "moves"}
              options={NEAR_EVENTS}
              onChange={(event) => {
                const { effectId: _e, ...rest } = rule;
                onChange({ ...(event === "effect" || event === "gains" ? rule : rest), near: { ...(rule.near ?? blankNear()), event } });
              }}
            />
          </span>
        )}
        {(EFFECT_WHENS.includes(rule.when) || (rule.when === "nearby" && (rule.near?.event === "effect" || rule.near?.event === "gains"))) && (
          <Select
            label="Which Effect"
            value={rule.effectId ?? ""}
            options={[{ value: "", label: "any Effect" }, ...statusOptions(library)]}
            onChange={(effectId) => {
              const { effectId: _e, ...rest } = rule;
              onChange(effectId ? { ...rest, effectId } : rest);
            }}
          />
        )}
        {rule.when !== "always" && (
          <>
            <Select
              label="How often"
              value={rule.limit ?? "always"}
              options={LIMIT_OPTIONS}
              onChange={(limit) => {
                const { limit: _l, ...rest } = rule;
                onChange(limit === "always" ? rest : { ...rest, limit });
              }}
            />
            <label className="inline small">
              every{" "}
              <span className="piece-num">
                <NumberInput
                  label="Every Nth time"
                  value={rule.every ?? 1}
                  min={1}
                  max={20}
                  onChange={(n) => {
                    const { every: _e, ...rest } = rule;
                    const every = Math.max(1, Math.min(20, Math.round(n)));
                    onChange(every > 1 ? { ...rest, every } : rest);
                  }}
                />
              </span>{" "}
              {(rule.every ?? 1) === 1 ? "time" : "times"}
            </label>
          </>
        )}
        <span className="muted small">{whens.find((o) => o.value === rule.when)?.hint}</span>
        <button type="button" className="icon" aria-label="Remove rule" onClick={onRemove}>
          <X aria-hidden="true" />
        </button>
      </div>
      {rule.checks.map((c, i) => (
        <CheckPiece key={i} index={i} check={c} library={library} onChange={(c2) => onChange({ ...rule, checks: rule.checks.map((x, j) => (j === i ? c2 : x)) })} onRemove={() => onChange({ ...rule, checks: rule.checks.filter((_, j) => j !== i) })} />
      ))}
      {rule.actions.map((a, i) => (
        <ActionPiece
          key={i}
          action={a}
          rule={rule}
          library={library}
          isPassive={isPassive}
          onDie={kind === "die"}
          onChange={(a2) => onChange({ ...rule, actions: rule.actions.map((x, j) => (j === i ? a2 : x)) })}
          onRemove={() => onChange({ ...rule, actions: rule.actions.filter((_, j) => j !== i) })}
        />
      ))}
      <div className="row wrap rule-add">
        <select aria-label="Add a check" className="piece add" value="" disabled={rule.checks.length >= 4} onChange={(e) => onChange({ ...rule, checks: [...rule.checks, withLibraryStatuses(blankCheck(e.target.value as CheckKind), library)] })}>
          <option value="">+ Only if…</option>
          {alphabetical(CHECK_OPTIONS).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button type="button" className="chip" disabled={rule.actions.length >= 6} onClick={() => onChange({ ...rule, actions: [...rule.actions, blankActionFor(rule.when)] })}>
          + Do something else
        </button>
      </div>
      <label className="inline small rule-stop">
        <input
          type="checkbox"
          checked={!!rule.stop}
          onChange={(e) => {
            const { stop: _s, ...rest } = rule;
            onChange(e.target.checked ? { ...rest, stop: true } : rest);
          }}
        />{" "}
        When this fires, skip the rules below ("one of the following")
      </label>
      <p className="rule-read">{describeRule(rule, library, STAT_NAMES, kind)}</p>
    </section>
  );
}

/** Runs the effect on two dummies and shows what happened. */
function TryIt({ def, library }: { def: EffectDef; library: Record<string, EffectDef> }) {
  const [stacks, setStacks] = useState(3);
  const [result, setResult] = useState<TryResult | null>(null);
  return (
    <section className="try-it">
      <div className="row wrap">
        <button type="button" onClick={() => setResult(tryEffect(def, library, stacks))}>
          <Play aria-hidden="true" />
              Try it
        </button>
        {def.kind === "status" && (
          <label className="inline">
            with{" "}
            <span className="piece-num">
              <NumberInput label="Try with stacks" value={stacks} min={1} max={99} onChange={(n) => setStacks(Math.max(1, Math.min(99, Math.round(n))))} />
            </span>{" "}
            stacks
          </label>
        )}
        <span className="muted small">You and a Dummy trade Strikes (Slash 1d6+2) for a few rounds.</span>
      </div>
      {result && (
        <>
          <p className="small">
            You: {result.you.resources.hp}/{result.you.resources.maxHp} Health · Dummy: {result.dummy.resources.hp}/{result.dummy.resources.maxHp} Health
          </p>
          <ol className="try-log">
            {result.log.map((l, i) => (
              <li key={i} className={/triggers|→|rolls d/.test(l) ? "fx" : ""}>
                {l}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

/**
 * The whole editor for one library entry. Passives and Proficiencies can be plain words (the GM
 * handles them) with rules to automate them; Status and Dice effects are their rules.
 */
export function EffectBuilder({
  def,
  library,
  onChange,
  footer,
  selfId,
  lockSlot,
}: {
  def: EffectDef;
  library: Record<string, EffectDef>;
  onChange: (d: EffectDef) => void;
  /** A Passive made right where it's being slotted: what it's for is set by that gear. */
  lockSlot?: boolean;
  /** Its library id, if it has one yet, so a Proficiency can't need itself. */
  selfId?: string;
  /** Buttons for the bottom of the card, like Make a variant and Delete. */
  footer?: React.ReactNode;
}) {
  const warnings = effectWarnings(def);
  const info = EFFECT_KINDS.find((k) => k.value === def.kind)!;
  const optionalRules = def.kind === "passive" || def.kind === "proficiency";
  const setKind = (kind: EffectKind) => {
    const next: EffectDef = { ...def, kind, decay: kind === "status" ? def.decay : "none" };
    if (kind === "passive") next.cost = def.cost ?? 1;
    else {
      delete next.cost;
      delete next.slot;
    }
    if (kind === "die") next.rules = def.rules.map((r) => (whenOptions("die").some((o) => o.value === r.when) ? r : { ...r, when: "hit" }));
    onChange(next);
  };
  // The rules' words show on the card; the note is typed right below them.
  const ruleText = effectText({ ...def, note: undefined }, library);
  return (
    <div className="effect-builder">
      <div className={`effect-card edit kind-${def.kind}`} aria-label="Card text">
        <input className="effect-card-name" aria-label="Effect name" placeholder={`Name your ${info.label}`} value={def.name} onChange={(e) => onChange({ ...def, name: e.target.value })} />
        <span className="effect-card-meta muted small">
          <span className="seg-tiles flat kind-tiles" role="radiogroup" aria-label="Kind">
            {EFFECT_KINDS.map((k) => (
              <button key={k.value} type="button" role="radio" aria-checked={def.kind === k.value} className={def.kind === k.value ? "on" : ""} onClick={() => def.kind !== k.value && setKind(k.value)}>
                {k.label}
              </button>
            ))}
          </span>
          {optionalRules ? <span>{def.rules.length ? "Automated" : def.page ? "Adds a Page" : "The GM handles it"}</span> : null}
        </span>
        {def.kind === "passive" && (
          <div className="passive-fields">
            <div className="bench-field">
              <span className="bench-label">Made for</span>
              <span className={"slot-tiles" + (def.slot ? "" : " needs-pick")} role="radiogroup" aria-label="What this Passive is for">
                {PASSIVE_SLOTS.map((o) => {
                  const Icon = SLOT_ICONS[o.value];
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="radio"
                      aria-checked={def.slot === o.value}
                      className={def.slot === o.value ? "on" : ""}
                      disabled={lockSlot && def.slot !== o.value}
                      onClick={() => onChange({ ...def, slot: o.value })}
                    >
                      <Icon aria-hidden="true" />
                      {o.label}
                    </button>
                  );
                })}
              </span>
            </div>
            <div className="bench-field">
              <span className="bench-label">Passive cost</span>
              <span className="gem-stepper">
                <button type="button" className="icon" aria-label="Lower cost" disabled={(def.cost ?? 1) <= -20} onClick={() => onChange({ ...def, cost: Math.max(-20, (def.cost ?? 1) - 1) })}>
                  −
                </button>
                <span className={"pv-cost edit" + ((def.cost ?? 1) < 0 ? " negative" : "")}>
                  <NumberInput label="Passive cost" value={def.cost ?? 1} min={-20} max={20} onChange={(n) => onChange({ ...def, cost: Math.max(-20, Math.min(20, Math.round(n))) })} />
                </span>
                <button type="button" className="icon" aria-label="Raise cost" disabled={(def.cost ?? 1) >= 20} onClick={() => onChange({ ...def, cost: Math.min(20, (def.cost ?? 1) + 1) })}>
                  +
                </button>
              </span>
              {(def.cost ?? 1) < 0 && <span className="muted small">Negative Passive</span>}
            </div>
            <div className="bench-field">
              <span className="bench-label">Copies that work</span>
              <span className="piece-num">
                <NumberInput
                  label="Copies that work"
                  value={def.maxCopies ?? 0}
                  min={0}
                  max={MAX_COPIES}
                  onChange={(n) => {
                    const { maxCopies: _m, ...rest } = def;
                    const max = Math.max(0, Math.min(MAX_COPIES, Math.round(n)));
                    onChange(max ? { ...rest, maxCopies: max } : rest);
                  }}
                />
              </span>
              <span className="muted small">{def.maxCopies ? `Slot it up to ${def.maxCopies} times; more copies do nothing.` : "0: every copy slotted works."}</span>
            </div>
          </div>
        )}
        {ruleText && <p>{ruleText}</p>}
        <textarea
          className="effect-card-text"
          aria-label={optionalRules ? "What it does" : "Note"}
          placeholder={optionalRules ? "Say what it does, in words. Add a rule below to automate it." : "Add a note to the card text (optional)"}
          value={def.note ?? ""}
          onChange={(e) => onChange({ ...def, note: e.target.value })}
        />
        {footer && <div className="effect-card-foot">{footer}</div>}
      </div>
      <p className="muted small">{info.hint}.</p>
      {def.kind === "passive" && !def.slot && <p className="warn-text small">Pick what it's for: an Augment, a Weapon or Armor. Until then it can be slotted anywhere.</p>}
      {warnings.length > 0 && (
        <ul className="effect-warnings">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      {(def.kind === "passive" || def.kind === "proficiency") && <ReachFields def={def} onChange={onChange} />}

      {def.kind !== "die" && <StackLimitFields def={def} library={library} selfId={selfId} onChange={onChange} />}

      {def.kind === "proficiency" && <ProficiencyFields def={def} library={library} selfId={selfId} onChange={onChange} />}

      {optionalRules && <h4 className="rules-head">Automate it {def.rules.length ? "" : <span className="muted small">(optional)</span>}</h4>}
      {def.rules.map((r, i) => (
          <RuleCard
            key={r.id}
            rule={r}
            index={i}
            library={library}
            kind={def.kind}
            onChange={(r2) => onChange({ ...def, rules: def.rules.map((x, j) => (j === i ? r2 : x)) })}
            onRemove={() => onChange({ ...def, rules: def.rules.filter((_, j) => j !== i) })}
          />
        ))}
      <button type="button" disabled={def.rules.length >= 8} onClick={() => onChange({ ...def, rules: [...def.rules, blankRule(def.kind === "die" ? "hit" : "turnEnd")] })}>
        + Add a rule
      </button>

      {def.kind === "status" && (
        <section className="rule-card stacks">
          <div className="piece-row">
            <span className="piece-tag">stacks</span>
            <Select label="Stack behavior" value={def.decay} options={DECAY_OPTIONS} onChange={(decay) => onChange({ ...def, decay })} />
            <label className="inline small">
              Up to{" "}
              <span className="piece-num">
                <NumberInput label="Max stacks" value={def.maxStacks ?? 99} min={1} max={99} onChange={(n) => onChange({ ...def, maxStacks: Math.max(1, Math.min(99, Math.round(n))) })} />
              </span>{" "}
              stacks
            </label>
          </div>
          <div className="piece-row">
            <span className="piece-tag">keeps</span>
            <Select
              label="Keeps another Effect"
              value={def.holds ?? ""}
              options={[{ value: "", label: "Nothing else" }, ...statusOptions(library).map((o) => ({ value: o.value, label: `${o.label} from wearing off` }))]}
              onChange={(holds) => {
                const { holds: _h, ...rest } = def;
                onChange(holds ? { ...rest, holds } : rest);
              }}
            />
            <label className="inline small">
              <input type="checkbox" checked={!!def.bySource} onChange={(e) => onChange({ ...def, bySource: e.target.checked || undefined })} /> Keep each character's stacks apart (Marks)
            </label>
          </div>
        </section>
      )}
      {def.rules.length > 0 && <TryIt def={def} library={library} />}
    </div>
  );
}

/**
 * "I can have up to N stacks of an Effect": a limit on how many stacks of another status Effect
 * whoever has this can hold at once (more or fewer than that Effect's own "Up to N stacks").
 */
function StackLimitFields({ def, library, selfId, onChange }: { def: EffectDef; library: Record<string, EffectDef>; selfId?: string; onChange: (d: EffectDef) => void }) {
  // A status can limit itself: a hard limit, from every source.
  const others = statusOptions(library).filter((o) => o.value !== selfId);
  const options = def.kind === "status" ? [{ value: CAP_SELF, label: `${def.name.trim() || "this status"} (itself)` }, ...others] : others;
  const cap = def.cap;
  const self = cap?.effectId === CAP_SELF;
  const set = (next: EffectDef["cap"]) => {
    const { cap: _c, ...rest } = def;
    onChange(next ? { ...rest, cap: next } : rest);
  };
  return (
    <section className="rule-card stack-limit" aria-label="Stack limit">
      <div className="piece-row">
        <span className="piece-tag">limit</span>
        <span className="piece-sentence">
          {self ? "Anyone" : def.kind === "status" ? "While this is on me, I" : "I"} can have{" "}
          <Select
            label="Limit stacks of"
            value={cap ? "on" : "off"}
            options={[{ value: "off", label: "any number of stacks" }, { value: "on", label: "at most" }]}
            onChange={(v) => set(v === "on" ? { effectId: cap?.effectId ?? options[0]?.value ?? "preset:burn", max: cap?.max ?? 3 } : undefined)}
          />
          {cap && (
            <>
              {" "}
              <Num label="Most stacks" value={cap.max} min={1} max={MAX_STACKS} onChange={(max) => set({ ...cap, max: Math.max(1, max) })} />{" "}
              <Select label="Limited Effect" value={cap.effectId} options={options.some((o) => o.value === cap.effectId) ? options : [{ value: cap.effectId, label: library[cap.effectId]?.name ?? "an Effect" }, ...options]} onChange={(effectId) => set({ ...cap, effectId })} />
            </>
          )}
        </span>
      </div>
      {cap && (
        <p className="muted small">
          {self
            ? "A hard limit on this status, whatever gives it: no Passive, Proficiency or other status can raise it. Extra stacks past it are lost."
            : "Extra stacks given past the limit are lost. With several limits on the same Effect, the highest counts (a status's limit on itself still wins)."}
        </p>
      )}
    </section>
  );
}

/** Pages reach farther (or less far): a Passive or Proficiency's range change, with what it applies to. */
function ReachFields({ def, onChange }: { def: EffectDef; onChange: (d: EffectDef) => void }) {
  const reach = def.reach ?? { n: 0 };
  const set = (next: NonNullable<EffectDef["reach"]>) => {
    const { reach: _r, ...rest } = def;
    onChange(next.n ? { ...rest, reach: next } : { ...rest, ...(next.type || next.text ? { reach: next } : {}) });
  };
  return (
    <section className="rule-card reach" aria-label="Range">
      <div className="piece-row">
        <span className="piece-tag">range</span>
        <span className="piece-sentence">
          {def.kind === "passive" && def.slot === "weapon" ? "This Weapon's" : "My"}{" "}
          <Select
            label="Range for which Pages"
            value={reach.type ?? "any"}
            options={[{ value: "any", label: "Pages" }, { value: "melee", label: "Melee Pages" }, { value: "ranged", label: "Ranged Pages" }]}
            onChange={(v) => {
              const { type: _t, ...rest } = reach;
              set(v === "any" ? rest : { ...rest, type: v as "melee" | "ranged" });
            }}
          />{" "}
          named <input className="piece" aria-label="Range for Pages named" placeholder="(any name)" value={reach.text ?? ""} onChange={(e) => set({ ...reach, text: e.target.value || undefined })} /> reach{" "}
          <Num label="Range change" value={reach.n} min={-10} max={10} onChange={(n) => set({ ...reach, n })} /> tiles farther
        </span>
      </div>
      <p className="muted small">0: no change. Negative numbers make them reach less far.{def.kind === "passive" && def.slot !== "weapon" ? " Made for a Weapon, it changes only that Weapon's Pages." : ""}</p>
    </section>
  );
}

/**
 * A Proficiency's place in the tree (what it needs first, and minimum Stats) and the Page it can add
 * to its owner's Auxiliary Deck. Its rules (below) and words cover the other two things it can do.
 */
function ProficiencyFields({ def, library, selfId, onChange }: { def: EffectDef; library: Record<string, EffectDef>; selfId?: string; onChange: (d: EffectDef) => void }) {
  const requires = def.requires ?? [];
  const stats = Object.entries(def.minStats ?? {});
  const options = Object.entries(library)
    .filter(([id, d]) => d.kind === "proficiency" && id !== selfId && !requires.includes(id) && !(selfId && wouldLoop(library, selfId, id)))
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const setStats = (next: [string, number][]) => {
    const { minStats: _m, ...rest } = def;
    onChange(next.length ? { ...rest, minStats: Object.fromEntries(next) } : rest);
  };
  const setRequires = (next: string[]) => {
    const { requires: _r, ...rest } = def;
    onChange(next.length ? { ...rest, requires: next } : rest);
  };
  const freeStat = STATS.find((s) => !def.minStats?.[s.value]);
  return (
    <section className="rule-card prof-fields" aria-label="Place in the Proficiency tree">
      <div className="piece-row">
        <span className="piece-tag">needs</span>
        {requires.map((id) => (
          <span key={id} className="chip static">
            {library[id]?.name || "(deleted)"}
            <button type="button" className="link" aria-label={`Doesn't need ${library[id]?.name ?? "it"}`} onClick={() => setRequires(requires.filter((x) => x !== id))}>
              <X aria-hidden="true" />
            </button>
          </span>
        ))}
        {requires.length < MAX_REQUIRES && options.length > 0 && (
          <select aria-label="Needs another Proficiency first" className="piece add" value="" onChange={(e) => e.target.value && setRequires([...requires, e.target.value])}>
            <option value="">{requires.length ? "+ And another first…" : "+ Another Proficiency first…"}</option>
            {options.map(([id, d]) => (
              <option key={id} value={id}>
                {d.name || "Unnamed"}
              </option>
            ))}
          </select>
        )}
        {!requires.length && <span className="muted small">Nothing yet: it starts a branch.</span>}
      </div>
      <div className="piece-row">
        <span className="piece-tag">stats</span>
        {stats.map(([k, v], i) => (
          <span key={k} className="row">
            <Select
              label="Stat needed"
              value={k}
              options={STATS.filter((s) => s.value === k || !def.minStats?.[s.value])}
              onChange={(key) => setStats(stats.map((x, j) => (j === i ? [key, x[1]] : x)))}
            />
            <span className="piece-num">
              <NumberInput label={`Lowest ${STAT_NAMES[k] ?? k}`} value={v} min={1} max={99} onChange={(n) => setStats(stats.map((x, j) => (j === i ? [x[0], Math.max(1, Math.min(99, Math.round(n)))] : x)))} />
            </span>
            <button type="button" className="link" aria-label={`Doesn't need ${STAT_NAMES[k] ?? k}`} onClick={() => setStats(stats.filter((_, j) => j !== i))}>
              <X aria-hidden="true" />
            </button>
          </span>
        ))}
        {freeStat && (
          <button type="button" className="piece add" onClick={() => setStats([...stats, [freeStat.value, 2]])}>
            + Minimum Stat
          </button>
        )}
      </div>
      <div className="piece-row">
        <span className="piece-tag">path</span>
        <input
          className="piece"
          aria-label="Path"
          placeholder="None (e.g. Blade)"
          list="prof-paths"
          maxLength={30}
          value={def.path ?? ""}
          onChange={(e) => {
            const { path: _p, ...rest } = def;
            onChange(e.target.value ? { ...rest, path: e.target.value } : rest);
          }}
        />
        <datalist id="prof-paths">
          {proficiencyPaths(library).map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        opens at{" "}
        <Select
          label="Opens at Rank"
          value={String(def.minRank ?? "")}
          options={[{ value: "", label: "any Rank" }, ...[8, 7, 6, 5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `Rank ${n}` }))]}
          onChange={(v) => {
            const { minRank: _m, ...rest } = def;
            onChange(v ? { ...rest, minRank: Number(v) } : rest);
          }}
        />{" "}
        up to{" "}
        <Select
          label="Highest rank"
          value={String(def.maxRank ?? 1)}
          options={[{ value: "1", label: "Rank I" }, { value: "2", label: "Rank II" }, { value: "3", label: "Rank III" }]}
          onChange={(v) => {
            const { maxRank: _m, ...rest } = def;
            onChange(v !== "1" ? { ...rest, maxRank: Number(v) } : rest);
          }}
        />
      </div>
      {(def.maxRank ?? 1) > 1 && <p className="muted small">Each rank costs a pick, and its rules count the rank as stacks: "1 per stack" gives 1, 2 or 3.</p>}
      <div className="piece-row">
        <span className="piece-tag">page</span>
        {def.page ? (
          <button
            type="button"
            className="link"
            onClick={() => {
              const { page: _p, ...rest } = def;
              onChange(rest);
            }}
          >
            Remove the Page
          </button>
        ) : (
          <button type="button" className="piece add" onClick={() => onChange({ ...def, page: { ...blankPage("basic"), name: def.name, type: "instant" } })}>
            + Add a Page to the Auxiliary Deck
          </button>
        )}
      </div>
      {def.page && (
        <div className="prof-page">
          <PageCardEditor page={def.page} context={{ chips: [`Proficiency: ${def.name.trim() || "Unnamed"}`, "1 copy in the Auxiliary Deck"] }} onChange={(page) => onChange({ ...def, page })} />
          <p className="muted small">Whoever has this Proficiency gets one copy of this Page in their Auxiliary Deck in combat.</p>
        </div>
      )}
    </section>
  );
}
