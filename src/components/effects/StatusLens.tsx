// The status lens: tap a status anywhere (a chip on a Passive, a filter, the Passives panel) and see
// everything in the game's library that gives it, pays it off or guards against it, with a tick on
// what this character already has. It only shows what's there; it never picks for the player.
// Entries the GM hid show at the bottom of each column as "Hidden by GM", without a name or words.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import type { Character } from "../../../shared/character.ts";
import { EFFECT_KINDS, type EffectDef, type EffectKind } from "../../../shared/effects.ts";
import { STATUS_ROLES, teaserRoles, type Facets, type StatusRole } from "../../../shared/facets.ts";
import { heldEffectIds } from "../../../shared/mattersNow.ts";
import { Overlay } from "../player/Overlay.tsx";
import { effectText } from "./EffectBuilder.tsx";
import { StatusLensContext, useFacets, useTeasers } from "./Facets.tsx";
import { useLibrary } from "./library.tsx";
import { LibraryStatusIcon } from "./StatusIcons.tsx";

type Show = "all" | EffectKind | "page";

interface LensRow {
  key: string;
  name: string;
  kind: string;
  text: string;
  have: boolean;
  guessed?: boolean;
  onOpen?: () => void;
}

/**
 * Gives every status chip inside it a lens to open. `library`, `gameId` and `isGm` default to the
 * effect library context; `character` ticks what they have and lists their own Pages; `onOpenEntry`
 * (the Effects page) opens an entry from the lens.
 */
export function StatusLensProvider({
  children,
  library: given,
  gameId: givenGame,
  isGm: givenGm,
  character,
  onOpenEntry,
}: {
  children: ReactNode;
  library?: Record<string, EffectDef>;
  gameId?: string;
  isGm?: boolean;
  character?: Pick<Character, "augment" | "weapons" | "armor" | "proficiencies" | "inventory">;
  onOpenEntry?: (id: string) => void;
}) {
  const lib = useLibrary();
  const library = given ?? lib?.library;
  const gameId = givenGame ?? lib?.gameId ?? "";
  const isGm = givenGm ?? lib?.isGm ?? false;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <StatusLensContext.Provider value={library ? setOpen : null}>
      {children}
      {open && library?.[open] && (
        <StatusLens
          statusId={open}
          library={library}
          gameId={gameId}
          isGm={isGm}
          character={character}
          onOpenEntry={onOpenEntry ? (id) => (setOpen(null), onOpenEntry(id)) : undefined}
          onClose={() => setOpen(null)}
        />
      )}
    </StatusLensContext.Provider>
  );
}

const kindLabel = (d: EffectDef) => (d.kind === "passive" ? `${d.slot ? d.slot[0].toUpperCase() + d.slot.slice(1) + " " : ""}Passive` : EFFECT_KINDS.find((k) => k.value === d.kind)!.label);

