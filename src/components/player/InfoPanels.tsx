import { Link } from "react-router-dom";
import { stackPassives } from "../../../shared/passiveStacks.ts";
import { StackCount } from "../StackCount.tsx";
import { RulesText } from "../rules/RulesRef.tsx";
import type { Character, InventoryItem, Page } from "../../../shared/character.ts";
import { hasUse, isAmmo, isUsable, loadedAmmo, PRIMARY_STATS, rankTable, secondaryStatsFor } from "../../../shared/ruleset.ts";
import { SecondaryStatIcon, StatIcon } from "../LorIcons.tsx";
import { resistancesOrNormal } from "../../../shared/armorRank.ts";
import { PageCard } from "./PageCard.tsx";
import { HouseRule } from "../HouseRule.tsx";
import { t, useT } from "../../i18n/index.ts";

export type PanelKey = "I" | "S" | "W" | "A" | "AU" | "P" | "PS";


interface Props {
  c: Character;
  sheetUrl: string;
  onOpenPage: (page: Page) => void;
  onUseItem?: (itemId: string) => void;
  /** Spend a point on a Stat (the player's own sheet). */
  onRaiseStat?: (group: "primary" | "secondary", key: string) => void;
  /** With "Switch Ammo from the inventory" on: clicking Ammo in the inventory asks to switch to it. */
  onPickAmmo?: (item: InventoryItem) => void;
  /** Gives an item to another player (shared/transfers.ts); only while connected to the table. */
  onGiveItem?: (item: InventoryItem) => void;
}

