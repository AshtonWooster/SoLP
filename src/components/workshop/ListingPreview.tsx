// What a Workshop card shows above its title: the creator's thumbnail when there is one, else a
// preview drawn from the listing document itself (shared/workshopPreview.ts): an item pack's cards,
// an effect's icon and text, a VFX playing on a token, a table's first rows, a map's walls. Older
// listings without a preview show what they hold, by kind. Nothing here reads anything more.
import { BookOpen, Clapperboard, LibraryBig, Map as MapIcon, Music, Package, Shield, Sparkles, Swords, UserRound, Users, WandSparkles, type LucideIcon } from "lucide-react";
import { useId, type CSSProperties } from "react";
import type { Dice, ItemTemplate, Page } from "../../../shared/character.ts";
import type { EffectDef } from "../../../shared/effects.ts";
import { effectInitials, nameHue } from "../../../shared/statusIcons.ts";
import type { PackageKind } from "../../../shared/packages.ts";
import { typeLabel, type Listing } from "../../../shared/workshop.ts";
import { contentKinds, readPreview, type ListingPreview as Preview, type PreviewCharacter, type PreviewPage } from "../../../shared/workshopPreview.ts";
import { LibraryStatusIcon } from "../effects/StatusIcons.tsx";
import { ItemCard } from "../items/ItemCard.tsx";
import { PvCard } from "../player/LorCard.tsx";
import { motionStyle, VfxView } from "../vfx/VfxView.tsx";
import { resistancesOrNormal } from "../../../shared/armorRank.ts";

const KIND_ICONS: Record<PackageKind, LucideIcon> = {
  maps: MapIcon,
  npcs: Users,
  items: Package,
  equipment: Swords,
  effects: Sparkles,
  vfx: WandSparkles,
  library: BookOpen,
  scenes: Clapperboard,
  playlists: Music,
  characters: UserRound,
};

const KIND_NAMES: Record<PackageKind, [string, string]> = {
  maps: ["map", "maps"],
  npcs: ["character", "characters"],
  items: ["item", "items"],
  equipment: ["weapon or armor", "weapons and armor"],
  effects: ["effect", "effects"],
  vfx: ["VFX", "VFX"],
  library: ["entry", "entries"],
  scenes: ["scene", "scenes"],
  playlists: ["playlist", "playlists"],
  characters: ["character", "characters"],
};

const EFFECT_KIND_LABEL: Record<EffectDef["kind"], string> = { status: "Status effect", passive: "Passive", proficiency: "Proficiency", die: "Dice effect" };

/** A preview Page as a full Page, for the card components. */
function asPage(p: PreviewPage, i: number): Page {
  return {
    id: `p${i}`,
    name: p.name,
    kind: p.kind,
    cost: p.cost,
    type: p.type,
    effect: "",
    dice: p.dice.map((d, j): Dice => ({ id: `d${j}`, kind: d.kind, counter: !!d.counter, basePower: d.min - 1, sides: Math.max(1, d.max - d.min + 1) })),
  };
}

function Fan({ children, count }: { children: React.ReactNode; count: number }) {
  return <span className={`wp-fan n${Math.min(count, 3)}`}>{children}</span>;
}

function Items({ p }: { p: Extract<Preview, { kind: "items" }> }) {
  return (
    <Fan count={p.items.length}>
      {p.items.map((it, i) => {
        const item: ItemTemplate = { name: it.name, description: it.text, kind: it.kind, stacking: false, maxStack: 1, ...(it.page ? { page: asPage(it.page, i) } : {}) };
        return <ItemCard key={i} item={item} size="thumb" />;
      })}
    </Fan>
  );
}

function Effects({ p }: { p: Extract<Preview, { kind: "effects" }> }) {
  return (
    <span className="wp-list">
      {p.effects.map((e, i) => {
        const def = { name: e.name, kind: e.kind, decay: "never", rules: [] } as unknown as EffectDef;
        return (
          <span className="wp-effect" key={i}>
            <LibraryStatusIcon id={`e${i}`} def={def} size={p.effects.length > 1 ? 26 : 34} />
            <span className="wp-effect-text">
              <strong>
                {e.name}
                {e.cost !== undefined && <span className="muted"> · Cost {e.cost}</span>}
              </strong>
              <span className="wp-kind">{EFFECT_KIND_LABEL[e.kind] ?? "Effect"}</span>
              {e.text && p.effects.length === 1 && <span className="wp-clamp">{e.text}</span>}
            </span>
          </span>
        );
      })}
    </span>
  );
}