export function StatusLens({
  statusId,
  library,
  gameId,
  isGm,
  character,
  onOpenEntry,
  onClose,
}: {
  statusId: string;
  library: Record<string, EffectDef>;
  gameId: string;
  isGm: boolean;
  character?: Pick<Character, "augment" | "weapons" | "armor" | "proficiencies" | "inventory">;
  onOpenEntry?: (id: string) => void;
  onClose: () => void;
}) {
  const status = library[statusId];
  const facets = useFacets(library);
  const teasers = useTeasers(gameId, !isGm);
  const [show, setShow] = useState<Show>("all");
  const [hideHave, setHideHave] = useState(false);
  const held = useMemo(() => (character ? heldEffectIds(character) : new Set<string>()), [character]);

  // Every row by role: library entries, then the character's own Pages.
  const byRole = useMemo(() => {
    const out: Record<StatusRole, LensRow[]> = { gives: [], paysOff: [], guards: [] };
    for (const [id, d] of Object.entries(library)) {
      if (d.kind === "status" || d.pending) continue;
      if (show !== "all" && show !== d.kind) continue;
      const s = facets[id]?.statuses[statusId];
      if (!s) continue;
      for (const r of s.roles)
        out[r].push({ key: id, name: d.name || "Unnamed", kind: kindLabel(d), text: d.rules.length ? effectText(d, library) : d.note || "", have: held.has(id), guessed: s.guessed, onOpen: onOpenEntry ? () => onOpenEntry(id) : undefined });
    }
    if (character && (show === "all" || show === "page")) {
      for (const w of character.weapons ?? [])
        for (const page of w.pages ?? []) {
          const ids = [...(page.effectIds ?? []), ...(page.dice ?? []).flatMap((d) => d.effectIds ?? [])];
          const roles = new Set<StatusRole>(ids.flatMap((id) => (facets[id] as Facets | undefined)?.statuses[statusId]?.roles ?? []));
          for (const r of roles) out[r].push({ key: `page:${page.id}`, name: page.name || "Unnamed Page", kind: `Page · ${w.name || "Weapon"}`, text: page.effect ?? "", have: true });
        }
    }
    for (const r of Object.keys(out) as StatusRole[]) out[r].sort((a, b) => Number(b.have) - Number(a.have) || a.name.localeCompare(b.name));
    return out;
  }, [library, facets, statusId, show, held, character, onOpenEntry]);

  if (!status) return null;
  const haveCount = new Set(Object.values(byRole).flatMap((rows) => rows.filter((r) => r.have).map((r) => r.key))).size;
  const teased = (r: StatusRole) => teasers.filter((t) => (show === "all" || show === t.k) && teaserRoles(t, statusId).includes(r));
  const shows: { value: Show; label: string }[] = [
    { value: "all", label: "Everything" },
    { value: "passive", label: "Passives" },
    { value: "proficiency", label: "Proficiencies" },
    { value: "die", label: "Dice effects" },
    ...(character ? [{ value: "page" as Show, label: "My Pages" }] : []),
  ];
  return (
    <Overlay title={status.name} onClose={onClose} className="status-lens">
      <div className="lens-head">
        <LibraryStatusIcon id={statusId} def={status} size={52} />
        <div>
          <span className="lbl">Status effect</span>
          <p className="lens-what">{effectText(status, library) || status.note || "No rules yet: your GM runs it."}</p>
        </div>
        <Link className="small" to={`/games/${gameId}/effects?kind=status&open=${statusId}`} onClick={onClose}>
          Open in Effects
        </Link>
      </div>
      <div className="lens-bar">
        <span className="seg" role="group" aria-label="Show">
          {shows.map((s) => (
            <button key={s.value} type="button" className={show === s.value ? "on" : ""} aria-pressed={show === s.value} onClick={() => setShow(s.value)}>
              {s.label}
            </button>
          ))}
        </span>
        {character && (
          <label className="small row">
            <input type="checkbox" checked={hideHave} onChange={(e) => setHideHave(e.target.checked)} /> Hide what I have
          </label>
        )}
        {character && haveCount > 0 && (
          <span className="ok-text small">
            <Check aria-hidden="true" /> You have {haveCount} of these
          </span>
        )}
      </div>
      <div className="lens-cols">
        {STATUS_ROLES.map((role) => {
          const rows = byRole[role.value].filter((r) => !hideHave || !r.have);
          const hidden = teased(role.value);
          return (
            <section key={role.value} className="lens-col" aria-label={`${role.label} ${status.name}`}>
              <h3>
                {role.label} {status.name} <span className="muted small">{rows.length + hidden.length}</span>
              </h3>
              <p className="muted small">{role.hint}</p>
              <ul className="plain">
                {rows.map((r) => (
                  <li key={r.key + role.value} className={"lens-row" + (r.have ? " have" : "")}>
                    <span className="lens-tick" aria-label={r.have ? "You have this" : undefined}>
                      {r.have ? <Check aria-hidden="true" /> : null}
                    </span>
                    <span className="lens-main">
                      {r.onOpen ? (
                        <button type="button" className="link lens-name" onClick={r.onOpen}>
                          {r.name}
                        </button>
                      ) : (
                        <strong className="lens-name">{r.name}</strong>
                      )}{" "}
                      <span className="muted small">· {r.kind}</span>
                      {r.guessed && <span className="muted small" title="Read from its words: it has no rules"> · from its words</span>}
                      {r.text && <span className="lens-text small">{r.text}</span>}
                    </span>
                  </li>
                ))}
                {hidden.map((t, i) => (
                  <li key={`t${i}`} className="lens-row teaser" aria-label="Hidden by your GM">
                    <span className="lens-tick" />
                    <span className="lens-main">
                      <span className="lens-name muted">Hidden by GM</span>{" "}
                      <span className="muted small">· {t.slot ? `${t.slot[0].toUpperCase()}${t.slot.slice(1)} Passive` : EFFECT_KINDS.find((k) => k.value === t.k)!.label}</span>
                    </span>
                  </li>
                ))}
                {rows.length + hidden.length === 0 && <li className="muted small">Nothing yet.</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </Overlay>
  );
}
