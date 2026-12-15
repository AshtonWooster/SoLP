import type { Character } from "../../shared/character.ts";
import { stackLabel, stackPassives } from "../../shared/passiveStacks.ts";
import { printDeck } from "../../shared/printSheet.ts";
import { maxResources, PRIMARY_STATS, secondaryStatsFor } from "../../shared/ruleset.ts";
import type { StatFormulas } from "../../shared/formulas.ts";

/**
 * The character sheet on paper (usability 10b): hidden on screen, it's the only thing printed from
 * the character page. Black on white in every theme, laid out for A4 and Letter.
 */
export function PrintSheet({ c, owner, gameName, formulas }: { c: Character; owner: string; gameName: string; formulas: StatFormulas }) {
  const max = maxResources(c, formulas);
  const deck = printDeck(c);
  const d = c.details;
  const items = [...c.inventory.items, ...(c.inventory.trinket ? [c.inventory.trinket] : [])];
  return (
    <article className="print-sheet" aria-hidden="true">
      <header>
        {c.portrait && <img src={c.portrait} alt="" />}
        <div>
          <h1>{c.name.trim() || "Unnamed character"}</h1>
          <p>
            Rank {c.rank} · Played by {owner} · {gameName}
          </p>
          <p>
            {[d.occupation, d.age && `Age ${d.age}`, d.height, d.birthplace && `From ${d.birthplace}`, d.residence && `Lives in ${d.residence}`].filter(Boolean).join(" · ")}
          </p>
        </div>
      </header>

      <section className="ps-row">
        <div>
          <h2>Resources</h2>
          <table>
            <tbody>
              <tr><th>Health</th><td>{max.maxHp}</td></tr>
              <tr><th>Stagger Resist</th><td>{max.maxStagger}</td></tr>
              <tr><th>Sanity</th><td>{max.maxSanity}</td></tr>
              <tr><th>Light</th><td>{max.maxLight}</td></tr>
              <tr><th>Ahn</th><td>{c.ahn}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <h2>Stats</h2>
          <table>
            <tbody>
              {PRIMARY_STATS.map((s) => <tr key={s.key}><th>{s.label}</th><td>{c.primary[s.key]}</td></tr>)}
              {secondaryStatsFor(c.secondary).map((s) => <tr key={s.key}><th>{s.label}</th><td>{c.secondary[s.key] ?? 0}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>

      {(c.augment.name || c.augment.passives.length > 0) && (
        <section>
          <h2>Augment{c.augment.name && `: ${c.augment.name}`}</h2>
          {c.augment.description && <p>{c.augment.description}</p>}
          <ul>{stackPassives(c.augment.passives).map(({ passive: p, count }) => <li key={p.id}><strong>{p.name}</strong>{count > 1 && ` ${stackLabel(count)}`} (cost {p.cost}): {p.description}</li>)}</ul>
        </section>
      )}

      {c.proficiencies.length > 0 && (
        <section>
          <h2>Proficiencies</h2>
          <ul>{c.proficiencies.map((p) => <li key={p.id}><strong>{p.name}</strong>{p.description && `: ${p.description}`}</li>)}</ul>
        </section>
      )}

      <section>
        <h2>Equipment</h2>
        {[...c.weapons, ...(c.armor ? [c.armor] : [])].map((eq) => (
          <div key={eq.id} className="ps-gear">
            <h3>{eq.name || "Unnamed"}</h3>
            {eq.description && <p>{eq.description}</p>}
            {eq.passives.length > 0 && <ul>{stackPassives(eq.passives).map(({ passive: p, count }) => <li key={p.id}><strong>{p.name}</strong>{count > 1 && ` ${stackLabel(count)}`} (cost {p.cost}): {p.description}</li>)}</ul>}
          </div>
        ))}
        {!c.weapons.length && !c.armor && <p>None yet.</p>}
      </section>

      <section>
        <h2>Combat Deck</h2>
        {deck.length ? (
          <table className="ps-deck">
            <thead><tr><th>×</th><th>Page</th><th>Cost</th><th>Dice</th></tr></thead>
            <tbody>{deck.map((r, i) => <tr key={i}><td>{r.copies}</td><td>{r.name}</td><td>{r.cost}</td><td>{r.dice}</td></tr>)}</tbody>
          </table>
        ) : (
          <p>Not built yet.</p>
        )}
      </section>

      <section>
        <h2>Inventory</h2>
        {items.length ? <ul>{items.map((i) => <li key={i.id}>{i.count > 1 ? `${i.count}× ` : ""}<strong>{i.name}</strong>{i.description && `: ${i.description}`}</li>)}</ul> : <p>Empty.</p>}
      </section>

      {(d.appearance || d.personality || d.relationships) && (
        <section>
          <h2>Who they are</h2>
          {d.appearance && <p><strong>Appearance.</strong> {d.appearance}</p>}
          {d.personality && <p><strong>Personality.</strong> {d.personality}</p>}
          {d.relationships && <p><strong>Relationships.</strong> {d.relationships}</p>}
        </section>
      )}
    </article>
  );
}
