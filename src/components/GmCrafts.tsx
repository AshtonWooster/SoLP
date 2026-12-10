// Crafting requests in the GM's Popups menu (Game setting "Crafting", shared/crafting.ts): approve
// one, with another target or a bonus on the roll if you like, or decline it; then see how it went.
import { useState } from "react";
import type { Character, ItemTemplate } from "../../shared/character.ts";
import { activeMaterials, CRAFT_RESULT_LABELS, missingFor, recipeOf, statsLabel, type CraftRequest } from "../../shared/crafting.ts";
import type { TableAction } from "../../shared/types.ts";
import { NumberInput } from "./Fields.tsx";

function Waiting({ c, library, sheet, act }: { c: CraftRequest; library: Record<string, ItemTemplate>; sheet: Character | undefined; act: (a: TableAction) => boolean }) {
  const recipe = recipeOf(library[c.templateId]);
  const [need, setNeed] = useState(recipe?.need ?? 12);
  const [bonus, setBonus] = useState(0);
  const [note, setNote] = useState("");
  const item = (id: string) => library[id];
  const missing = recipe && sheet ? missingFor(recipe, { ahn: sheet.ahn ?? 0, inventory: sheet.inventory }, item, c.schematicId) : [];
  const replaces = recipe?.output.kind === "armor" && sheet?.armor ? sheet.armor.name || "their Armor" : "";
  return (
    <li className="gm-craft">
      <div className="row-between">
        <span>
          <strong>{c.who}</strong> wants to craft <strong>{c.name}</strong>
        </span>
        <span className="chip static warn">Waiting for you</span>
      </div>
      {recipe ? (
        <div className="small muted">
          Rolls {statsLabel(recipe)}
          {recipe.mixedFrom !== undefined ? ` · Mixed from ${recipe.mixedFrom}` : ""} · Success on {recipe.need}
          {recipe.masterworkFrom !== undefined ? ` · Masterwork on ${recipe.masterworkFrom}` : ""}
          <br />
          Spends {[...activeMaterials(recipe).filter((m) => !m.keep).map((m) => `${m.count} ${m.name || m.tag}`), recipe.ahn ? `${recipe.ahn} Ahn` : ""].filter(Boolean).join(", ") || "nothing"} on a Success.
          {replaces && <> Replaces {replaces}.</>}
        </div>
      ) : (
        <p className="small error">The Schematic no longer has a recipe: decline it.</p>
      )}
      {missing.length > 0 && <p className="small error">Missing now: {missing.join(", ")}</p>}
      <div className="row wrap gm-craft-adjust">
        <label className="inline small">
          Success on
          <NumberInput label="Success on" value={need} min={1} max={40} onChange={(n) => setNeed(Math.max(1, Math.round(n)))} />
        </label>
        <label className="inline small">
          Bonus
          <NumberInput label="Bonus on the roll" value={bonus} min={-20} max={20} onChange={(n) => setBonus(Math.round(n))} />
        </label>
        <input aria-label="Note to the player" placeholder="Note to the player (optional)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row gm-craft-actions">
        <button type="button" className="small" onClick={() => act({ type: "declineCraft", craftId: c.id, note })}>
          Decline
        </button>
        <button type="button" className="small primary" disabled={!recipe} onClick={() => act({ type: "approveCraft", craftId: c.id, ...(recipe && need !== recipe.need ? { need } : {}), ...(bonus ? { bonus } : {}), note })}>
          Approve: let them roll
        </button>
      </div>
    </li>
  );
}

export function GmCrafts({ crafts, library, characters, act }: { crafts: CraftRequest[]; library: Record<string, ItemTemplate>; characters: Record<string, Character> | undefined; act: (a: TableAction) => boolean }) {
  if (!crafts.length) return null;
  const waiting = crafts.filter((c) => c.state === "asked");
  const rest = crafts.filter((c) => c.state !== "asked").reverse();
  return (
    <section className="gm-crafts" aria-label="Crafting requests">
      <h4>Crafting requests</h4>
      <ul className="plain">
        {waiting.map((c) => (
          <Waiting key={c.id} c={c} library={library} sheet={characters?.[c.uid]} act={act} />
        ))}
        {rest.map((c) => (
          <li key={c.id} className={`gm-craft settled state-${c.state}`}>
            <div className="row-between">
              <span className="small">
                <strong>{c.who}</strong> · {c.name}
              </span>
              <span className="row">
                <span className="chip static">{c.state === "done" && c.result ? `${CRAFT_RESULT_LABELS[c.result]} · ${c.total}` : c.state === "approved" ? "Approved: they roll" : "Declined"}</span>
                {c.state === "approved" && (
                  <button type="button" className="small" onClick={() => act({ type: "declineCraft", craftId: c.id })}>
                    Cancel
                  </button>
                )}
                {c.state !== "approved" && (
                  <button type="button" className="small" aria-label={`Clear ${c.who}'s ${c.name}`} onClick={() => act({ type: "dismissCraft", craftId: c.id })}>
                    Clear
                  </button>
                )}
              </span>
            </div>
            {c.outcome && <div className="small muted">{c.outcome}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

