// A listing's contents. For a set of effects published since 13 December, each line carries its kind,
// build tags and statuses (shared/workshop.ts ContentLine), so a big set can be read by build: tap a
// tag or a status to see only those. Older listings show names only, as before.
import { useState } from "react";
import { EFFECT_KINDS } from "../../../shared/effects.ts";
import { PACKAGE_KINDS } from "../../../shared/packages.ts";
import type { ContentLine, Listing } from "../../../shared/workshop.ts";

export function WhatsInside({ lines, builds }: { lines: ContentLine[]; builds?: Listing["builds"] }) {
  const [tag, setTag] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const effects = lines.filter((l) => l.kind === "effects");
  const rich = effects.some((l) => l.ek);
  const statusCounts = new Map<string, number>();
  for (const l of effects) for (const s of l.st ?? []) statusCounts.set(s, (statusCounts.get(s) ?? 0) + 1);
  const statuses = [...statusCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = effects.filter((l) => (!tag || l.tags?.some((t) => t.toLowerCase() === tag.toLowerCase())) && (!status || l.st?.includes(status)));
  return (
    <section className="stack whats-inside">
      <h3>What's inside</h3>
      {rich && (builds?.length || statuses.length) ? (
        <div className="stack small">
          {builds && builds.length > 0 && (
            <div className="row wrap" role="group" aria-label="Builds">
              <span className="muted">Builds:</span>
              {builds.map((b) => (
                <button key={b.tag} type="button" className={"chip" + (tag === b.tag ? " active" : "")} aria-pressed={tag === b.tag} onClick={() => setTag(tag === b.tag ? null : b.tag)}>
                  #{b.tag} <span className="muted">{b.n}</span>
                </button>
              ))}
            </div>
          )}
          {statuses.length > 0 && (
            <div className="row wrap" role="group" aria-label="Status effects">
              <span className="muted">Statuses:</span>
              {statuses.slice(0, 16).map(([s, n]) => (
                <button key={s} type="button" className={"chip" + (status === s ? " active" : "")} aria-pressed={status === s} onClick={() => setStatus(status === s ? null : s)}>
                  {s} <span className="muted">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
      <ul className="plain small">
        {PACKAGE_KINDS.map(({ key, one, many }) => {
          if (key === "effects" && rich) {
            return EFFECT_KINDS.map((k) => {
              const of = shown.filter((l) => (l.ek ?? "status") === k.value);
              if (!of.length) return null;
              return (
                <li key={k.value} className="inside-kind">
                  <span className="muted">{of.length === 1 ? k.label : k.plural}:</span>{" "}
                  {of.map((l, i) => (
                    <span key={i} className="inside-line">
                      {l.name}
                      {l.tags?.length ? <span className="build-tag"> {l.tags.map((t) => `#${t}`).join(" ")}</span> : null}
                      {l.st?.length ? <span className="muted"> ({l.st.join(", ")})</span> : null}
                      {i < of.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </li>
              );
            });
          }
          const names = lines.filter((c) => c.kind === key).map((c) => c.name);
          return names.length ? (
            <li key={key}>
              <span className="muted">{names.length === 1 ? one : many}:</span> {names.join(", ")}
            </li>
          ) : null;
        })}
      </ul>
      {(tag || status) && (
        <p className="small">
          Showing {shown.length} of {effects.length} effects.{" "}
          <button type="button" className="link" onClick={() => (setTag(null), setStatus(null))}>
            Show all
          </button>
        </p>
      )}
    </section>
  );
}
