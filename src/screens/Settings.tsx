import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { SessionZeroSection } from "../components/sessionZero/SessionZero.tsx";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { deleteField, doc, setDoc, updateDoc } from "firebase/firestore";
import { CALL_LINK_MAX, cleanCallLink } from "../../shared/callLink.ts";
import type { Character } from "../../shared/character.ts";
import { deleteNameMatches } from "../../shared/deleteGame.ts";
import { cleanDescription, GAME_DESCRIPTION_MAX } from "../../shared/newGame.ts";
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
import { type GameDoc, type GmMeta, sheetCheckOptions } from "../../shared/types.ts";
import { presetPatch, SETTINGS_TABS, settingsTabOf, type SettingsPreset, type SettingsTab, type SwitchKey, switchPatch } from "../../shared/gameSettings.ts";
import { Presets, SwitchList } from "../components/GameSwitches.tsx";
import { DiscordSection } from "../components/DiscordSettings.tsx";
import { WatchLinkSection } from "../components/WatchLink.tsx";
import { spectatorLinkOn } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { CopyButton } from "../components/CopyButton.tsx";
import { ImageUpload } from "../components/ImageUpload.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, PageHeader, gameCrumbs } from "../components/shell/GameShell.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { db, deleteGameFn, friendlyError, handOverFn, newInviteCodeFn, removePlayerFn, setRoleFn } from "../firebase.ts";
import { coGms, isGameGm } from "../../shared/gms.ts";
import { toast } from "../components/feedback/toastStore.ts";
import { StableLabel } from "../components/StableLabel.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";

