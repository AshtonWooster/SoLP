// Combat teams on the GM screen (shared/teams.ts): the Teams tool in the rail (the teams, who's on
// them, and a "Who fights whom" grid), the team picker in a token's popup and the picked-tokens bar,
// and the small helpers the board and turn order use to show a character's team colour.
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { newId } from "../../shared/id.ts";
import { ENEMIES, PARTY, findTeam, foesOf, teamList, teamOf, teamsFight, TEAM_COLORS, TEAM_NAME_MAX, usesTeams, type Team } from "../../shared/teams.ts";
import type { TableAction, TableState, Token } from "../../shared/types.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";

type Act = (a: TableAction) => boolean;

/**
 * The colour a character's team shows on the board and in the turn order, if any. Nothing until the
 * GM sets up teams; on players' screens, only teams the GM shared (the rest never reach them).
 */
export function teamColor(table: Pick<TableState, "teams">, t: Pick<Token, "side" | "team">, gm: boolean): string | undefined {
  if (!usesTeams(table)) return undefined;
  const team = findTeam(table, teamOf(table, t));
  if (!team || (!gm && !team.shown)) return undefined;
  return team.color;
}

const members = (table: TableState, id: string) => Object.values(table.tokens).filter((t) => teamOf(table, t) === id && !(t.hidden && t.side !== "player"));

function Swatch({ color, size = 12 }: { color: string; size?: number }) {
  return <span className="team-swatch" style={{ background: color, width: size, height: size }} aria-hidden="true" />;
}

