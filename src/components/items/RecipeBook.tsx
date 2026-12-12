// The GM's recipe book (Game setting "Crafting"): every Schematic in the item library on one list,
// who holds each one, and Give Schematic to hand one to a player. Players' sheets are read only while
// the book is open (one read per sheet), and giving writes that one sheet.
import { useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import type { Character, ItemTemplate } from "../../../shared/character.ts";
import { activeMaterials, outputName, recipeOf, statsLabel } from "../../../shared/crafting.ts";
import { addFromLibrary } from "../../../shared/ruleset.ts";
import { useCollection } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";

type Filter = "all" | "known" | "nobody";

export function RecipeBook({ gameId, items, onOpen }: { gameId: string; items: Record<string, ItemTemplate>; onOpen: (id: string) => void }) {
  const sheets = useCollection<Character>(`games/${gameId}/characters`);
  const [filter, setFilter] = useState<Filter>("all");
  const [message, setMessage] = useState("");
  const recipes = Object.entries(items)
    .flatMap(([id, t]) => {
      const r = recipeOf(t);
      return r ? [{ id, t, r }] : [];
    })
    .sort((a, b) => a.t.name.localeCompare(b.t.name));
  const holders = (id: string) =>
    Object.entries(sheets ?? {})
      .filter(([, c]) => (c.inventory?.items ?? []).some((i) => i.templateId === id))
      .map(([uid, c]) => ({ uid, name: c.name || "A player" }));
  const fragmentsOf = (id: string) => Object.values(items).filter((t) => t.fragmentOf === id).length;
  const known = recipes.filter((x) => holders(x.id).length > 0);
  const shown = filter === "known" ? known : filter === "nobody" ? recipes.filter((x) => !holders(x.id).length) : recipes;

  const give = async (uid: string, id: string) => {
    const c = sheets?.[uid];
    if (!c) return;
    const r = addFromLibrary(c.inventory, id, items[id]);
    if ("error" in r) return setMessage(`${c.name || "They"}: ${r.error}`);
    try {
      await updateDoc(doc(db, "games", gameId, "characters", uid), { "inventory.items": r.items, updatedAt: Date.now() });
      setMessage(`Gave ${items[id].name || "the Schematic"} to ${c.name || "them"}.`);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  return (
    <section className="recipe-book" aria-label="Recipe book">
      <div className="row wrap recipe-book-filters" role="group" aria-label="Show">
        {(
          [
            ["all", `All ${recipes.length}`],
            ["known", `Known by players ${known.length}`],
            ["nobody", `Known by nobody ${recipes.length - known.length}`],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" className={"chip" + (filter === k ? " active" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {label}
          </button>
        ))}
        {message && (
          <span className="muted small" role="status">
            {message}
          </span>
        )}
      </div>
      {recipes.length === 0 ? (
        <p className="muted">No Schematics yet. Open an item and use + Make it a Schematic.</p>
      ) : (
        <ul className="plain recipe-book-list">
          {shown.map(({ id, t, r }) => {
            const who = holders(id);
            const frags = fragmentsOf(id);
            const players = Object.entries(sheets ?? {}).filter(([uid]) => !who.some((w) => w.uid === uid));
            return (
              <li key={id} className="recipe-book-row">
                <button type="button" className="link recipe-book-name" onClick={() => onOpen(id)}>
                  <strong>{t.name || "Unnamed"}</strong>
                </button>
                <span className="small">
                  makes {outputName(r)} · {statsLabel(r)} {r.need} · {activeMaterials(r).length} material{activeMaterials(r).length === 1 ? "" : "s"}
                  {r.ahn ? ` · ${r.ahn} Ahn` : ""}
                </span>
                <span className="muted small">
                  {who.length ? `Known by ${who.map((w) => w.name).join(", ")}` : "Known by nobody yet"}
                  {frags ? ` · ${frags} fragment item${frags === 1 ? "" : "s"}` : ""}
                </span>
                {players.length > 0 && (
                  <select aria-label={`Give ${t.name || "Schematic"} to`} value="" onChange={(e) => e.target.value && void give(e.target.value, id)}>
                    <option value="">Give Schematic…</option>
                    {players.map(([uid, c]) => (
                      <option key={uid} value={uid}>
                        {c.name || "A player"}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