/** One player: their character at a glance, a link to the sheet, and Kick. */
function PlayerCard({ gameId, uid, displayName, character, formulas, checkOptions, onKick, owner }: { gameId: string; uid: string; displayName: string; character?: Character; formulas: StatFormulas; checkOptions: ReturnType<typeof sheetCheckOptions>; onKick: () => void; owner?: { onCoGm: () => void; onHandOver: () => void } }) {
  const c = character ? { ...blankCharacter(uid, displayName), ...character } : undefined;
  const todo = c ? characterChecks(c, checkOptions).filter((ch) => !ch.ok).length : 0;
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

/**
 * The game's name and image: the name titles the game everywhere, the image shows on its page and its box on the front page.
 * The GM list (children) sits at the bottom of the same box.
 */
function GameSection({ gameId, game, children }: { gameId: string; game: GameDoc; children?: ReactNode }) {
  const [draft, setDraft] = useState(game.name);
  // Name and description save when you leave the field (or press Enter in the name), like every editor; the
  // note shows beside the field, so it doesn't push the page down. The image's shows under it.
  const [note, setNote] = useState<{ at: "name" | "image" | "description" | "call"; text: string } | null>(null);
  // The call link (shared/callLink.ts) saves when you leave the field, like the description.
  const [call, setCall] = useState(game.settings?.callLink ?? "");
  const [lastCall, setLastCall] = useState(game.settings?.callLink ?? "");
  if ((game.settings?.callLink ?? "") !== lastCall) {
    if (call === lastCall) setCall(game.settings?.callLink ?? "");
    setLastCall(game.settings?.callLink ?? "");
  }
  const saveCall = async () => {
    const clean = cleanCallLink(call);
    if (clean === null) return setNote({ at: "call", text: "That isn't a web address. Paste the whole link, starting with https://." });
    if (clean === (game.settings?.callLink ?? "")) return;
    try {
      await updateDoc(doc(db, "games", gameId), { "settings.callLink": clean || deleteField() });
      setCall(clean);
      setNote({ at: "call", text: clean ? "Saved. Everyone gets a Join the call button." : "Removed" });
    } catch (err) {
      setNote({ at: "call", text: friendlyError(err) });
    }
  };
  const [about, setAbout] = useState(game.description ?? "");
  // Follow an edit from elsewhere unless the GM is typing here.
  const [lastAbout, setLastAbout] = useState(game.description ?? "");
  if ((game.description ?? "") !== lastAbout) {
    if (about === lastAbout) setAbout(game.description ?? "");
    setLastAbout(game.description ?? "");
  }
  const aboutClean = cleanDescription(about);
  const saveAbout = async () => {
    if (aboutClean === (game.description ?? "")) return;
    try {
      await updateDoc(doc(db, "games", gameId), { description: aboutClean || deleteField() });
      setAbout(aboutClean);
      setNote({ at: "description", text: "Saved" });
    } catch (err) {
      setNote({ at: "description", text: friendlyError(err) });
    }
  };
  // Follow a rename from elsewhere unless the GM is typing a new name here.
  const [lastName, setLastName] = useState(game.name);
  if (game.name !== lastName) {
    if (draft === lastName) setDraft(game.name);
    setLastName(game.name);
  }
  const next = draft.trim();
  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!next || next === game.name) return;
    try {
      await updateDoc(doc(db, "games", gameId), { name: next });
      setDraft(next);
      setNote({ at: "name", text: "Saved" });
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
    <section className="panel settings-section settings-wide" aria-label="Game">
      <h2>Game</h2>
      <div className="settings-game-grid">
      <div className="settings-game-text">
      <form className="row wrap game-name-form" onSubmit={save}>
        <label className="field">
          <span>Name</span>
          <input aria-label="Game name" value={draft} maxLength={60} required onChange={(e) => (setDraft(e.target.value), setNote(null))} onBlur={() => void save()} />
        </label>
        {note?.at === "name" && (
          <span className={"small inline-note " + (note.text === "Saved" ? "save-state saved" : "muted")} role="status">
            {note.text}
          </span>
        )}
      </form>
      <label className="field">
        <span>Description</span>
        <textarea aria-label="Game description" rows={3} maxLength={GAME_DESCRIPTION_MAX} value={about} placeholder="A few lines for your players: the setting, the tone, when you play." onChange={(e) => (setAbout(e.target.value), setNote(null))} onBlur={() => void saveAbout()} />
      </label>
      <div className="row wrap">
        {note?.at === "description" && (
          <span className={"small inline-note " + (note.text === "Saved" ? "save-state saved" : "muted")} role="status">
            {note.text}
          </span>
        )}
      </div>
      <label className="field">
        <span>Call link</span>
        <span className="muted small">Your group's voice or video call (Discord, Jitsi, Meet…). Everyone gets a Join the call button on the game's page and their phone.</span>
        <input type="url" aria-label="Call link" inputMode="url" maxLength={CALL_LINK_MAX} placeholder="https://discord.gg/…" value={call} onChange={(e) => (setCall(e.target.value), setNote(null))} onBlur={() => void saveCall()} />
      </label>
      {note?.at === "call" && (
        <p className={"small " + (note.text.startsWith("Saved") || note.text === "Removed" ? "save-state saved" : "error")} role="status">
          {note.text}
        </p>
      )}
      </div>
      <div className="field">
        <span>Image</span>
        <span className="muted small">Shown at the top of the game's page and behind its box on everyone's front page.</span>
        <ImageUpload folder={`games/${gameId}/assets/cover`} kind="gameCover" shape="cover" label="Game image" value={game.image} onChange={setImage} />
      </div>
      </div>
      {note?.at === "image" && (
        <p className="muted settings-note" role="status">
          {note.text}
        </p>
      )}
      {children}
    </section>
  );
}

const sameFormulas = (a: StatFormulas, b: StatFormulas) => STAT_FORMULA_FIELDS.every(({ key }) => a[key].trim() === b[key].trim());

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

type Area = "invite" | "players" | "gms" | "formulas" | "settings";

