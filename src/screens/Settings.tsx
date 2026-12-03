import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { deleteField, doc, setDoc, updateDoc } from "firebase/firestore";
import type { Character } from "../../shared/character.ts";
import { deleteNameMatches } from "../../shared/deleteGame.ts";
import { inviteLink } from "../../shared/invites.ts";
import { blankCharacter, characterChecks, maxResources, RANKS } from "../../shared/ruleset.ts";
import {
  DEFAULT_STAT_FORMULAS,
  formulaError,
  formulaRank,
  gameStatFormulas,
  LEGACY_STAT_FORMULAS,
  STAT_FORMULA_FIELDS,
  type StatFormulas,
} from "../../shared/formulas.ts";
import { pendingCount } from "../../shared/permissions.ts";
import { type GameDoc, type GmMeta, weaponPropertiesOn } from "../../shared/types.ts";
import {
  groupSummary,
  matchingPreset,
  presetPatch,
  SETTINGS_PRESETS,
  SETTINGS_TABS,
  settingsTabOf,
  type SettingsPreset,
  type SettingsTab,
  type SwitchGroup,
  type SwitchKey,
  SWITCH_GROUPS,
  switchOn,
  switchShown,
} from "../../shared/gameSettings.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { CopyButton } from "../components/CopyButton.tsx";
import { ImageUpload } from "../components/ImageUpload.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { db, deleteGameFn, friendlyError, handOverFn, newInviteCodeFn, removePlayerFn, setRoleFn } from "../firebase.ts";
import { coGms, isGameGm } from "../../shared/gms.ts";
import { toast } from "../components/feedback/toastStore.ts";
import { StableLabel } from "../components/StableLabel.tsx";
import { setScheduleShown } from "../components/sessions/Sessions.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";

/** One player: their character at a glance, a link to the sheet, and Kick. */
function PlayerCard({ gameId, uid, displayName, character, formulas, weaponProperties, onKick, owner }: { gameId: string; uid: string; displayName: string; character?: Character; formulas: StatFormulas; weaponProperties: boolean; onKick: () => void; owner?: { onCoGm: () => void; onHandOver: () => void } }) {
  const c = character ? { ...blankCharacter(uid, displayName), ...character } : undefined;
  const todo = c ? characterChecks(c, { weaponProperties }).filter((ch) => !ch.ok).length : 0;
  const waiting = pendingCount(c);
  return (
    <li className="settings-player">
      <span className="npc-portrait">{c?.portrait ? <img src={c.portrait} alt="" /> : <span>{(c?.name.trim() || displayName || "?")[0].toUpperCase()}</span>}</span>
      <div className="settings-player-text">
        <strong>{c ? c.name || "Unnamed character" : "No character yet"}</strong>
        <span className="muted small">
          Played by {displayName}
          {c && ` · Rank ${c.rank} · ${maxResources(c, formulas).maxHp} HP · ${todo ? `${todo} left to finish` : "ready"}`}
        </span>
        {waiting > 0 && (
          <Link className="chip warn" to={`/games/${gameId}/characters/${uid}`}>
            {waiting} change{waiting === 1 ? "" : "s"} waiting for your approval
          </Link>
        )}
      </div>
      <div className="row wrap settings-player-actions">
        {c && (
          <Link className="button-like" to={`/games/${gameId}/characters/${uid}`}>
            Open sheet
          </Link>
        )}
        {owner && (
          <>
            <ConfirmButton confirmLabel="Make GM?" confirmHint={`${displayName} runs the game with you. You stay the owner.`} ms={4000} aria-label={`Make ${displayName} a co-GM`} onConfirm={owner.onCoGm}>
              Make co-GM
            </ConfirmButton>
            <ConfirmButton confirmLabel="Hand over?" confirmHint={`${displayName} becomes the owner. You stay on as a player.`} ms={4000} aria-label={`Hand the game to ${displayName}`} onConfirm={owner.onHandOver}>
              Hand over
            </ConfirmButton>
          </>
        )}
        <ConfirmButton className="danger" confirmLabel="Kick?" confirmHint={`Removes ${displayName} and deletes their sheet`} ms={3000} aria-label={`Kick ${displayName}`} onConfirm={onKick}>
          Kick
        </ConfirmButton>
      </div>
    </li>
  );
}

