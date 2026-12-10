// The player's crafting (Game setting "Crafting", shared/crafting.ts): the Schematics they hold, what
// each needs and what they have, and their requests: waiting for the GM, ready to roll, or settled.
import { useState } from "react";
import type { Character, ItemTemplate } from "../../../shared/character.ts";
import { activeMaterials, CRAFT_RESULT_LABELS, materialHeld, missingFor, outputName, recipeOf, repairable, statsLabel, type CraftRequest } from "../../../shared/crafting.ts";
import { statLabel } from "../../../shared/popups.ts";
import type { TableAction } from "../../../shared/types.ts";
import { t, useT } from "../../i18n/index.ts";

const signed = (n: number) => `${n >= 0 ? "+" : ""}${n}`;

export function CraftingPanel({ c, library, crafts, online, act }: { c: Character; library: Record<string, ItemTemplate>; crafts: CraftRequest[]; online: boolean; act: (a: TableAction) => Promise<boolean> }) {
  useT();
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

  return (
    <div className="crafting-panel">
      {crafts.length > 0 && (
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
      <section aria-label={t("craft.schematics")}>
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
      </section>
    </div>
  );
}