/**
 * The GM's game settings, in three tabs: the game and its players, the settings (presets on top of
 * one list of switches, then the stat formulas; shared/gameSettings.ts), and the log and deleting
 * the game.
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
  const setSwitch = async (key: SwitchKey, on: boolean) => {
    try {
      await updateDoc(ref, switchPatch(key, on));
    } catch (err) {
      setMessage({ at: "settings", text: friendlyError(err) });
    }
  };
  const applyPreset = async (p: SettingsPreset) => {
    const patch = presetPatch(g, p);
    try {
      if (Object.keys(patch).length) await updateDoc(ref, patch);
      setMessage({ at: "settings", text: `${p.label} set.` });
    } catch (err) {
      setMessage({ at: "settings", text: friendlyError(err) });
    }
  };
  const note = (at: Area) => message?.at === at && <p className="muted settings-note" role="status">{message.text}</p>;

  return (
    <>
      <GameShell gameId={id}>
      <main className="settings-page">
        <PageHeader className="settings-header" crumbs={gameCrumbs(id, g.name, "Game")} title={PLACE_NAMES.settings} description="The game's name and players, the rules and switches it plays by, and its log." />

        <nav className="tabs settings-tabs" role="tablist" aria-label="Settings">
          {SETTINGS_TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "tab active" : "tab"} onClick={() => goTab(t.key)}>
              {t.label}
            </button>
          ))}
        </nav>

        <div className={tab === "danger" ? "settings-body settings-pair" : "settings-body"} role="tabpanel">
          {tab === "game" && (
            <>
              <GameSection gameId={id} game={g}>
                <div className="settings-gm-list" aria-label="GMs">
                  <h3>GMs ({gms.length + 1})</h3>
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
                  {note("gms")}
                </div>
              </GameSection>
              <SessionZeroSection gameId={id} game={g} />

              <section className="panel settings-section settings-wide" aria-label="Players">
                <h2>Players ({players.length})</h2>
                <ul className="plain settings-players">
                  {/* Inviting sits in the list itself, as two tiles the size of a player. */}
                  <li className="settings-player settings-invite-tile" aria-label="Invite code">
                    <span className="npc-portrait settings-invite-icon" aria-hidden="true">
                      <span>#</span>
                    </span>
                    <div className="settings-player-text">
                      <strong className="invite-code">{inviteCode ?? "…"}</strong>
                      <span className="muted small">Invite code · players type it in to join</span>
                    </div>
                    {inviteCode && (
                      <div className="row wrap settings-player-actions">
                        <CopyButton text={inviteCode} label="Copy code" />
                        <ConfirmButton confirmLabel="Sure?" confirmHint="The old code stops working" ms={3000} onConfirm={newCode}>
                          New code
                        </ConfirmButton>
                      </div>
                    )}
                  </li>
                  {inviteUrl && (
                    <li className="settings-player settings-invite-tile" aria-label="Share link">
                      <span className="npc-portrait settings-invite-icon" aria-hidden="true">
                        <span>↗</span>
                      </span>
                      <div className="settings-player-text">
                        <a className="settings-invite-link" href={inviteUrl}>
                          {inviteUrl}
                        </a>
                        <span className="muted small">Share link · opens the game with the code filled in</span>
                      </div>
                      <div className="row wrap settings-player-actions">
                        <CopyButton text={inviteUrl} label="Copy link" />
                      </div>
                    </li>
                  )}
                  {players.map(([uid, m]) => (
                    <PlayerCard key={uid} gameId={id} uid={uid} displayName={m.displayName} character={characters?.[uid]} formulas={gameStatFormulas(g)} checkOptions={sheetCheckOptions(g)} onKick={() => kick(uid, m.displayName)} owner={isOwner ? { onCoGm: () => setRole(uid, m.displayName, "gm"), onHandOver: () => handOver(uid, m.displayName) } : undefined} />
                  ))}
                </ul>
                {note("invite")}
                {players.length === 0 && <p className="muted">No players yet. Share the invite code to bring some in.</p>}
                {players.length > 0 && (
                  <p className="muted small">
                    {isOwner && (
                      <>
                        <strong>Make co-GM</strong> lets that player run the game with you. <strong>Hand over</strong> makes them the owner; you stay in it as a player.{" "}
                      </>
                    )}
                    Kicking removes a player from the game and disconnects them from the table. Their character sheet, the items and effects they made, and the images they uploaded are deleted for good. The invite code changes too, so the old one can't bring them back.
                  </p>
                )}
                {note("players")}
              </section>
            </>
          )}

          {tab === "settings" && (
            <>
              <Presets game={g} onApply={applyPreset} />
              {note("settings")}
              <SwitchList game={g} onSet={setSwitch} />
              <DiscordSection gameId={id} game={g} />
              {spectatorLinkOn(g) && <WatchLinkSection gameId={id} />}
              <StatFormulasSection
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
              />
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
      </GameShell>
    </>
  );
}
