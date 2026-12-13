import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import type { UserDoc } from "../../shared/types.ts";
import { useAuth } from "../api.ts";
import { auth, db, friendlyError } from "../firebase.ts";
import { Footer } from "../components/Footer.tsx";
import { queueWelcomeTour } from "../tours.tsx";
import { sendConfirmationEmail } from "../verify.ts";
import { Logo } from "../components/Logo.tsx";

/** Only follow same-site paths after login, never another website. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // "Forgot password?": the same page asks only for the email and sends Firebase's reset link.
  const [resetting, setResetting] = useState(false);
  const [resetSent, setResetSent] = useState("");

  // Just deleted: the page shows the notice while the old login signs out.
  const deleted = mode === "login" && params.get("deleted") === "1";
  // During signup the account exists before its display name is saved; wait for both.
  if (user && !busy && !deleted) return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "signup") {
        const name = displayName.trim().slice(0, 32);
        if (!name) throw new Error("Enter a display name.");
        if (password.length < 8) throw Object.assign(new Error(), { code: "auth/weak-password" });
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name });
        await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email: cred.user.email ?? "" } satisfies UserDoc);
        // Uploads and Workshop posts need a confirmed email (shared/verify.ts); playing doesn't.
        void sendConfirmationEmail().catch(() => {});
        queueWelcomeTour();
        setUser({ id: cred.user.uid, email: cred.user.email ?? "", displayName: name });
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
      navigate(next, { replace: true });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setResetSent(email.trim());
    } catch (err) {
      // Firebase doesn't say whether an account exists (email enumeration protection), so neither do we.
      if ((err as { code?: string })?.code === "auth/user-not-found") setResetSent(email.trim());
      else setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  if (resetting) {
    return (
      <>
        <main className="center">
          <Link to="/" className="brand"><Logo small />SoLP</Link>
          <h1>Reset your password</h1>
          {resetSent ? (
            <p className="notice" role="status">
              If an account uses <strong>{resetSent}</strong>, a link to set a new password is on its way. Check your spam folder too.
            </p>
          ) : (
            <form className="stack" onSubmit={sendReset}>
              <p className="muted small">Enter your account's email and we'll send you a link to set a new password.</p>
              <label>
                Email
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
              </label>
              {error && <p className="error">{error}</p>}
              <button className="big-button" disabled={busy}>
                Send reset link
              </button>
            </form>
          )}
          <p className="muted">
            <button type="button" className="link" onClick={() => (setResetting(false), setResetSent(""), setError(""))}>
              ← Back to log in
            </button>
          </p>
        </main>
        <Footer />
      </>
    );
  }

  const other = mode === "login" ? "signup" : "login";
  const otherHref = `/${other}${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <>
    <main className="center">
      <Link to="/" className="brand"><Logo small />SoLP</Link>
      <h1>{mode === "login" ? "Log in" : "Create an account"}</h1>
      {deleted && (
        <p className="notice small" role="status">
          Your account and its data were deleted.
        </p>
      )}
      <form className="stack" onSubmit={submit}>
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        {mode === "signup" && (
          <label>
            Display name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={32} required />
          </label>
        )}
        <label>
          Password
          <input
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={mode === "signup" ? 8 : undefined}
            required
          />
        </label>
        {mode === "login" && (
          <button type="button" className="link small forgot-link" onClick={() => (setResetting(true), setError(""))}>
            Forgot password?
          </button>
        )}
        {error && <p className="error">{error}</p>}
        {mode === "signup" && (
          <p className="muted small">
            By creating an account you agree to the <Link to="/terms">Terms of Service</Link> and confirm you've read the{" "}
            <Link to="/privacy">Privacy Policy</Link>.
          </p>
        )}
        <button className="big-button" disabled={busy}>
          {mode === "login" ? "Log in" : "Sign up"}
        </button>
      </form>
      <p className="muted">
        {mode === "login" ? "New here? " : "Already have an account? "}
        <Link to={otherHref}>{mode === "login" ? "Create an account" : "Log in"}</Link>
      </p>
    </main>
    <Footer />
    </>
  );
}

export const Login = () => <AuthForm mode="login" />;
export const Signup = () => <AuthForm mode="signup" />;