/** The game's name and image: the name titles the game everywhere, the image shows on its page and its box on the front page. */
function GameSection({ gameId, game }: { gameId: string; game: GameDoc }) {
  const [draft, setDraft] = useState(game.name);
  // The name's note shows beside Save name, so it doesn't push the page down; the image's shows under it.
  const [note, setNote] = useState<{ at: "name" | "image"; text: string } | null>(null);
  // Follow a rename from elsewhere unless the GM is typing a new name here.
  const [lastName, setLastName] = useState(game.name);
  if (game.name !== lastName) {
    if (draft === lastName) setDraft(game.name);
    setLastName(game.name);
  }
  const next = draft.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!next || next === game.name) return;
    try {
      await updateDoc(doc(db, "games", gameId), { name: next });
      setDraft(next);
      setNote({ at: "name", text: "Name saved." });
    } catch (err) {
      setNote({ at: "name", text: friendlyError(err) });
    }
  };
  const setImage = async (url: string | undefined) => {
    try {
      await updateDoc(doc(db, "games", gameId), { image: url ?? deleteField() });
      setNote({ at: "image", text: url ? "Image saved. It shows on the game's page and on everyone's front page." : "Image removed." });
    } catch (err) {
      setNote({ at: "image", text: friendlyError(err) });
    }
  };
  return (
    <section className="panel settings-section" aria-label="Game">
      <h2>Game</h2>
      <form className="row wrap game-name-form" onSubmit={save}>
        <label className="field">
          <span>Name</span>
          <input aria-label="Game name" value={draft} maxLength={60} required onChange={(e) => (setDraft(e.target.value), setNote(null))} />
        </label>
        <button type="submit" disabled={!next || next === game.name}>
          Save name
        </button>
        {note?.at === "name" && (
          <span className="muted small inline-note" role="status">
            {note.text}
          </span>
        )}
      </form>
      <div className="field">
        <span>Image</span>
        <span className="muted small">Shown at the top of the game's page and behind its box on everyone's front page.</span>
        <ImageUpload folder={`games/${gameId}/assets/cover`} kind="gameCover" shape="cover" label="Game image" value={game.image} onChange={setImage} />
      </div>
      {note?.at === "image" && (
        <p className="muted settings-note" role="status">
          {note.text}
        </p>
      )}
    </section>
  );
}

/** A labelled on/off switch, with a one-line hint and the whole story behind "More". */
function Toggle({ label, hint, more, nested, on, onChange }: { label: string; hint: string; more?: string; nested?: boolean; on: boolean; onChange: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={nested ? "toggle-item nested" : "toggle-item"}>
      <label className="toggle-row">
        <span>
          <strong>{label}</strong>
          <span className="muted small">
            {hint}
            {more && (
              <>
                {" "}
                <button type="button" className="link small toggle-more" aria-expanded={open} onClick={(e) => (e.preventDefault(), setOpen(!open))}>
                  {open ? "Less" : "More"}
                </button>
              </>
            )}
          </span>
          {open && <span className="muted small toggle-more-text">{more}</span>}
        </span>
        <input type="checkbox" role="switch" className="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} />
      </label>
    </div>
  );
}

const sameFormulas = (a: StatFormulas, b: StatFormulas) => STAT_FORMULA_FIELDS.every(({ key }) => a[key].trim() === b[key].trim());

/** Lays sections out in two fixed columns (alternating), one on narrow screens. */
function SettingsColumns({ children }: { children: React.ReactNode[] }) {
  return (
    <div className="settings-cols">
      <div className="settings-col">{children.filter((_, i) => i % 2 === 0)}</div>
      <div className="settings-col">{children.filter((_, i) => i % 2 === 1)}</div>
    </div>
  );
}