/** The Teams tool: every team, who's on it, sharing with players, and who fights whom. */
export function TeamsMenu({ table, act }: { table: TableState; act: Act }) {
  const teams = teamList(table);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const op = (o: Extract<TableAction, { type: "teams" }>["op"]) => act({ type: "teams", op: o });
  const add = () => {
    if (!name.trim()) return;
    if (op({ op: "add", id: newId(), name })) setName("");
  };
  return (
    <div className="teams-menu">
      <p className="muted small">
        Put characters on teams from their token popup, or pick several and use the bar. The autopilot, guarding, reviving and effects that say "my allies" all follow the
        teams. A new team fights everyone until you make peace.
      </p>
      <ul className="team-list">
        {teams.map((t) => {
          const who = members(table, t.id);
          const builtIn = t.id === PARTY || t.id === ENEMIES;
          return (
            <li key={t.id} className="team-row" style={{ "--team": t.color } as React.CSSProperties}>
              <TeamColor team={t} onPick={(color) => op({ op: "color", id: t.id, color })} />
              {editing === t.id ? (
                <input
                  autoFocus
                  aria-label="Team name"
                  defaultValue={t.name}
                  maxLength={TEAM_NAME_MAX}
                  onBlur={(e) => (e.target.value.trim() && e.target.value !== t.name && op({ op: "rename", id: t.id, name: e.target.value }), setEditing(null))}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                />
              ) : (
                <button type="button" className="link team-name" title="Rename" onClick={() => setEditing(t.id)}>
                  {t.name}
                </button>
              )}
              <span className="muted small team-count">{t.id === PARTY ? "players" : `${who.length}`}</span>
              <span className="team-members" aria-label={who.map((m) => m.name).join(", ")}>
                {who.slice(0, 6).map((m) => (
                  <i key={m.id} style={{ background: m.color }} title={m.name}>
                    {(m.name.trim() || "?")[0].toUpperCase()}
                  </i>
                ))}
                {who.length > 6 && <span className="muted small">+{who.length - 6}</span>}
              </span>
              <button
                type="button"
                className={"icon team-share" + (t.shown ? " on" : "")}
                aria-pressed={!!t.shown}
                aria-label={t.shown ? `Players see ${t.name}` : `Players don't see ${t.name}`}
                title={t.shown ? "Players see this team's name and colour. Click to hide it." : "Hidden from players. Click to share this team's name and colour with them."}
                onClick={() => op({ op: "share", id: t.id, shown: !t.shown })}
              >
                {t.shown ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
              </button>
              {!builtIn && (
                <ConfirmButton className="icon" aria-label={`Remove ${t.name}`} confirmLabel="Remove?" onConfirm={() => op({ op: "remove", id: t.id })}>
                  <Trash2 aria-hidden="true" />
                </ConfirmButton>
              )}
            </li>
          );
        })}
      </ul>
      <div className="row team-add">
        <input aria-label="New team's name" placeholder="New team, e.g. City Watch" value={name} maxLength={TEAM_NAME_MAX} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button type="button" className="small" disabled={!name.trim()} onClick={add}>
          <Plus aria-hidden="true" /> Add team
        </button>
      </div>
      <h4 className="small">Who fights whom</h4>
      <FightGrid table={table} teams={teams} onToggle={(a, b, fight) => op({ op: "fight", a, b, fight })} />
      <p className="muted small">Click a square to switch it. Both directions change together. Characters on the same team are always allies.</p>
    </div>
  );
}

function TeamColor({ team, onPick }: { team: Team; onPick: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  const colors = [...new Set(["#5f9fd9", "#c8483d", ...TEAM_COLORS])];
  return (
    <span className="team-color">
      <button type="button" className="team-color-btn" aria-label={`${team.name}'s colour`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Swatch color={team.color} size={14} />
      </button>
      {open && (
        <span className="team-color-pick" role="group" aria-label="Pick a colour">
          {colors.map((c) => (
            <button key={c} type="button" aria-label={c} className={c === team.color ? "on" : ""} onClick={() => (onPick(c), setOpen(false))}>
              <Swatch color={c} size={16} />
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function FightGrid({ table, teams, onToggle }: { table: TableState; teams: Team[]; onToggle: (a: string, b: string, fight: boolean) => void }) {
  return (
    <div className="fight-grid" style={{ gridTemplateColumns: `minmax(90px, auto) repeat(${teams.length}, minmax(54px, 1fr))` }} role="table" aria-label="Who fights whom">
      <span role="columnheader" />
      {teams.map((t) => (
        <span key={t.id} role="columnheader" className="fight-head" title={t.name}>
          <Swatch color={t.color} /> <span>{t.name}</span>
        </span>
      ))}
      {teams.map((a) => (
        <div key={a.id} role="row" className="fight-row">
          <span role="rowheader" className="fight-head row-head">
            <Swatch color={a.color} /> <span>{a.name}</span>
          </span>
          {teams.map((b) => {
            if (a.id === b.id) return <span key={b.id} role="cell" className="fight-cell self" aria-label={`${a.name} itself`} />;
            const fight = teamsFight(table, a.id, b.id);
            return (
              <button
                key={b.id}
                type="button"
                role="cell"
                className={"fight-cell " + (fight ? "fights" : "peace")}
                aria-label={`${a.name} and ${b.name}: ${fight ? "fight" : "at peace"}. Click to switch.`}
                onClick={() => onToggle(a.id, b.id, !fight)}
              >
                {fight ? "Fights" : "Peace"}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The team picker for one character (its token popup) or several (the picked-tokens bar). */
export function TeamPicker({ table, tokens, act, label = "Team" }: { table: TableState; tokens: Token[]; act: Act; label?: string }) {
  const teams = teamList(table);
  const current = new Set(tokens.map((t) => teamOf(table, t)));
  const value = current.size === 1 ? [...current][0] : "";
  const set = (team: string) => {
    if (tokens.length === 1) act({ type: "setTeam", tokenId: tokens[0].id, team });
    else act({ type: "groupAct", tokenIds: tokens.map((t) => t.id), op: { kind: "team", team } });
  };
  const one = tokens.length === 1 ? tokens[0] : undefined;
  const fights = one && value ? foesOf(table, value).map((id) => findTeam(table, id)?.name ?? id) : [];
  return (
    <div className="team-picker">
      <label className="row">
        <span className="muted small">{label}</span>
        <span className="team-picker-select" style={{ "--team": findTeam(table, value)?.color ?? "transparent" } as React.CSSProperties}>
          <select value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
            {!value && <option value="">Mixed</option>}
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </span>
      </label>
      {one && usesTeams(table) && (
        <p className="muted small team-picker-note">{fights.length ? `Fights ${listText(fights)}.` : "At peace with everyone."}</p>
      )}
    </div>
  );
}

const listText = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** A small chip with a team's name and colour (players see only shared teams). */
export function TeamChip({ team, withYou }: { team: Team; withYou?: boolean }) {
  return (
    <span className="team-chip" style={{ "--team": team.color } as React.CSSProperties}>
      <Swatch color={team.color} size={9} />
      {team.name}
      {withYou ? " · with you" : ""}
    </span>
  );
}

/** Whether a team is on the party's side (at peace with the Party). */
export const withParty = (table: Pick<TableState, "teams">, team: string) => team === PARTY || !teamsFight(table, PARTY, team);