function Vfx({ p }: { p: Extract<Preview, { kind: "vfx" }> }) {
  return (
    <span className="wp-vfx">
      <span className="token player vfx-sample wp-token" style={motionStyle([{ def: p.vfx, stacks: 6 }])}>
        <VfxView def={p.vfx} stacks={6} />
      </span>
    </span>
  );
}

function Token({ name, color, side, count }: { name: string; color?: string; side?: string; count?: number }) {
  const hue = nameHue(name);
  const style = { background: color ?? `hsl(${hue} 35% 38%)` } as CSSProperties;
  return (
    <span className={`wp-disc ${side ?? "player"}`} style={style}>
      {effectInitials(name)}
      {count && count > 1 ? <span className="wp-count">×{count}</span> : null}
    </span>
  );
}

function Characters({ p }: { p: Extract<Preview, { kind: "characters" }> }) {
  const c: PreviewCharacter = p.characters[0];
  const others = p.characters.length - 1;
  return (
    <span className="wp-character">
      <span className="wp-who">
        <Token name={c.name} color={c.color} side={c.side} />
        <strong>{c.name}</strong>
        <span className="wp-kind">
          Rank {c.rank}
          {others > 0 && ` · +${others} more`}
        </span>
        <span className="wp-gear">
          {c.weapons.map((w, i) => (
            <span key={i} className="wp-plate">
              <Swords aria-hidden="true" /> {w.name}
            </span>
          ))}
          {c.armor && (
            <span className="wp-plate" title={((r) => `Slash ×${r.slash}, Pierce ×${r.pierce}, Blunt ×${r.blunt}`)(resistancesOrNormal(c.armor.resistances))}>
              <Shield aria-hidden="true" /> {c.armor.name}
            </span>
          )}
        </span>
      </span>
      {c.pages.length > 0 && (
        <Fan count={Math.min(2, c.pages.length)}>
          {c.pages.slice(0, 2).map((pg, i) => (
            <PvCard key={i} page={asPage(pg, i)} size="thumb" />
          ))}
        </Fan>
      )}
    </span>
  );
}

function Gear({ p }: { p: Extract<Preview, { kind: "equipment" }> }) {
  const g = p.gear[0];
  const others = p.gear.length - 1;
  const r = g.resistances;
  return (
    <span className="wp-character">
      <span className="wp-who">
        <span className="wp-plate wp-gear-plate">
          {g.kind === "armor" ? <Shield aria-hidden="true" /> : <Swords aria-hidden="true" />} {g.name}
        </span>
        <span className="wp-kind">
          {g.kind === "armor" ? "Armor" : `${g.hands === 2 ? "Two-handed" : "One-handed"}${g.category ? ` ${g.category}` : ""} Weapon`}
          {g.rank !== undefined && ` · Rank ${g.rank}`}
          {others > 0 && ` · +${others} more`}
        </span>
        {r && (
          <span className="wp-kind">
            Slash ×{r.slash} · Pierce ×{r.pierce} · Blunt ×{r.blunt}
          </span>
        )}
      </span>
      {g.pages.length > 0 && (
        <Fan count={Math.min(2, g.pages.length)}>
          {g.pages.slice(0, 2).map((pg, i) => (
            <PvCard key={i} page={asPage(pg, i)} size="thumb" />
          ))}
        </Fan>
      )}
    </span>
  );
}

function Table({ p }: { p: Extract<Preview, { kind: "table" }> }) {
  const { table } = p;
  return (
    <span className="wp-table">
      <span className="wp-table-head">
        <span className="wp-die">{table.die === "weighted" ? "Weighted" : `d${table.die}`}</span>
        <strong>{table.name}</strong>
      </span>
      {table.rows.map((r, i) => (
        <span key={i} className="wp-row">
          <span className="wp-roll">{r.roll}</span>
          <span className="wp-clamp1">{r.text}</span>
        </span>
      ))}
    </span>
  );
}

function Encounter({ p }: { p: Extract<Preview, { kind: "encounter" }> }) {
  return (
    <span className="wp-encounter">
      <span className="wp-tokens">
        {p.encounter.groups.map((g, i) => (
          <span key={i} className="wp-foe">
            <Token name={g.name} side="enemy" count={g.count} />
            <span className="wp-clamp1">{g.name}</span>
          </span>
        ))}
      </span>
      <strong className="wp-clamp1">{p.encounter.name}</strong>
    </span>
  );
}

