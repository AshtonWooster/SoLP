import { Download } from "lucide-react";
import { downloadMyData } from "../myData.ts";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, updateProfile } from "firebase/auth";
import { collection, doc, getDocs, query, setDoc, where, writeBatch } from "firebase/firestore";
import { cleanDisplayName, displayNameError, THEME_INFO, THEMES, themeOf, type ThemeId } from "../../shared/account.ts";
import { deleteEmailMatches } from "../../shared/deleteAccount.ts";
import type { GameDoc, User, UserDoc } from "../../shared/types.ts";
import { useAuth, useDoc } from "../api.ts";
import { TopBar } from "../components/TopBar.tsx";
import { PageHeader } from "../components/shell/GameShell.tsx";
import { auth, db, deleteAccountFn, friendlyError, logOut } from "../firebase.ts";
import { applyTheme, savedTheme } from "../theme.ts";
import { applyPrefs, usePrefs } from "../prefs.ts";
import { prefsOf, type Prefs } from "../../shared/prefs.ts";
import { Footer } from "../components/Footer.tsx";
import { StableLabel } from "../components/StableLabel.tsx";
import { confirmationWaitLeft, sendConfirmationEmail } from "../verify.ts";
import { TOO_MANY_CONFIRMATIONS, waitLabel } from "../../shared/verify.ts";
import { currentLanguage, LANGUAGES, setLanguage, useT } from "../i18n/index.ts";

