// The GM's recipe on a library item (Game setting "Crafting", shared/crafting.ts): what it makes,
// the materials and Ahn, the Stats to roll and what each result does. A recipe makes the item a
// Schematic. Item tags (for materials asked for by tag) are set here too.
import { useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import type { ItemTemplate, Passive } from "../../../shared/character.ts";
import { blankRecipe, CRAFT_LOSSES, MAX_RECIPE_MATERIALS, outputName, type CraftLoss, type CraftMakes, type Recipe, type RecipeMaterial, type RecipeOutput } from "../../../shared/recipe.ts";
import { equipmentOf, type LibraryEquipment } from "../../../shared/equipmentLibrary.ts";
import { POPUP_STATS } from "../../../shared/popups.ts";
import { RANKS } from "../../../shared/ruleset.ts";
import { newId } from "../../../shared/id.ts";
import { db, friendlyError } from "../../firebase.ts";
import { NumberInput } from "../Fields.tsx";

type Library = Record<string, ItemTemplate>;

function ItemSelect({ label, value, library, onChange, none }: { label: string; value: string | undefined; library: Library; onChange: (id: string, name: string) => void; none?: string }) {
  const list = Object.entries(library)
    .filter(([, t]) => !t.recipe && t.pending !== true)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  return (
    <select aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value, library[e.target.value]?.name ?? "")}>
      <option value="">{none ?? "Pick an item…"}</option>
      {list.map(([id, t]) => (
        <option key={id} value={id}>
          {t.name || "Unnamed item"}
        </option>
      ))}
    </select>
  );
}

function PassiveInput({ label, passive, onChange }: { label: string; passive: Passive | undefined; onChange: (p: Passive | undefined) => void }) {
  const p = passive ?? { id: newId(), name: "", cost: 0, description: "" };
  const set = (patch: Partial<Passive>) => {
    const next = { ...p, ...patch };
    onChange(next.name.trim() ? next : undefined);
  };
  return (
    <span className="recipe-passive">
      <input aria-label={`${label} name`} placeholder="Passive name" value={p.name} onChange={(e) => set({ name: e.target.value })} />
      <NumberInput label={`${label} cost`} value={p.cost} min={-10} max={10} onChange={(cost) => set({ cost: Math.round(cost) })} />
      <input aria-label={`${label} description`} placeholder="What it does" value={p.description} onChange={(e) => set({ description: e.target.value })} />
    </span>
  );
}

const LOSS_LABEL: Record<CraftLoss, string> = { all: "Lose all the materials", half: "Lose half the materials", none: "Keep the materials" };

function LossSelect({ label, value, onChange }: { label: string; value: CraftLoss; onChange: (l: CraftLoss) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as CraftLoss)}>
      {CRAFT_LOSSES.map((l) => (
        <option key={l.key} value={l.key}>
          {LOSS_LABEL[l.key]}
        </option>
      ))}
    </select>
  );
}

