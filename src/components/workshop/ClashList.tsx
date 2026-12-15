// What an import does with what the game has already (shared/packages.ts matchPackage): things it
// reuses, and a choice for each clash. Used by the Workshop's "Add to a game" and the Packages import.
import { PACKAGE_KINDS, type ClashChoice } from "../../../shared/packages.ts";

const CHOICES: { key: ClashChoice; label: string }[] = [
  { key: "both", label: "Keep both" },
  { key: "replace", label: "Replace" },
  { key: "skip", label: "Skip" },
];
/** For a newer or edited copy of something the game has from the Workshop already. */
const UPDATE_CHOICES: { key: ClashChoice; label: string }[] = [
  { key: "skip", label: "Use yours" },
  { key: "replace", label: "Update" },
  { key: "both", label: "Keep both" },
];

export interface ClashRow {
  kind: string;
  id: string;
  name: string;
  reason?: "update";
  suggest?: ClashChoice;
}

/** "3 already in your game, used instead of a copy", opening to their names. */
export function ReusedLine({ reused }: { reused: { name: string }[] }) {
  if (!reused.length) return null;
  return (
    <details className="small workshop-reused">
      <summary>{reused.length} already in your game, used instead of a copy</summary>
      <span className="muted">{reused.map((r) => r.name).join(", ")}</span>
    </details>
  );
}

export function ClashList({ clashes, choices, onChoose }: { clashes: ClashRow[]; choices: Record<string, ClashChoice>; onChoose: (id: string, choice: ClashChoice) => void }) {
  if (!clashes.length) return null;
  const updates = clashes.some((c) => c.reason === "update");
  const names = clashes.some((c) => c.reason !== "update");
  return (
    <>
      <p className="muted small">
        {names && "Same name as something in the game: Keep both adds the new one alongside; Replace writes over yours; Skip uses yours."}
        {names && updates && " "}
        {updates && "Changed since it was added: Use yours keeps your copy; Update writes the new one over it, everywhere it's used."}
      </p>
      <ul className="plain clash-list">
        {clashes.map((c) => {
          const pick = choices[c.id] ?? c.suggest ?? "both";
          return (
            <li key={c.id} className="clash-row">
              <span>
                <strong>{c.name}</strong>{" "}
                <span className="muted small">
                  {PACKAGE_KINDS.find((k) => k.key === c.kind)?.one}
                  {c.reason === "update" ? " · changed since it was added" : ""}
                </span>
              </span>
              <span className="clash-seg" role="group" aria-label={`What to do with ${c.name}`}>
                {(c.reason === "update" ? UPDATE_CHOICES : CHOICES).map((ch) => (
                  <button key={ch.key} type="button" className={pick === ch.key ? "on" : ""} aria-pressed={pick === ch.key} onClick={() => onChoose(c.id, ch.key)}>
                    {ch.label}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