/** The language of the table screens, kept on this device (src/i18n). */
function LanguagePicker() {
  const t = useT();
  return (
    <div className="account-part stack">
      <h3>{t("language.title")}</h3>
      <label className="toggle-row">
        <span className="muted small">{t("language.hint")}</span>
        <select aria-label={t("language.title")} value={currentLanguage()} onChange={(e) => void setLanguage(e.target.value)}>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const PREF_ROWS: [keyof Prefs, string, string][] = [
  ["reduceMotion", "Reduce motion", "Turns off the app's animations. Also on when your device asks for less motion."],
  ["roundCard", "Round title card", "Shows \"Round 2\" across the table when a new round starts."],
  ["showEmotes", "Show emotes", "The quick reactions people float over their characters' tokens. Turn off to hide them on your screens."],
  ["roundSummary", "Round summary", "When a round ends, a card on your screens sums it up: damage dealt and taken, who's Staggered or close to it, who's Knocked Out."],
  ["ambient", "Ambient background", "Your theme's slow background: dust in the lamplight, scanlines, rain."],
  ["ownDice", "I roll my own dice", "Your phone asks what your real dice rolled before a Story Roll and when you use a Page, and the table uses your numbers. Speed and any extra dice are still rolled by the app."],
  ["vibrate", "Vibrate on your turn", "A short buzz on your phone when your turn starts, where the phone allows it."],
  ["largeText", "Larger text", "Makes all text bigger, on every screen you use with this account."],
  ["rankUpCard", "Rank Up card", "When your GM raises your Rank, your phone shows what you gained and what's left to spend."],
  ["egoCinematics", "E.G.O. cinematics", "Before an E.G.O. Page resolves, the map dims and a band sweeps in with its name. Off: E.G.O. Pages play like any other Page on your screens."],
  ["mapMarks", "Marks on the map", "Scorches, craters and splatters some VFX leave on the map for a few rounds. Off: your screens don't draw them."],
  ["colorblind", "Colourblind-friendly bars", "Health, Stagger, Sanity and Light get a pattern each (solid, stripes, dots, lines) and colours that stay apart for colourblind eyes."],
];
const CLASH_PREF_ROWS: [keyof Prefs, string, string][] = [
  ["clashDetails", "Passives that matter now", "In combat, your Passives panel puts the ones that fire in your Clashes, when you're targeted, or with the statuses in play on top, and dims the rest."],
];
const GM_PREF_ROWS: [keyof Prefs, string, string][] = [
  ["railLabels", "Labels under the GM tools", "Shows each tool's name under its icon on the rail beside the map, instead of only when you hover over it."],
];

/**
 * Account settings, from the gear in the top bar, in one column of boxes: Theme, then Account (display name and
 * password), then Preferences (every switch), then Data (privacy and deleting your account).
 */
export function Account() {
  const { user, setUser } = useAuth();
  const me = user!;
  const profile = useDoc<UserDoc>(`users/${me.id}`);
  const [name, setName] = useState(me.displayName);
  const [nameMsg, setNameMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(savedTheme());
  const [themeMsg, setThemeMsg] = useState("");

  // Once the account loads, show the theme it has saved.
  const stored = profile.data?.theme;
  useEffect(() => {
    if (!profile.loading) setTheme(themeOf(stored));
  }, [profile.loading, stored]);

  // Saves when you leave the field or press Enter, like every editor (design/cohesion-audit); only a real change writes.
  const saveName = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || cleanDisplayName(name) === me.displayName) return;
    const error = displayNameError(name);
    if (error) return setNameMsg(error);
    const clean = cleanDisplayName(name);
    setBusy(true);
    setNameMsg("");
    try {
      if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: clean });
      await setDoc(doc(db, "users", me.id), { displayName: clean, email: me.email }, { merge: true });
      // Every game you're in shows the new name in its player lists.
      const games = await getDocs(query(collection(db, "games"), where("memberIds", "array-contains", me.id)));
      const batch = writeBatch(db);
      games.forEach((g) => batch.update(g.ref, { [`members.${me.id}.displayName`]: clean }));
      await batch.commit();
      setUser({ ...me, displayName: clean });
      setName(clean);
      setNameMsg("Saved");
    } catch (err) {
      setNameMsg(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const pickTheme = async (next: ThemeId) => {
    setTheme(next);
    applyTheme(next);
    setThemeMsg("");
    try {
      await setDoc(doc(db, "users", me.id), { displayName: profile.data?.displayName || me.displayName, email: me.email, theme: next }, { merge: true });
      setThemeMsg(`${THEME_INFO[next].name} saved. It follows you onto every device you log in on.`);
    } catch (err) {
      setThemeMsg(friendlyError(err));
    }
  };

  const prefs = usePrefs();
  const [prefsMsg, setPrefsMsg] = useState("");
  const setPref = async (key: keyof Prefs, on: boolean) => {
    const next = { ...prefsOf(profile.data?.prefs ?? prefs), [key]: on };
    applyPrefs(next);
    setPrefsMsg("");
    try {
      await setDoc(doc(db, "users", me.id), { displayName: profile.data?.displayName || me.displayName, email: me.email, prefs: next }, { merge: true });
    } catch (err) {
      setPrefsMsg(friendlyError(err));
    }
  };

  return (
    <>
      <TopBar />
      <main className="settings-page account-page">
        <PageHeader crumbs={[{ label: "Your games", to: "/" }]} title="Account settings" description="Your theme, name, email and password, how SoLP moves and sounds for you, and your data." />
        <nav className="tabs settings-tabs account-jump" aria-label="Sections">
          {["Theme", "Account", "Preferences", "Data"].map((s) => (
            <a key={s} className="tab" href={`#account-${s.toLowerCase()}`}>
              {s}
            </a>
          ))}
        </nav>
        <div className="account-body">

        <section className="panel settings-section stack" aria-label="Theme" id="account-theme">
          <h2>Theme</h2>
          <p className="muted small">Changes the look of every page on your devices. Other people keep their own.</p>
          <div className="theme-options" role="radiogroup" aria-label="Theme">
            {THEMES.map((t) => (
              <button
                type="button"
                key={t}
                role="radio"
                aria-checked={theme === t}
                className={`theme-option theme-swatch-${t}${theme === t ? " selected" : ""}`}
                onClick={() => pickTheme(t)}
              >
                <span className="theme-preview" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <strong>{THEME_INFO[t].name}</strong>
                <span className="muted small">{THEME_INFO[t].description}</span>
              </button>
            ))}
          </div>
          {themeMsg && (
            <p className="muted small" role="status">
              {themeMsg}
            </p>
          )}
        </section>

        <section className="panel settings-section stack" aria-label="Account" id="account-account">
          <h2>Account</h2>
          <form className="account-part stack" onSubmit={saveName}>
            <h3>Display name</h3>
            <p className="muted small">What GMs and other players see in every game you're in.</p>
            <div className="row">
              <input id="display-name" aria-label="Display name" value={name} onChange={(e) => (setName(e.target.value), setNameMsg(""))} onBlur={() => void saveName()} maxLength={40} />
              {busy && <span className="save-state small inline-note">Saving…</span>}
              {nameMsg && (
                <span className={nameMsg === "Saved" ? "save-state saved small inline-note" : "error small inline-note"} role="status">
                  {nameMsg}
                </span>
              )}
            </div>
          </form>
          <ConfirmEmail email={me.email} />
          <ChangePassword email={me.email} />
        </section>

        <section className="panel settings-section stack" aria-label="Preferences" id="account-preferences">
          <h2>Preferences</h2>
          <p className="muted small">Saved on your account, so they follow you onto every device.</p>
          <div className="account-part stack">
            <h3>Motion and feedback</h3>
            <div>
              {PREF_ROWS.map(([key, label, hint]) => (
                <label key={key} className="toggle-row">
                  <span>
                    <strong>{label}</strong>
                    <span className="muted small">{hint}</span>
                  </span>
                  <input type="checkbox" role="switch" className="switch" aria-label={label} checked={prefs[key]} onChange={(e) => setPref(key, e.target.checked)} />
                </label>
              ))}
            </div>
          </div>
          <LanguagePicker />
          <div className="account-part stack">
            <h3>GM screen</h3>
            <p className="muted small">How the screen you run your games from looks.</p>
            <div>
              {GM_PREF_ROWS.map(([key, label, hint]) => (
                <label key={key} className="toggle-row">
                  <span>
                    <strong>{label}</strong>
                    <span className="muted small">{hint}</span>
                  </span>
                  <input type="checkbox" role="switch" className="switch" aria-label={label} checked={prefs[key]} onChange={(e) => setPref(key, e.target.checked)} />
                </label>
              ))}
            </div>
          </div>
          <div className="account-part stack" id="account-clash-details">
            <h3>Advanced clash details</h3>
            <p className="muted small">Extra help reading combat on your own screens. Off by default.</p>
            <div>
              {CLASH_PREF_ROWS.map(([key, label, hint]) => (
                <label key={key} className="toggle-row">
                  <span>
                    <strong>{label}</strong>
                    <span className="muted small">{hint}</span>
                  </span>
                  <input type="checkbox" role="switch" className="switch" aria-label={label} checked={prefs[key]} onChange={(e) => setPref(key, e.target.checked)} />
                </label>
              ))}
            </div>
          </div>
          <div className="account-part stack">
            <h3>Campaign library</h3>
            <p className="muted small">How each game's library is laid out for you. Other people keep their own.</p>
            <div className="theme-options library-layouts" role="radiogroup" aria-label="Library layout">
              {(
                [
                  [false, "Shelves", "A rail of shelves and folders, a sortable list, and the entry you're reading beside it."],
                  [true, "Card catalog", "Shelves of cards with pictures and the first lines of each entry, to scan at a glance."],
                ] as const
              ).map(([on, label, hint]) => (
                <button key={label} type="button" role="radio" aria-checked={prefs.libraryCards === on} className={"theme-option" + (prefs.libraryCards === on ? " selected" : "")} onClick={() => void setPref("libraryCards", on)}>
                  <strong>{label}</strong>
                  <span className="muted small">{hint}</span>
                </button>
              ))}
            </div>
          </div>
          {prefsMsg && (
            <p className="error small" role="status">
              {prefsMsg}
            </p>
          )}
        </section>

        <section className="panel settings-section stack" aria-label="Data" id="account-data">
          <h2>Data</h2>
          <div className="account-part stack">
            <h3>Download my data</h3>
            <p className="muted small">
              One file with your account, your characters, what you made in each game, your messages and your Workshop listings. To save
              a whole campaign you run, use <strong>Export and import</strong> on its game page. More in the <Link to="/privacy">Privacy Policy</Link>.
            </p>
            <MyDataButton />
          </div>
          <DeleteAccountSection me={me} />
        </section>
        </div>
      </main>
      <Footer />
    </>
  );
}

/**
 * Deleting your account: you say you're sure (seeing which of your games go with it), then type
 * your email and enter your password again. deleteAccount (functions/src) does the deleting.
 */
function DeleteAccountSection({ me }: { me: User }) {
  const [step, setStep] = useState<"idle" | "sure" | "confirm">("idle");
  const [gmGames, setGmGames] = useState<string[] | null>(null);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = () => {
    setStep("idle");
    setTyped("");
    setPassword("");
    setError("");
  };
  const start = async () => {
    setStep("sure");
    setGmGames(null);
    try {
      const games = await getDocs(query(collection(db, "games"), where("memberIds", "array-contains", me.id)));
      setGmGames(games.docs.filter((g) => (g.data() as GameDoc).gmId === me.id).map((g) => (g.data() as GameDoc).name));
    } catch (err) {
      setError(friendlyError(err));
    }
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      // The server only deletes an account whose password was entered in the last few minutes.
      if (auth.currentUser) await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(me.email, password));
      await deleteAccountFn({ email: typed });
      // Logging out reloads the page straight onto the login page with the notice.
      await logOut("/login?deleted=1");
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  };
  const ready = deleteEmailMatches(typed, me.email) && password !== "" && !busy;
  return (
    <div className="account-part account-danger stack" role="group" aria-label="Delete account">
      <h3>Delete account</h3>
      <p className="muted small">
        Deletes your login and your data: your account settings, your characters and uploaded images in every game, your items and effects still waiting for approval, and every game you
        GM, for all its players. Items and effects a GM already approved stay in their game. This can't be undone.
      </p>
      {step === "idle" && (
        <div className="row wrap">
          <button type="button" className="danger" onClick={start}>
            Delete account…
          </button>
        </div>
      )}
      {step === "sure" && (
        <div className="delete-game-step" role="alertdialog" aria-label="Are you sure?">
          <p>
            <strong>Are you sure you want to delete your account?</strong>
          </p>
          {gmGames === null && !error && <p className="muted small">Checking your games…</p>}
          {gmGames && gmGames.length === 0 && <p className="muted small">You don't GM any games, so no games will be deleted. You'll leave the games you play in.</p>}
          {gmGames && gmGames.length > 0 && (
            <>
              <p>
                You GM {gmGames.length === 1 ? "this game" : `these ${gmGames.length} games`}. {gmGames.length === 1 ? "It" : "They"} will be deleted for everyone, and your players lose their characters in{" "}
                {gmGames.length === 1 ? "it" : "them"}:
              </p>
              <ul className="delete-account-games">
                {gmGames.map((n, i) => (
                  <li key={i}>
                    <strong>{n}</strong>
                  </li>
                ))}
              </ul>
            </>
          )}
          {error && <p className="error small">{error}</p>}
          <div className="row wrap">
            <button type="button" className="danger" disabled={gmGames === null} onClick={() => setStep("confirm")}>
              Yes, I'm sure
            </button>
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {step === "confirm" && (
        <form
          className="delete-game-step"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) remove();
          }}
        >
          <label className="field">
            <span>
              Type your email, <strong className="delete-game-name">{me.email}</strong>, to delete your account
            </span>
            <input aria-label="Your email" value={typed} autoFocus autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <label className="field">
            <span>Your password</span>
            <input aria-label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="error small">{error}</p>}
          <div className="row wrap">
            <button type="submit" className="danger" disabled={!ready}>
              <StableLabel labels={["Delete my account forever", "Deleting…"]} show={busy ? 1 : 0} />
            </button>
            <button type="button" onClick={cancel} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * The account's email and whether it's confirmed. Uploading pictures and posting to the Workshop
 * need a confirmed email (shared/verify.ts); playing doesn't.
 */
function ConfirmEmail({ email }: { email: string }) {
  const [confirmed, setConfirmed] = useState(() => !!auth.currentUser?.emailVerified);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // Opening the link (often in another tab) confirms the account; reload it to see that here.
  useEffect(() => {
    const u = auth.currentUser;
    if (!u || u.emailVerified) return;
    const check = () => void u.reload().then(() => auth.currentUser?.emailVerified && (setConfirmed(true), void auth.currentUser.getIdToken(true))).catch(() => {});
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  // Sign-up already sent a link, and Firebase refuses a new one that comes too soon: hold the button.
  const [wait, setWait] = useState(() => confirmationWaitLeft());
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait(confirmationWaitLeft()), Math.min(wait, 1000));
    return () => window.clearTimeout(t);
  }, [wait]);
  const send = async () => {
    if (confirmationWaitLeft() > 0) return setWait(confirmationWaitLeft());
    setBusy(true);
    setMsg("");
    try {
      await sendConfirmationEmail();
      setMsg(`Sent. Check ${email} (and its spam folder) for a link from SoLP.`);
    } catch (err) {
      setMsg((err as { code?: string })?.code === "auth/too-many-requests" ? TOO_MANY_CONFIRMATIONS : friendlyError(err));
    } finally {
      setBusy(false);
      setWait(confirmationWaitLeft());
    }
  };
  return (
    <div className="account-part stack" data-confirmed={confirmed || undefined}>
      <h3>Email</h3>
      <p className="row wrap">
        <span>{email}</span>
        <span className={"chip static " + (confirmed ? "ok" : "warn")}>{confirmed ? "Confirmed" : "Not confirmed"}</span>
      </p>
      {!confirmed && (
        <>
          <p className="muted small">Confirm your email to upload pictures and maps and to post in the Workshop. Playing doesn't need it.</p>
          <div className="row wrap">
            <button type="button" onClick={send} disabled={busy || wait > 0}>
              <StableLabel labels={["Send the link again", "Sending…", `Send again in ${waitLabel(wait)}`]} show={busy ? 1 : wait > 0 ? 2 : 0} />
            </button>
            {msg && (
              <span className="muted small inline-note" role="status">
                {msg}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Change password: Firebase asks for the current one first, since it's a sensitive change. */
function ChangePassword({ email }: { email: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setOk(false);
    if (next.length < 8) return setMsg("Password must be at least 8 characters.");
    const u = auth.currentUser;
    if (!u) return;
    setBusy(true);
    setMsg("");
    try {
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(email, current));
      await updatePassword(u, next);
      setCurrent("");
      setNext("");
      setOk(true);
      setMsg("Password changed.");
    } catch (err) {
      setMsg((err as { code?: string })?.code === "auth/invalid-credential" ? "Your current password isn't right." : friendlyError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="account-part stack" onSubmit={save}>
      <h3>Password</h3>
      <p className="muted small">
        Forgot it? Log out and use <strong>Forgot password?</strong> on the log in page.
      </p>
      <div className="row wrap">
        <input type="password" aria-label="Current password" placeholder="Current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <input type="password" aria-label="New password" placeholder="New password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
        <button disabled={busy || !current || !next}>
          <StableLabel labels={["Change password", "Changing…"]} show={busy ? 1 : 0} />
        </button>
        {msg && (
          <span className={(ok ? "muted" : "error") + " small inline-note"} role="status">
            {msg}
          </span>
        )}
      </div>
    </form>
  );
}

/** Downloads what SoLP keeps about this account (src/myData.ts). */
function MyDataButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      await downloadMyData();
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  };
  return (
    <div className="row wrap">
      <button type="button" onClick={go} disabled={busy}>
        <Download aria-hidden="true" /> {busy ? "Gathering your data…" : "Download my data"}
      </button>
      {error && <span className="error small">{error}</span>}
    </div>
  );
}