function NameDescription({ rows, empty }: { rows: { id: string; name: string; description: string; extra?: React.ReactNode; onPick?: () => void; pickHint?: string }[]; empty: string }) {
  return (
    <table className="nd-table">
      <thead>
        <tr>
          <th>{t("info.name")}</th>
          <th>{t("info.description")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              {r.onPick ? (
                <button type="button" className="link item-pick" title={r.pickHint} onClick={r.onPick}>
                  <strong>{r.name || t("card.unnamed")}</strong>
                </button>
              ) : (
                <strong>{r.name || t("card.unnamed")}</strong>
              )}
              {r.extra}
            </td>
            <td className="pre">{r.description ? <RulesText text={r.description} /> : <span className="muted">—</span>}</td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={2} className="muted">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function PageRow({ name, pages, onOpenPage }: { name: string; pages: Page[]; onOpenPage: (p: Page) => void }) {
  return (
    <div className="gear-row">
      <div className="gear-name">{name}</div>
      <div className="gear-pages">
        {pages.map((p) => (
          <PageCard key={p.id} page={p} size="small" onClick={() => onOpenPage(p)} />
        ))}
        {pages.length === 0 && <span className="muted small">{t("info.noPages")}</span>}
      </div>
    </div>
  );
}

/** The body of one information panel, driven by the character sheet. */
export function InfoPanel({ panel, c, sheetUrl, onOpenPage, onUseItem, onRaiseStat, onPickAmmo, onGiveItem }: Props & { panel: PanelKey }) {
  useT();
  const edit = (tab?: string) => (
    <Link className="small" to={`${sheetUrl}${tab ? `?tab=${tab}` : ""}`}>
      {t("info.editOnSheet")}
    </Link>
  );
  switch (panel) {
    case "I": {
      const loaded = onPickAmmo ? loadedAmmo(c.inventory.items, c.loadedAmmo) : undefined;
      const rows = [
        ...(c.inventory.trinket
          ? [{ id: c.inventory.trinket.id, name: c.inventory.trinket.name, description: c.inventory.trinket.description, extra: <span className="badge-soft">{t("info.trinketEquipped")}</span> }]
          : []),
        ...c.inventory.items.map((i) => ({
          id: i.id,
          name: `${i.name || t("card.unnamed")}${i.count > 1 ? ` ×${i.count}` : ""}`,
          description: i.description,
          ...(onPickAmmo && isAmmo(i) ? { onPick: () => onPickAmmo(i), pickHint: loaded?.id === i.id ? t("info.firesThis") : t("info.switchAmmo") } : {}),
          extra: (
            <span className="nd-extra">
              <span className="muted small">{i.kind === "tool" ? t("info.tool") : i.kind === "trinket" ? t("info.trinket") : i.ammo ? t("play.ammo") : t("info.item")}</span>
              {loaded?.id === i.id && <span className="badge-soft ammo-loaded">{t("info.loaded")}</span>}
              {i.consumable && isUsable(i) && <span className="muted small"> · {t("info.uses", { left: i.uses ?? i.maxUses ?? 1, n: i.maxUses ?? 1 })}</span>}
              {onUseItem && hasUse(i) && (
                <button type="button" onClick={() => onUseItem(i.id)}>
                  {t("play.use")}
                </button>
              )}
              {onGiveItem && (
                <button type="button" className="small" title={t("info.giveHint")} onClick={() => onGiveItem(i)}>
                  {t("info.give")}
                </button>
              )}
            </span>
          ),
        })),
      ];
      return (
        <>
          <p className="ahn-line">
            <span className="muted">{t("info.ahn")}</span> <strong>{c.ahn ?? 0}</strong>
          </p>
          <NameDescription rows={rows} empty={t("info.emptyInventory")} />
          {edit("inventory")}
        </>
      );
    }
    case "S": {
      const rank = rankTable(c.rank);
      const primaryLeft = rank.primaryPoints - Object.values(c.primary).reduce((a, b) => a + b, 0);
      const secondaryLeft = rank.secondaryPoints - Object.values(c.secondary).reduce((a, b) => a + b, 0);
      return (
        <>
          <h3 className="center-text">
            {t("info.primary")} <span className="muted small">· {t("info.pointsToSpend", { n: Math.max(0, primaryLeft) })}</span>
          </h3>
          <div className="stat-boxes">
            {PRIMARY_STATS.map((s) => (
              <div className="stat-box" key={s.key} title={s.effect}>
                <StatIcon stat={s.key} />
                <span className="stat-name">{s.label}</span>
                <span className="stat-num">{c.primary[s.key]}</span>
                {onRaiseStat && (
                  <button type="button" aria-label={t("info.raise", { stat: s.label })} disabled={primaryLeft <= 0} onClick={() => onRaiseStat("primary", s.key)}>
                    +
                  </button>
                )}
              </div>
            ))}
          </div>
          <h3 className="center-text">
            {t("info.secondary")} <span className="muted small">· {t("info.toSpend", { n: Math.max(0, secondaryLeft) })}</span>
          </h3>
          <table className="nd-table">
            <thead>
              <tr>
                <th>{t("info.name")}</th>
                <th>{t("info.value")}</th>
                <th>{t("info.description")}</th>
              </tr>
            </thead>
            <tbody>
              {secondaryStatsFor(c.secondary).map((s) => (
                <tr key={s.key}>
                  <td>
                    <strong className="stat-label">
                      <SecondaryStatIcon stat={s.key} size={18} /> {s.label}
                      {s.houseRule && <HouseRule />}
                    </strong>
                  </td>
                  <td className="stat-value">
                    {c.secondary[s.key] ?? 0}
                    {onRaiseStat && !s.retired && (
                      <button type="button" aria-label={t("info.raise", { stat: s.label })} disabled={secondaryLeft <= 0} onClick={() => onRaiseStat("secondary", s.key)}>
                        +
                      </button>
                    )}
                  </td>
                  <td>{s.effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    }
    case "W":
      return (
        <>
          {c.weapons.map((w) => (
            <PageRow key={w.id} name={`${w.name || t("info.unnamedWeapon")}${w.hands === 2 ? ` ${t("info.twoHanded")}` : ""}`} pages={w.pages} onOpenPage={onOpenPage} />
          ))}
          {c.weapons.length === 0 && <p className="muted">{t("info.noWeapons")}</p>}
          {edit()}
        </>
      );
    case "A":
      return (
        <>
          {/* Armor slots Passives and resistances only: no Pages. */}
          {c.armor ? (
            <NameDescription
              rows={[
                { id: c.armor.id, name: c.armor.name || t("info.unnamedArmor"), description: c.armor.description },
                ...stackPassives(c.armor.passives).map(({ passive: p, count }) => ({ id: p.id, name: p.name, description: p.description, extra: <><StackCount count={count} /><span className="muted small"> · {t("info.passiveCost", { n: p.cost })}</span></> })),
              ]}
              empty={t("info.noArmor")}
            />
          ) : (
            <p className="muted">{t("info.noArmor")}</p>
          )}
          {c.armor && (
            <p className="muted small">
              {t("info.resistances", { ...resistancesOrNormal(c.armor.resistances) })}
              {c.armor.staggerResistances &&
                ` · ${t("info.staggerResistances", { slash: c.armor.staggerResistances.slash, pierce: c.armor.staggerResistances.pierce, blunt: c.armor.staggerResistances.blunt })}`}
            </p>
          )}
          {edit()}
        </>
      );
    case "AU":
      return (
        <>
          <NameDescription
            rows={[
              ...(c.augment.name || c.augment.description ? [{ id: "augment", name: c.augment.name, description: c.augment.description }] : []),
              ...stackPassives(c.augment.passives).map(({ passive: p, count }) => ({ id: p.id, name: p.name, description: p.description, extra: <><StackCount count={count} /><span className="muted small"> · {t("info.passiveCost", { n: p.cost })}</span></> })),
            ]}
            empty={t("info.noAugment")}
          />
          {edit()}
        </>
      );
    case "PS":
      // Drawn by PassivesPanel (Play.tsx), which needs the table.
      return null;
    case "P":
      return (
        <>
          <NameDescription rows={c.proficiencies} empty={t("info.noProficiencies")} />
          {edit()}
        </>
      );
  }
}