function MapPlan({ p }: { p: Extract<Preview, { kind: "map" }> }) {
  const { width, height, walls } = p.map;
  // Fine grid lines only while tiles are big enough to read.
  const grid = width <= 60 && height <= 60;
  const id = `wp-grid${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg className="wp-map" viewBox={`-0.5 -0.5 ${width + 1} ${height + 1}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <pattern id={id} width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0 H0 V1" fill="none" stroke="currentColor" strokeWidth="0.04" />
        </pattern>
      </defs>
      <rect x="0" y="0" width={width} height={height} className="wp-map-floor" />
      {grid && <rect x="0" y="0" width={width} height={height} fill={`url(#${id})`} className="wp-map-grid" />}
      {Array.from({ length: Math.floor(walls.length / 4) }, (_, i) => (
        <line key={i} x1={walls[i * 4]} y1={walls[i * 4 + 1]} x2={walls[i * 4 + 2]} y2={walls[i * 4 + 3]} className="wp-wall" />
      ))}
    </svg>
  );
}

/** What an older listing (or a campaign, or a collection) holds, by kind. */
function Contents({ l }: { l: Pick<Listing, "type" | "contents" | "collection"> }) {
  if (l.type === "collection") {
    const entries = l.collection ?? [];
    return (
      <span className="wp-contents">
        <LibraryBig className="wp-big-icon" aria-hidden="true" />
        <span className="wp-list">
          {entries.slice(0, 3).map((e) => (
            <span key={e.listingId} className="wp-line">
              <span className="wp-tag">{typeLabel(e.type)}</span>
              <span className="wp-clamp1">{e.title}</span>
            </span>
          ))}
          {entries.length > 3 && <span className="wp-kind">+{entries.length - 3} more</span>}
          {!entries.length && <span className="wp-kind">Collection</span>}
        </span>
      </span>
    );
  }
  const kinds = contentKinds(l.contents ?? []).slice(0, 3);
  if (!kinds.length) return <span className="wp-letter">{typeLabel(l.type).slice(0, 1)}</span>;
  return (
    <span className="wp-contents">
      <span className="wp-list">
        {kinds.map((k) => {
          const Icon = KIND_ICONS[k.kind] ?? Package;
          const [one, many] = KIND_NAMES[k.kind] ?? ["thing", "things"];
          return (
            <span key={k.kind} className="wp-line">
              <Icon aria-hidden="true" />
              <span className="wp-clamp1">
                <strong>
                  {k.count} {k.count === 1 ? one : many}
                </strong>{" "}
                <span className="muted">{k.names.slice(0, 2).join(", ")}</span>
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

function Drawn({ p }: { p: Preview }) {
  switch (p.kind) {
    case "items":
      return <Items p={p} />;
    case "effects":
      return <Effects p={p} />;
    case "vfx":
      return <Vfx p={p} />;
    case "equipment":
      return <Gear p={p} />;
    case "characters":
      return <Characters p={p} />;
    case "table":
      return <Table p={p} />;
    case "encounter":
      return <Encounter p={p} />;
    case "map":
      return <MapPlan p={p} />;
  }
}

/** Which picture a listing gets: a playing VFX beats its thumbnail (a particle picture), a thumbnail beats a drawn preview. */
export function previewMode(l: Pick<Listing, "thumb" | "preview">): "thumb" | "drawn" | "contents" {
  const p = readPreview(l.preview);
  if (p?.kind === "vfx") return "drawn";
  if (l.thumb) return "thumb";
  return p ? "drawn" : "contents";
}

/** The picture at the top of a listing's card (or, `big`, on its page). Decorative: the title says what it is. */
export function ListingPreview({ l, big = false }: { l: Pick<Listing, "thumb" | "preview" | "type" | "contents" | "collection">; big?: boolean }) {
  const mode = previewMode(l);
  const p = readPreview(l.preview);
  return (
    <span className={`workshop-thumb${big ? " big" : ""}${mode === "thumb" ? "" : ` wp wp-is-${mode === "drawn" ? p!.kind : "contents"}`}`} aria-hidden="true" data-preview={mode === "drawn" ? p!.kind : mode}>
      {mode === "thumb" ? <img src={l.thumb} alt="" loading={big ? undefined : "lazy"} /> : mode === "drawn" ? <Drawn p={p!} /> : <Contents l={l} />}
    </span>
  );
}