/** Tags and the recipe on one library item, for the GM. */
export function RecipeEditor({ gameId, itemId, item, library, onChange }: { gameId: string; itemId: string; item: ItemTemplate; library: Library; onChange: (t: ItemTemplate) => void }) {
  const [equipment, setEquipment] = useState<LibraryEquipment[] | null>(null);
  const [message, setMessage] = useState("");
  const others: Library = Object.fromEntries(Object.entries(library).filter(([id]) => id !== itemId));
  const r = item.recipe;
  const set = (patch: Partial<Recipe>) => onChange({ ...item, recipe: { ...r!, ...patch } });
  const setOutput = (output: RecipeOutput) => set({ output, flawed: undefined, masterwork: undefined });
  const setMaterial = (i: number, patch: Partial<RecipeMaterial>) => set({ materials: r!.materials.map((m, j) => (j === i ? { ...m, ...patch } : m)) });

  // The Equipment library is the GM's own collection: read only when the GM picks a Weapon or Armor to make.
  const loadEquipment = async () => {
    if (equipment) return;
    try {
      const snap = await getDocs(collection(db, "games", gameId, "equipment"));
      setEquipment(snap.docs.map((d) => ({ ...(d.data() as LibraryEquipment), id: d.id })).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  return (
    <section className="recipe-editor" aria-label="Crafting">
      <h3>Crafting</h3>
      <label className="inline small">
        Tags
        <input
          aria-label="Item tags"
          placeholder="Metal, Rope"
          value={(item.tags ?? []).join(", ")}
          onChange={(e) => {
            const tags = e.target.value.split(",").map((x) => x.trimStart());
            onChange({ ...item, tags: tags.some((x) => x.trim()) ? tags : undefined });
          }}
        />
      </label>
      <p className="muted small">A recipe can ask for any item with a tag instead of this exact item.</p>
      {!r && item.kind === "item" && (
        <div className="row wrap recipe-fragment">
          <label className="inline small">
            Fragment of
            <select
              aria-label="Fragment of"
              value={item.fragmentOf ?? ""}
              onChange={(e) => {
                const { fragmentOf: _f, fragments: _n, ...rest } = item;
                onChange(e.target.value ? { ...rest, fragmentOf: e.target.value, fragments: item.fragments ?? 3 } : rest);
              }}
            >
              <option value="">Not a fragment</option>
              {Object.entries(others)
                .filter(([, t]) => t.recipe)
                .sort((x, y) => x[1].name.localeCompare(y[1].name))
                .map(([id, t]) => (
                  <option key={id} value={id}>
                    {t.name || "Unnamed"}
                  </option>
                ))}
            </select>
          </label>
          {item.fragmentOf && (
            <label className="inline small">
              Pieces needed
              <select aria-label="Pieces needed" value={item.fragments ?? 3} onChange={(e) => onChange({ ...item, fragments: Number(e.target.value) })}>
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="muted small">{item.fragmentOf ? "A player with enough of these combines them into the Schematic from their phone." : "Torn plans: a few of them combine into a Schematic. Good loot."}</span>
        </div>
      )}
      {!r ? (
        <button type="button" onClick={() => onChange({ ...item, recipe: blankRecipe({ kind: "repair", what: "any" }) })}>
          + Make it a Schematic (add a recipe)
        </button>
      ) : (
        <>
          <p className="muted small">
            A Schematic: a player holding it asks you to craft <strong>{outputName(r)}</strong>. You approve each request before they roll.
          </p>
          <fieldset className="recipe-group">
            <legend>Makes</legend>
            <div className="row wrap">
              <select
                aria-label="What the recipe makes"
                value={r.output.kind}
                onChange={(e) => {
                  const kind = e.target.value as RecipeOutput["kind"];
                  if (kind === "item") setOutput({ kind: "item", itemId: "", name: "", count: 1 });
                  else if (kind === "repair") setOutput({ kind: "repair", what: "any" });
                  else void loadEquipment();
                }}
              >
                <option value="item">An item</option>
                {r.output.kind === "weapon" && <option value="weapon">A Weapon</option>}
                {r.output.kind === "armor" && <option value="armor">Armor</option>}
                <option value="repair">A repair</option>
              </select>
              {r.output.kind === "item" && (
                <>
                  <ItemSelect label="Item it makes" value={r.output.itemId} library={others} onChange={(id, name) => r.output.kind === "item" && setOutput({ ...r.output, itemId: id, name })} />
                  <label className="inline small">
                    How many
                    <NumberInput label="How many it makes" value={r.output.count} min={1} max={20} onChange={(n) => r.output.kind === "item" && set({ output: { ...r.output, count: Math.max(1, Math.round(n)) } })} />
                  </label>
                </>
              )}
              {r.output.kind === "repair" && (
                <select aria-label="What it repairs" value={r.output.what} onChange={(e) => setOutput({ kind: "repair", what: e.target.value as "weapon" | "armor" | "any" })}>
                  <option value="any">A Broken Weapon or Armor</option>
                  <option value="weapon">A Broken Weapon</option>
                  <option value="armor">Broken Armor</option>
                </select>
              )}
              {(r.output.kind === "weapon" || r.output.kind === "armor") && <strong>{outputName(r)}</strong>}
              <button type="button" className="small" onClick={() => void loadEquipment()}>
                Pick a Weapon or Armor…
              </button>
            </div>
            {equipment && (
              <div className="row wrap">
                <select
                  aria-label="Weapon or Armor it makes"
                  value=""
                  onChange={(e) => {
                    const le = equipment.find((x) => x.id === e.target.value);
                    if (!le) return;
                    const gear = equipmentOf(le);
                    setOutput(le.kind === "weapon" ? { kind: "weapon", weapon: gear as never } : { kind: "armor", armor: gear as never });
                    setEquipment(null);
                  }}
                >
                  <option value="">{equipment.length ? "From the Equipment library…" : "The Equipment library is empty"}</option>
                  {equipment.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.kind === "weapon" ? "Weapon" : "Armor"}: {e.name || "Unnamed"}
                    </option>
                  ))}
                </select>
                <span className="muted small">A copy is kept on the recipe. Pick it again after changing it in the library.</span>
              </div>
            )}
            {message && <p className="error small">{message}</p>}
          </fieldset>

          <fieldset className="recipe-group">
            <legend>Materials</legend>
            {r.materials.map((m, i) => (
              <div className="row wrap recipe-material" key={i}>
                <select
                  aria-label={`Material ${i + 1} kind`}
                  value={m.tag !== undefined ? "tag" : "item"}
                  onChange={(e) => setMaterial(i, e.target.value === "tag" ? { itemId: undefined, tag: m.tag ?? "", name: m.tag ?? "" } : { tag: undefined, itemId: "", name: "" })}
                >
                  <option value="item">This item</option>
                  <option value="tag">Any item tagged</option>
                </select>
                {m.tag !== undefined ? (
                  <input aria-label={`Material ${i + 1} tag`} placeholder="Tag" value={m.tag} onChange={(e) => setMaterial(i, { tag: e.target.value, name: e.target.value })} />
                ) : (
                  <ItemSelect label={`Material ${i + 1}`} value={m.itemId} library={others} onChange={(id, name) => setMaterial(i, { itemId: id, name })} />
                )}
                <NumberInput label={`Material ${i + 1} count`} value={m.count} min={1} max={20} onChange={(n) => setMaterial(i, { count: Math.max(1, Math.round(n)) })} />
                <label className="inline check small" title="Needed, but not used up">
                  <input type="checkbox" checked={!!m.keep} onChange={(e) => setMaterial(i, { keep: e.target.checked || undefined })} />
                  Kept
                </label>
                <button type="button" className="small" aria-label={`Remove material ${i + 1}`} onClick={() => set({ materials: r.materials.filter((_, j) => j !== i) })}>
                  ✕
                </button>
              </div>
            ))}
            {r.materials.length < MAX_RECIPE_MATERIALS && (
              <button type="button" className="small" onClick={() => set({ materials: [...r.materials, { itemId: "", name: "", count: 1 }] })}>
                + Add material
              </button>
            )}
            <label className="inline small">
              Ahn
              <NumberInput label="Ahn it costs" value={r.ahn ?? 0} min={0} onChange={(n) => set({ ahn: Math.max(0, Math.round(n)) || undefined })} />
            </label>
          </fieldset>

          <fieldset className="recipe-group">
            <legend>The Story Roll</legend>
            <div className="row wrap">
              {[0, 1].map((i) => (
                <select
                  key={i}
                  aria-label={i === 0 ? "Stat to roll" : "Or this Stat"}
                  value={r.stats[i] ?? ""}
                  onChange={(e) => {
                    const stats = [...r.stats];
                    if (e.target.value) stats[i] = e.target.value;
                    else stats.splice(i, 1);
                    set({ stats: [...new Set(stats.filter(Boolean))] });
                  }}
                >
                  {i === 1 && <option value="">{"(no second Stat)"}</option>}
                  {POPUP_STATS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {i === 1 ? `or ${s.label}` : s.label}
                    </option>
                  ))}
                </select>
              ))}
              <label className="inline small">
                Recipe Rank
                <select aria-label="Recipe Rank" value={r.rank ?? ""} onChange={(e) => set({ rank: e.target.value ? Number(e.target.value) : undefined })}>
                  <option value="">Any</option>
                  {RANKS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="muted small">The player picks which Stat to roll. A character of a weaker Rank than the recipe's takes the Contest penalty (−1 per Rank).</p>
          </fieldset>

          <fieldset className="recipe-group recipe-results">
            <legend>What each result does</legend>
            <div className="recipe-band band-fail">
              <strong>Fail</strong>
              <span className="small">below {r.mixedFrom ?? r.need}</span>
              <LossSelect label="On a Fail" value={r.fail.lose} onChange={(lose) => set({ fail: { ...r.fail, lose } })} />
              <label className="inline check small">
                <input type="checkbox" checked={r.fail.ahn} onChange={(e) => set({ fail: { ...r.fail, ahn: e.target.checked } })} />
                The Ahn is spent
              </label>
            </div>
            <div className="recipe-band band-mixed">
              <label className="inline check">
                <input
                  type="checkbox"
                  checked={r.mixedFrom !== undefined}
                  onChange={(e) => set(e.target.checked ? { mixedFrom: Math.max(1, r.need - 2), mixed: r.mixed ?? { makes: "item", lose: "all", ahn: true } } : { mixedFrom: undefined, mixed: undefined })}
                />
                <strong>Mixed</strong>
              </label>
              {r.mixedFrom !== undefined && r.mixed && (
                <>
                  <label className="inline small">
                    from
                    <NumberInput label="Mixed from" value={r.mixedFrom} min={1} max={r.need - 1} onChange={(n) => set({ mixedFrom: Math.min(r.need - 1, Math.max(1, Math.round(n))) })} />
                  </label>
                  <select aria-label="A Mixed result makes" value={r.mixed.makes} onChange={(e) => set({ mixed: { ...r.mixed!, makes: e.target.value as CraftMakes } })}>
                    <option value="item">Makes it</option>
                    <option value="flawed">Makes the Flawed version</option>
                    <option value="nothing">Makes nothing</option>
                  </select>
                  <LossSelect label="On a Mixed result" value={r.mixed.lose} onChange={(lose) => set({ mixed: { ...r.mixed!, lose } })} />
                  <label className="inline check small">
                    <input type="checkbox" checked={r.mixed.ahn} onChange={(e) => set({ mixed: { ...r.mixed!, ahn: e.target.checked } })} />
                    The Ahn is spent
                  </label>
                </>
              )}
            </div>
            <div className="recipe-band band-success">
              <strong>Success</strong>
              <label className="inline small">
                at
                <NumberInput label="Success at" value={r.need} min={1} max={40} onChange={(n) => set({ need: Math.max(1, Math.round(n)) })} />
                or more
              </label>
              <span className="small muted">Makes it; materials and Ahn are spent.</span>
            </div>
            {r.output.kind !== "repair" && (
              <div className="recipe-band band-mw">
                <label className="inline check">
                  <input type="checkbox" checked={r.masterworkFrom !== undefined} onChange={(e) => set({ masterworkFrom: e.target.checked ? r.need + 8 : undefined, masterwork: e.target.checked ? r.masterwork : undefined })} />
                  <strong>Masterwork</strong>
                </label>
                {r.masterworkFrom !== undefined && (
                  <>
                    <label className="inline small">
                      at
                      <NumberInput label="Masterwork at" value={r.masterworkFrom} min={r.need + 1} max={60} onChange={(n) => set({ masterworkFrom: Math.max(r.need + 1, Math.round(n)) })} />
                    </label>
                    {r.output.kind === "item" ? (
                      <>
                        <ItemSelect label="A Masterwork makes" value={r.masterwork?.itemId} library={others} none="The same item" onChange={(id, name) => set({ masterwork: { ...r.masterwork, itemId: id || undefined, itemName: id ? name : undefined } })} />
                        <label className="inline small">
                          plus
                          <NumberInput label="Extra made on a Masterwork" value={r.masterwork?.extra ?? 0} min={0} max={20} onChange={(n) => set({ masterwork: { ...r.masterwork, extra: Math.max(0, Math.round(n)) || undefined } })} />
                          more
                        </label>
                      </>
                    ) : (
                      <PassiveInput label="Masterwork Passive" passive={r.masterwork?.passive} onChange={(passive) => set({ masterwork: passive ? { passive } : undefined })} />
                    )}
                  </>
                )}
              </div>
            )}
            {r.output.kind !== "repair" && (
              <div className="recipe-band band-flawed">
                <strong>Flawed version</strong>
                {r.output.kind === "item" ? (
                  <ItemSelect label="The Flawed item" value={r.flawed?.itemId} library={others} none="None" onChange={(id, name) => set({ flawed: id ? { itemId: id, itemName: name } : undefined })} />
                ) : (
                  <PassiveInput label="Flawed Passive" passive={r.flawed?.passive} onChange={(passive) => set({ flawed: passive ? { passive } : undefined })} />
                )}
                <span className="small muted">{r.output.kind === "item" ? "Made instead of the item on a Flawed result." : "A Negative Passive the Flawed copy gets."}</span>
              </div>
            )}
          </fieldset>

          <div className="row wrap">
            <label className="inline check small">
              <input type="checkbox" checked={!!r.oneUse} onChange={(e) => set({ oneUse: e.target.checked || undefined })} />
              One use: the Schematic is used up when it makes something
            </label>
          </div>
          <input aria-label="Recipe note" placeholder="A note for the player (Needs a forge)" value={r.note ?? ""} onChange={(e) => set({ note: e.target.value || undefined })} />
          <div className="row">
            <button type="button" className="small danger" onClick={() => onChange({ ...item, recipe: undefined })}>
              Remove the recipe
            </button>
          </div>
        </>
      )}
    </section>
  );
}
