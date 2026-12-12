// The player's crafting (Game setting "Crafting", shared/crafting.ts): the Schematics they hold, what
// each needs and what they have, and their requests: waiting for the GM, ready to roll, or settled.
import { useState } from "react";
import type { Character, InventoryItem, ItemTemplate } from "../../../shared/character.ts";
import { activeMaterials, CRAFT_RESULT_LABELS, fragmentProgress, materialHeld, missingFor, outputName, recipeOf, repairable, statsLabel, type CraftRequest } from "../../../shared/crafting.ts";
import { statLabel } from "../../../shared/popups.ts";
import type { TableAction } from "../../../shared/types.ts";
import { t, useT } from "../../i18n/index.ts";

const signed = (n: number) => `${n >= 0 ? "+" : ""}${n}`;

/** A party member's inventory, for "What am I missing" (read only while the panel is open). */
export interface PartyHolder {
  uid: string;
  name: string;
  items: InventoryItem[];
}

export function CraftingPanel({
  c,
  library,
  crafts,
  online,
  act,
  crafting = true,
  stash,
  party = [],
}: {
  c: Character;
  library: Record<string, ItemTemplate>;
  crafts: CraftRequest[];
  online: boolean;
  act: (a: TableAction) => Promise<boolean>;
  /** The Game setting "Crafting": off, only the stash shows. */
  crafting?: boolean;
  /** The party stash's items, with the Game setting "Party stash" on (shared/stash.ts). Missing: off. */
  stash?: InventoryItem[];
  /** Other players' inventories, to show who has a missing material. */
  party?: PartyHolder[];
}) {
  useT();
  const [putting, setPutting] = useState("");
  const [stat, setStat] = useState<Record<string, string>>({});
  const [repair, setRepair] = useState<Record<string, string>>({});
  const item = (id: string) => (library[id]?.pending ? undefined : library[id]);
  const schematics = c.inventory.items.flatMap((i) => {
    const r = i.templateId ? recipeOf(library[i.templateId]) : undefined;
    return r ? [{ item: i, recipe: r }] : [];
  });
  const open = (id: string) => crafts.some((x) => x.schematicId === id && (x.state === "asked" || x.state === "approved"));
  const gear = { weapons: c.weapons ?? [], armor: c.armor ?? null };
  const statValue = (key: string) => Number(c.secondary?.[key] ?? (c.primary as Record<string, number> | undefined)?.[key] ?? 0) || 0;

  const fragments = fragmentProgress(c.inventory.items, item);
  return (
    <div className="crafting-panel">
      {crafting && crafts.length > 0 && (
        <section aria-label={t("craft.requests")}>
          <h3>{t("craft.requests")}</h3>
          <ul className="craft-requests">
            {[...crafts].reverse().map((r) => {
              const recipe = recipeOf(library[r.templateId]);
              const stats = recipe?.stats ?? [];
              const chosen = stat[r.id] ?? stats[0] ?? "";
              return (
                <li key={r.id} className={`craft-request state-${r.state}${r.result ? ` result-${r.result}` : ""}`}>
                  <div className="row between">
                    <strong>{r.name}</strong>
                    <span className="chip static">
                      {r.state === "done" && r.result ? `${CRAFT_RESULT_LABELS[r.result]} · ${r.total}` : t(`craft.state.${r.state}`)}
                    </span>
                  </div>
                  {r.note && <p className="small">{t("craft.gmNote", { note: r.note })}</p>}
                  {r.state === "approved" && (
                    <>
                      <p className="small muted">
                        {t("craft.rollHint", { need: r.need ?? recipe?.need ?? 12 })}
                        {r.bonus ? ` ${t("craft.bonus", { bonus: signed(r.bonus) })}` : ""}
                      </p>
                      <div className="row wrap">
                        {stats.length > 1 && (
                          <select aria-label={t("craft.stat")} value={chosen} onChange={(e) => setStat({ ...stat, [r.id]: e.target.value })}>
                            {stats.map((s) => (
                              <option key={s} value={s}>
                                {statLabel(s)} ({signed(statValue(s))})
                              </option>
                            ))}
                          </select>
                        )}
                        <button type="button" className="big-button" disabled={!online} onClick={() => void act({ type: "rollCraft", craftId: r.id, stat: chosen })}>
                          {t("craft.roll", { stat: statLabel(chosen) })}
                        </button>
                      </div>
                    </>
                  )}
                  {r.state === "done" && r.outcome && <p className="small">{r.outcome}</p>}
                  {(r.state === "done" || r.state === "declined") && (
                    <button type="button" className="small" disabled={!online} onClick={() => void act({ type: "dismissCraft", craftId: r.id })}>
                      {t("craft.dismiss")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {crafting && <section aria-label={t("craft.schematics")}>
        <h3>{t("craft.schematics")}</h3>
        {schematics.length === 0 ? (
          <p className="muted small">{t("craft.none")}</p>
        ) : (
          <ul className="craft-schematics">
            {schematics.map(({ item: s, recipe }) => {
              const missing = missingFor(recipe, { ahn: c.ahn ?? 0, inventory: c.inventory }, item, s.id);
              const broken = recipe.output.kind === "repair" ? repairable(recipe, gear) : [];
              const target = repair[s.id] ?? broken[0]?.id ?? "";
              const blocked = missing.length > 0 || (recipe.output.kind === "repair" && broken.length === 0);
              const others = c.inventory.items.filter((i) => i.id !== s.id);
              return (
                <li key={s.id} className={`craft-schematic${blocked ? "" : " ready"}`}>
                  <div className="row between">
                    <strong>{outputName(recipe)}</strong>
                    <span className={`chip static${blocked ? " warn" : " go"}`}>{recipe.output.kind === "repair" && broken.length === 0 ? t("craft.nothingToRepair") : blocked ? t("craft.missing") : t("craft.ready")}</span>
                  </div>
                  <span className="small muted">{t("craft.from", { name: s.name })}</span>
                  <div className="row wrap craft-needs">
                    {activeMaterials(recipe).map((m, i) => {
                      const have = materialHeld(others, m, item);
                      return (
                        <span key={i} className={`chip static${have >= m.count ? " have" : " lack"}`}>
                          {m.name || m.tag} {Math.min(have, m.count)}/{m.count}
                          {m.keep ? ` ${t("craft.kept")}` : ""}
                        </span>
                      );
                    })}
                    {(recipe.ahn ?? 0) > 0 && <span className={`chip static${(c.ahn ?? 0) >= recipe.ahn! ? " have" : " lack"}`}>{recipe.ahn} Ahn</span>}
                  </div>
                  {/* What am I missing: who in the party has it, and what's in the stash. */}
                  <div className="craft-where">
                    {activeMaterials(recipe).flatMap((m, i) => {
                      const have = materialHeld(others, m, item);
                      if (have >= m.count) return [];
                      const name = m.name || m.tag || "";
                      const inStash = stash ? materialHeld(stash, m, item) : 0;
                      const holders = party.map((p) => ({ ...p, n: materialHeld(p.items, m, item) })).filter((p) => p.n > 0);
                      if (!inStash && !holders.length) return [];
                      return [
                        <p key={i} className="small craft-where-row">
                          {holders.map((p) => (
                            <span key={p.uid}>
                              {t("craft.holderHas", { name: p.name, n: p.n, item: name })}{" "}
                              <button type="button" className="link small" disabled={!online} onClick={() => void act({ type: "askItem", to: p.uid, name: `${m.count - have > 1 ? `${m.count - have} ` : ""}${name}` })}>
                                {t("craft.askHolder", { name: p.name })}
                              </button>{" "}
                            </span>
                          ))}
                          {inStash > 0 && <span className="muted">{t("craft.inStash", { n: inStash })}</span>}
                        </p>,
                      ];
                    })}
                  </div>
                  <span className="small muted">
                    {t("craft.rollLine", { stats: statsLabel(recipe), need: recipe.need })}
                    {recipe.rank ? ` · ${t("craft.rank", { rank: recipe.rank })}` : ""}
                    {recipe.oneUse ? ` · ${t("craft.oneUse")}` : ""}
                  </span>
                  {recipe.note && <span className="small">{recipe.note}</span>}
                  {recipe.output.kind === "repair" &&
                    (broken.length === 0 ? (
                      <span className="small muted">{t("craft.nothingBroken")}</span>
                    ) : (
                      broken.length > 1 && (
                        <select aria-label={t("craft.repairWhich")} value={target} onChange={(e) => setRepair({ ...repair, [s.id]: e.target.value })}>
                          {broken.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name || "—"}
                            </option>
                          ))}
                        </select>
                      )
                    ))}
                  <button
                    type="button"
                    className="big-button"
                    disabled={!online || blocked || open(s.id)}
                    onClick={() => void act({ type: "requestCraft", itemId: s.id, ...(recipe.output.kind === "repair" && target ? { repairId: target } : {}) })}
                  >
                    {open(s.id) ? t("craft.asked") : t("craft.ask")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>}
      {crafting && fragments.length > 0 && (
        <section aria-label={t("craft.fragments")}>
          <h3>{t("craft.fragments")}</h3>
          <ul className="craft-fragments">
            {fragments.map((f) => (
              <li key={f.schematicId} className="craft-fragment">
                <strong>{f.name}</strong>
                <span className="fragment-bar" aria-hidden="true">
                  {Array.from({ length: f.need }, (_, i) => (
                    <span key={i} className={i < f.have ? "on" : ""} />
                  ))}
                </span>
                <span className="small muted">{t("craft.fragmentLine", { have: Math.min(f.have, f.need), need: f.need, name: item(f.schematicId)?.name ?? "?" })}</span>
                <button type="button" className="small" disabled={!online || f.have < f.need || !item(f.schematicId)} onClick={() => void act({ type: "combineFragments", templateId: f.schematicId })}>
                  {t("craft.combine")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {stash && (
        <section aria-label={t("stash.title")} className="party-stash">
          <h3>{t("stash.title")}</h3>
          {stash.length === 0 ? (
            <p className="muted small">{t("stash.empty")}</p>
          ) : (
            <ul className="plain stash-list">
              {stash.map((i) => (
                <li key={i.id} className="row between">
                  <span>
                    {i.name}
                    {i.count > 1 ? ` ×${i.count}` : ""}
                  </span>
                  <button type="button" className="small" disabled={!online} onClick={() => void act({ type: "stashTake", stashId: i.id, count: 1 })}>
                    {t("stash.take")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="row wrap">
            <select aria-label={t("stash.pick")} value={putting} onChange={(e) => setPutting(e.target.value)}>
              <option value="">{t("stash.pick")}</option>
              {c.inventory.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                  {i.count > 1 ? ` ×${i.count}` : ""}
                </option>
              ))}
            </select>
            <button type="button" className="small" disabled={!online || !putting} onClick={() => void act({ type: "stashPut", itemId: putting, count: 1 }).then((ok) => ok && setPutting(""))}>
              {t("stash.put")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