/** The GM edits how Rank and Stats set max Health, Stagger Resist, Sanity and Light, with a preview by Rank. */
function StatFormulasSection({ game, note, onSave }: { game: GameDoc; note: string; onSave: (f: StatFormulas) => Promise<void> }) {
  const saved = gameStatFormulas(game);
  const [draft, setDraft] = useState<StatFormulas>(saved);
  const [stat, setStat] = useState(0);
  // Follow saves from elsewhere while nothing here is being edited.
  const savedKey = JSON.stringify(saved);
  const [lastSaved, setLastSaved] = useState(savedKey);
  if (savedKey !== lastSaved) {
    if (sameFormulas(draft, JSON.parse(lastSaved) as StatFormulas)) setDraft(saved);
    setLastSaved(savedKey);
  }
  const errors = Object.fromEntries(STAT_FORMULA_FIELDS.map(({ key }) => [key, formulaError(draft[key])]));
  const valid = STAT_FORMULA_FIELDS.every(({ key }) => !errors[key]);
  const dirty = !sameFormulas(draft, saved);
  const legacy = !game.settings?.statFormulas;
  const isDefault = sameFormulas(draft, DEFAULT_STAT_FORMULAS);
  // Formulas change every character at once, so they wait for Save; leaving with edits asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const primary = { fortitude: stat, prudence: stat, justice: stat, temperance: stat };
  return (
    <details className="panel settings-section settings-group" aria-label="Stat formulas">
      <summary>
        <h2>Stat formulas</h2>
        <span className="muted small settings-group-count">{legacy ? "From before formulas" : isDefault ? "Standard" : "Your own"}</span>
      </summary>
      <p className="muted small">
        How Rank and Stats set every character's max Health, Stagger Resist, Sanity and Light. Ranks count down, so in a formula <strong>Rank</strong> counts up:
        Rank 9 is 1, Rank 8 is 2, down to Rank 1 as 9. You can also use Fortitude, Prudence, Justice and Temperance, + − × ÷ and brackets, and floor(), ceil(),
        round(), min() and max(). Results are rounded down. Characters you set numbers for by hand keep them.
      </p>
      {legacy && (
        <p className="chip warn formula-legacy">
          This game is older than stat formulas, so it uses its original numbers (shown below). Use the standard formulas to switch to the new ones.
        </p>
      )}
      <div className="formula-fields">
        {STAT_FORMULA_FIELDS.map(({ key, label }) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input
              aria-label={`${label} formula`}
              className={errors[key] ? "invalid" : undefined}
              value={draft[key]}
              spellCheck={false}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
            {errors[key] ? <span className="error small">{errors[key]}</span> : <span className="muted small">Default: {DEFAULT_STAT_FORMULAS[key]}</span>}
          </label>
        ))}
      </div>
      <div className="formula-preview">
        <div className="row-between wrap">
          <strong className="small">Preview</strong>
          <label className="muted small formula-stat">
            Each Stat at{" "}
            <input type="number" min={0} max={20} aria-label="Preview Stat value" value={stat} onChange={(e) => setStat(Math.max(0, Math.min(20, Math.round(Number(e.target.value) || 0))))} />
          </label>
        </div>
        <div className="formula-table-wrap">
          <table className="formula-table">
            <thead>
              <tr>
                <th>Rank</th>
                {STAT_FORMULA_FIELDS.map(({ key, label }) => (
                  <th key={key}>{label.replace(" Resist", "")}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RANKS.map((rank) => {
                const m = maxResources({ rank, primary }, valid ? draft : saved);
                return (
                  <tr key={rank}>
                    <th>
                      {rank} <span className="muted small rank-note">(Rank = {formulaRank(rank)})</span>
                    </th>
                    {STAT_FORMULA_FIELDS.map(({ key, max }) => (
                      <td key={key}>{m[max]}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="row wrap">
        <button type="button" disabled={!valid || (!dirty && !legacy)} onClick={() => onSave(draft)}>
          Save formulas
        </button>
        <button type="button" disabled={isDefault} onClick={() => setDraft({ ...DEFAULT_STAT_FORMULAS })}>
          Use the standard formulas
        </button>
        {legacy && !sameFormulas(draft, LEGACY_STAT_FORMULAS) && (
          <button type="button" className="link" onClick={() => setDraft({ ...LEGACY_STAT_FORMULAS })}>
            Back to the original numbers
          </button>
        )}
        {dirty && (
          <button type="button" className="link" onClick={() => setDraft(saved)}>
            Undo changes
          </button>
        )}
        {dirty && <span className="chip static warn">Not saved yet</span>}
        {/* In the button row, so the sections below don't move when it shows. */}
        {note && !dirty && (
          <span className="muted small inline-note" role="status">
            {note}
          </span>
        )}
      </div>
    </details>
  );
}

/** Clearing the table log: the GM says they're sure first, since the lines can't come back. */
function ClearLogSection({ gameId }: { gameId: string }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const clear = async () => {
    setBusy(true);
    setNote("");
    try {
      // Empty the saved log, then stamp the game so a GM screen hosting right now empties its live log too.
      await setDoc(doc(db, "games", gameId, "table", "state"), { log: [] }, { merge: true });
      await updateDoc(doc(db, "games", gameId), { "settings.logClearedAt": Date.now() });
      setNote("Log cleared for everyone.");
      setSure(false);
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy(false);
  };
  return (
    <section className="panel settings-section" aria-label="Table log">
      <h2>Table log</h2>
      <p className="muted small">Clears every line of the log on the GM screen, the board and players' phones. This can't be undone.</p>
      {sure ? (
        <div className="clear-log-step" role="alertdialog" aria-label="Clear the log?">
          <p>
            <strong>Clear the whole log?</strong> Rolls, damage and everything else in it so far will be gone.
          </p>
          <div className="row wrap">
            <button type="button" className="danger" onClick={clear} disabled={busy}>
              <StableLabel labels={["Yes, clear it", "Clearing…"]} show={busy ? 1 : 0} />
            </button>
            <button type="button" onClick={() => setSure(false)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="row wrap">
          <button type="button" className="danger" onClick={() => (setSure(true), setNote(""))}>
            Clear log…
          </button>
        </div>
      )}
      {note && <p className="muted settings-note" role="status">{note}</p>}
    </section>
  );
}

/** Deleting the game: the GM says they're sure, then types the game's name. */
function DeleteGameSection({ gameId, name }: { gameId: string; name: string }) {
  const navigate = useNavigate();
  const [step, setStep] = useState<"idle" | "sure" | "name">("idle");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = () => {
    setStep("idle");
    setTyped("");
    setError("");
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await deleteGameFn({ gameId, name: typed });
      navigate("/", { replace: true });
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  };
  return (
    <section className="panel settings-section delete-game" aria-label="Delete game">
      <h2>Delete game</h2>
      <p className="muted small">
        Deletes the game for everyone: every character sheet, the maps and the table, the item and effect libraries, your enemies and notes, the invite code, and uploaded images.
        This can't be undone.
      </p>
      {step === "idle" && (
        <div className="row wrap">
          <button type="button" className="danger" onClick={() => setStep("sure")}>
            Delete game…
          </button>
        </div>
      )}
      {step === "sure" && (
        <div className="delete-game-step" role="alertdialog" aria-label="Are you sure?">
          <p>
            <strong>Are you sure you want to delete {name}?</strong> Your players lose their characters in it too.
          </p>
          <div className="row wrap">
            <button type="button" className="danger" onClick={() => setStep("name")}>
              Yes, I'm sure
            </button>
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {step === "name" && (
        <form
          className="delete-game-step"
          onSubmit={(e) => {
            e.preventDefault();
            if (deleteNameMatches(typed, name) && !busy) remove();
          }}
        >
          <label className="field">
            <span>
              Type <strong className="delete-game-name">{name}</strong> to delete it
            </span>
            <input aria-label="Game name" value={typed} autoFocus autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
          </label>
          {error && <p className="error small">{error}</p>}
          <div className="row wrap">
            <button type="submit" className="danger" disabled={!deleteNameMatches(typed, name) || busy}>
              <StableLabel labels={["Delete this game forever", "Deleting…"]} show={busy ? 1 : 0} />
            </button>
            <button type="button" onClick={cancel} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

type Area = "invite" | "players" | "gms" | "formulas" | "players-tab" | "rules-tab";

/** A group of switches, folded to its title and a count until the GM opens it. */
function SwitchGroupSection({ game, group, onSet }: { game: GameDoc; group: SwitchGroup; onSet: (key: SwitchKey, on: boolean) => void }) {
  return (
    <details className="panel settings-section settings-group" aria-label={group.title}>
      <summary>
        <h2>{group.title}</h2>
        <span className="muted small settings-group-count">{groupSummary(game, group)}</span>
      </summary>
      {group.intro && <p className="muted small">{group.intro}</p>}
      {group.switches
        .filter((s) => switchShown(game, s))
        .map((s) => (
          <Toggle key={s.key} label={s.label} hint={s.hint} more={s.more} nested={!!s.parent} on={switchOn(game, s.key)} onChange={(on) => onSet(s.key, on)} />
        ))}
    </details>
  );
}

/** One-click presets for a tab, with the one the game matches marked (or Custom). */
function Presets({ game, tab, onApply }: { game: GameDoc; tab: "players" | "rules"; onApply: (p: SettingsPreset) => void }) {
  const current = matchingPreset(game, tab);
  const presets = SETTINGS_PRESETS.filter((p) => p.tab === tab);
  return (
    <section className="panel settings-section" aria-label="Presets">
      <h2>Presets</h2>
      <div className="settings-presets" role="radiogroup" aria-label="Presets">
        {presets.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={current?.id === p.id} className={current?.id === p.id ? "settings-preset active" : "settings-preset"} onClick={() => onApply(p)}>
            <strong>{p.label}</strong>
            <span className="muted small">{p.hint}</span>
          </button>
        ))}
        <div role="radio" aria-checked={!current} aria-disabled="true" className={!current ? "settings-preset custom active" : "settings-preset custom"}>
          <strong>Custom</strong>
          <span className="muted small">{current ? "Change any switch below to make your own mix." : "Your own mix of the switches below."}</span>
        </div>
      </div>
    </section>
  );
}

/**
 * The GM's game settings, in four tabs: the game and its players, what players can do, the rules,
 * and the log and deleting the game. Switches sit in folded groups with presets on top
 * (shared/gameSettings.ts).
 */
export function Settings() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = settingsTabOf(params.get("tab"));
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const isOwner = !!user && game.data?.gmId === user.id;
  const meta = useDoc<GmMeta>(isGm ? `games/${id}/gm/meta` : null);
  const characters = useCollection<Character>(isGm && tab === "game" ? `games/${id}/characters` : null);
  const navigate = useNavigate();
  // Each message shows in the part of the page whose control it's about, not at the top.
  const [message, setMessage] = useState<{ at: Area; text: string } | null>(null);

  if (game.loading) return <PageLoader />;
  if (!isGm) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only the GM can change this game's settings.</p>
          <Link to={`/games/${id}`}>Back to the game</Link>
        </main>
      </>
    );
  }
  const g = game.data!;
  const players = Object.entries(g.members)
    .filter(([, m]) => m.role === "player")
    .sort((a, b) => a[1].displayName.localeCompare(b[1].displayName));
  const ref = doc(db, "games", id);
  const inviteCode = meta.data?.inviteCode;
  const inviteUrl = inviteLink(location.origin, inviteCode);
  const goTab = (next: SettingsTab) => (setMessage(null), setParams(next === "game" ? {} : { tab: next }, { replace: true }));

  const kick = async (uid: string, name: string) => {
    try {
      const { data } = await removePlayerFn({ gameId: id, uid });
      const code = data.inviteCode ? ` The invite code is now ${data.inviteCode}, so the old one can't bring them back.` : "";
      setMessage({ at: "players", text: `${name} was removed from the game, with their character, items, effects and images.${code}` });
    } catch (err) {
      setMessage({ at: "players", text: friendlyError(err) });
    }
  };
  // Handing the game over (usability 8B): this page is GM-only, so back to the game page after.
  const handOver = async (uid: string, name: string) => {
    try {
      await handOverFn({ gameId: id, uid });
      toast(`${name} now owns the game. You're a player in it.`, "ok");
      navigate(`/games/${id}`);
    } catch (err) {
      setMessage({ at: "players", text: friendlyError(err) });
    }
  };
  // Co-GMs (shared/gms.ts): the owner appoints and removes them.
  const setRole = async (uid: string, name: string, role: "gm" | "player") => {
    try {
      await setRoleFn({ gameId: id, uid, role });
      setMessage({ at: "gms", text: role === "gm" ? `${name} is now a GM of this game.` : `${name} is a player again.` });
    } catch (err) {
      setMessage({ at: role === "gm" ? "players" : "gms", text: friendlyError(err) });
    }
  };
  const gms = coGms(g);
  const newCode = async () => {
    try {
      const { data } = await newInviteCodeFn({ gameId: id });
      setMessage({ at: "invite", text: `New invite code: ${data.code}. The old one no longer works.` });
    } catch (err) {
      setMessage({ at: "invite", text: friendlyError(err) });
    }
  };
  const area: Area = tab === "rules" ? "rules-tab" : "players-tab";
  const setSwitch = async (key: SwitchKey, on: boolean) => {
    try {
      // The schedule also moves the next session where players can read it (shared/sessions.ts).
      if (key === "playersSeeSchedule") await setScheduleShown(id, on);
      else await updateDoc(ref, { [`settings.${key}`]: on });
    } catch (err) {
      setMessage({ at: area, text: friendlyError(err) });
    }
  };
  const applyPreset = async (p: SettingsPreset) => {
    const { patch, schedule } = presetPatch(g, p);
    try {
      if (Object.keys(patch).length) await updateDoc(ref, patch);
      if (schedule !== undefined) await setScheduleShown(id, schedule);
      setMessage({ at: area, text: `${p.label} set.` });
    } catch (err) {
      setMessage({ at: area, text: friendlyError(err) });
    }
  };
  const note = (at: Area) => message?.at === at && <p className="muted settings-note" role="status">{message.text}</p>;

  return (
    <>
      <TopBar />
      <main className="settings-page">
        <header className="sheet-header settings-header">
          <Link to={`/games/${id}`} className="muted">
            ← {g.name}
          </Link>
          <h1>Game settings</h1>
        </header>

        <nav className="tabs settings-tabs" role="tablist" aria-label="Settings">
          {SETTINGS_TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "tab active" : "tab"} onClick={() => goTab(t.key)}>
              {t.label}
            </button>
          ))}
        </nav>

        <div className="settings-body" role="tabpanel">
          {tab === "game" && (
            <>
              <GameSection gameId={id} game={g} />

              <section className="panel settings-section" aria-label="Invite players">
                <h2>Invite players</h2>
                <p className="row wrap">
                  Invite code: <strong className="invite-code">{inviteCode ?? "…"}</strong>
                  {inviteCode && <CopyButton text={inviteCode} label="Copy code" />}
                  {inviteCode && (
                    <ConfirmButton className="link small" confirmLabel="Sure?" confirmHint="The old code stops working" ms={3000} onConfirm={newCode}>
                      New code
                    </ConfirmButton>
                  )}
                </p>
                {inviteUrl && (
                  <p className="muted row wrap">
                    Or share this link: <a href={inviteUrl}>{inviteUrl}</a>
                    <CopyButton text={inviteUrl} label="Copy link" />
                  </p>
                )}
                {note("invite")}
              </section>

              <section className="panel settings-section settings-wide" aria-label="Players">
                <h2>Players ({players.length})</h2>
                {players.length === 0 ? (
                  <p className="muted">No players yet. Share the invite code to bring some in.</p>
                ) : (
                  <ul className="plain settings-players">
                    {players.map(([uid, m]) => (
                      <PlayerCard key={uid} gameId={id} uid={uid} displayName={m.displayName} character={characters?.[uid]} formulas={gameStatFormulas(g)} weaponProperties={weaponPropertiesOn(g)} onKick={() => kick(uid, m.displayName)} owner={isOwner ? { onCoGm: () => setRole(uid, m.displayName, "gm"), onHandOver: () => handOver(uid, m.displayName) } : undefined} />
                    ))}
                  </ul>
                )}
                <p className="muted small">
                  {isOwner && (
                    <>
                      <strong>Make co-GM</strong> lets that player run the game with you. <strong>Hand over</strong> makes them the owner; you stay in it as a player.{" "}
                    </>
                  )}
                  Kicking removes a player from the game and disconnects them from the table. Their character sheet, the items and effects they made, and the images they uploaded are deleted for good. The invite code changes too, so the old one can't bring them back.
                </p>
                {note("players")}
              </section>

              <section className="panel settings-section settings-wide" aria-label="GMs">
                <h2>GMs ({gms.length + 1})</h2>
                <ul className="plain settings-gms">
                  <li className="settings-gm row wrap">
                    <strong>{g.members[g.gmId]?.displayName ?? "The owner"}</strong>
                    <span className="muted small">Owner{isOwner ? " (you)" : ""}</span>
                  </li>
                  {gms.map(([uid, name]) => (
                    <li key={uid} className="settings-gm row wrap">
                      <strong>{name}</strong>
                      <span className="muted small">Co-GM{uid === user!.id ? " (you)" : ""}</span>
                      {isOwner && (
                        <span className="row wrap settings-player-actions">
                          <ConfirmButton confirmLabel="Make player?" confirmHint={`${name} stops being a GM and plays instead.`} ms={4000} aria-label={`Make ${name} a player`} onConfirm={() => setRole(uid, name, "player")}>
                            Make player
                          </ConfirmButton>
                          <ConfirmButton confirmLabel="Hand over?" confirmHint={`${name} becomes the owner. You stay on as a player.`} ms={4000} aria-label={`Hand the game to ${name}`} onConfirm={() => handOver(uid, name)}>
                            Hand over
                          </ConfirmButton>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="muted small">
                  Every GM can run the table, open the GM screen on as many screens as they like, and edit the game's maps, characters, library and settings. Everything a GM makes stays with the game. Only the owner can
                  choose GMs, hand the game over or delete it.
                </p>
                {note("gms")}
              </section>
            </>
          )}

          {(tab === "players" || tab === "rules") && (
            <>
              <Presets game={g} tab={tab} onApply={applyPreset} />
              {note(area)}
              {/* Two fixed columns: opening a group grows it in place instead of reflowing the others. */}
              <SettingsColumns>
                {[
                  ...SWITCH_GROUPS.filter((gr) => gr.tab === tab).map((gr) => <SwitchGroupSection key={gr.id} game={g} group={gr} onSet={setSwitch} />),
                  ...(tab === "rules"
                    ? [
                        <StatFormulasSection
                          key="formulas"
                          game={g}
                          note={message?.at === "formulas" ? message.text : ""}
                          onSave={async (f) => {
                            try {
                              await updateDoc(ref, { "settings.statFormulas": Object.fromEntries(STAT_FORMULA_FIELDS.map(({ key }) => [key, f[key].trim()])) });
                              setMessage({ at: "formulas", text: "Stat formulas saved. Characters at the table update right away." });
                            } catch (err) {
                              setMessage({ at: "formulas", text: friendlyError(err) });
                            }
                          }}
                        />,
                      ]
                    : []),
                ]}
              </SettingsColumns>
            </>
          )}

          {tab === "danger" && (
            <>
              <ClearLogSection gameId={id} />
              {isOwner ? <DeleteGameSection gameId={id} name={g.name} /> : <p className="muted panel settings-section">Only the game's owner can delete it.</p>}
            </>
          )}
        </div>
      </main>
    </>
  );
}
