// Session zero (shared/sessionZero.ts): players answer the GM's questions from the game's page, and
// the GM writes the questions and reads the answers in Settings. Only the GM reads answers.
import { useEffect, useState } from "react";
import { deleteField, doc, setDoc, updateDoc } from "firebase/firestore";
import { ClipboardList, Plus, Trash2 } from "lucide-react";
import {
  ANSWER_MAX,
  answeredCount,
  cleanAnswers,
  cleanSessionZero,
  INTRO_MAX,
  QUESTION_MAX,
  QUESTIONS_MAX,
  sessionZeroOf,
  SUGGESTED_QUESTIONS,
  type SessionAnswers,
  type SessionQuestion,
} from "../../../shared/sessionZero.ts";
import { newId } from "../../../shared/id.ts";
import type { GameDoc } from "../../../shared/types.ts";
import { useCollection, useDoc } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { Overlay } from "../player/Overlay.tsx";

/** A player's card on the game's page: the GM's questions, and how many they answered. */
export function SessionZeroCard({ gameId, game, uid }: { gameId: string; game: GameDoc; uid: string }) {
  const zero = sessionZeroOf(game);
  const mine = useDoc<SessionAnswers>(zero ? `games/${gameId}/sessionZero/${uid}` : null);
  const [open, setOpen] = useState(false);
  if (!zero || mine.loading) return null;
  const done = answeredCount(zero.questions, mine.data);
  const all = zero.questions.length;
  return (
    <section className={"panel session-zero-card" + (done ? "" : " fresh")} aria-label="Session zero">
      <ClipboardList className="tool-icon" aria-hidden="true" />
      <div className="sz-card-text">
        <strong>Session zero</strong>
        <span className="muted small">
          {done ? `You answered ${done} of ${all} questions. Only your GM reads them.` : `Your GM has ${all} question${all === 1 ? "" : "s"} for you before you play. Only they read your answers.`}
        </span>
      </div>
      <button type="button" className={done ? "" : "go"} onClick={() => setOpen(true)}>
        {done ? "Change my answers" : "Answer"}
      </button>
      {open && <SessionZeroForm gameId={gameId} uid={uid} questions={zero.questions} intro={zero.intro} saved={mine.data} onClose={() => setOpen(false)} />}
    </section>
  );
}

function SessionZeroForm({ gameId, uid, questions, intro, saved, onClose }: { gameId: string; uid: string; questions: SessionQuestion[]; intro?: string; saved?: SessionAnswers; onClose: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>(() => ({ ...(saved?.answers ?? {}) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await setDoc(doc(db, "games", gameId, "sessionZero", uid), cleanAnswers(questions, draft, Date.now()));
      onClose();
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  };
  return (
    <Overlay title="Session zero" onClose={onClose} className="session-zero-form">
      <p className="muted">{intro || "A few questions so the game fits everyone. Skip any you like."} Only your GM reads your answers.</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {questions.map((q, i) => (
          <label key={q.id} className="field sz-question">
            <span>
              {i + 1}. {q.text}
            </span>
            <textarea rows={3} maxLength={ANSWER_MAX} value={draft[q.id] ?? ""} onChange={(e) => setDraft({ ...draft, [q.id]: e.target.value })} />
          </label>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <span className="grow" />
          <button type="submit" className="go" disabled={busy}>
            {busy ? "Saving…" : "Send to my GM"}
          </button>
        </div>
      </form>
    </Overlay>
  );
}

/** Settings: the GM writes the questions, and reads everyone's answers. */
export function SessionZeroSection({ gameId, game }: { gameId: string; game: GameDoc }) {
  const zero = sessionZeroOf(game);
  const [draft, setDraft] = useState<SessionQuestion[]>(() => zero?.questions ?? []);
  const [intro, setIntro] = useState(zero?.intro ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const savedKey = JSON.stringify(zero ?? null);
  // Another GM screen changed them: start from what's saved.
  useEffect(() => {
    setDraft(zero?.questions ?? []);
    setIntro(zero?.intro ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);
  const changed = JSON.stringify(cleanSessionZero({ intro, questions: draft }) ?? null) !== savedKey;
  const save = async () => {
    setBusy(true);
    setNote("");
    try {
      const next = cleanSessionZero({ intro, questions: draft });
      await updateDoc(doc(db, "games", gameId), { "settings.sessionZero": next ?? deleteField() });
      setNote(next ? "Saved. Players see the questions on the game's page." : "Removed. Players no longer see session zero.");
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy(false);
  };
  const set = (i: number, text: string) => setDraft(draft.map((q, j) => (j === i ? { ...q, text } : q)));
  return (
    <section className="panel settings-section session-zero-settings" aria-label="Session zero">
      <h2>Session zero</h2>
      <p className="muted small">Questions players answer from the game's page before you play: the story they hope for, their lines and veils. Only GMs read the answers.</p>
      {draft.length === 0 && (
        <div className="row wrap">
          <button type="button" onClick={() => setDraft(SUGGESTED_QUESTIONS.map((text) => ({ id: newId(), text })))}>
            Use suggested questions
          </button>
          <button type="button" onClick={() => setDraft([{ id: newId(), text: "" }])}>
            Write my own
          </button>
        </div>
      )}
      {draft.length > 0 && (
        <>
          <label className="field">
            <span>Note to players (optional)</span>
            <textarea rows={2} maxLength={INTRO_MAX} value={intro} onChange={(e) => setIntro(e.target.value)} placeholder="A few questions so the game fits everyone. Skip any you like." />
          </label>
          <ol className="plain sz-edit-list">
            {draft.map((q, i) => (
              <li key={q.id} className="row">
                <span className="muted">{i + 1}.</span>
                <input aria-label={`Question ${i + 1}`} value={q.text} maxLength={QUESTION_MAX} onChange={(e) => set(i, e.target.value)} />
                <button type="button" className="icon" aria-label={`Remove question ${i + 1}`} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          <div className="row wrap">
            {draft.length < QUESTIONS_MAX && (
              <button type="button" onClick={() => setDraft([...draft, { id: newId(), text: "" }])}>
                <Plus aria-hidden="true" /> Add a question
              </button>
            )}
            <span className="grow" />
            <button type="button" className="go" disabled={!changed || busy} onClick={save}>
              {busy ? "Saving…" : "Save questions"}
            </button>
          </div>
        </>
      )}
      {draft.length === 0 && zero && (
        <div className="row">
          <span className="grow" />
          <button type="button" className="go" disabled={busy} onClick={save}>
            Stop asking
          </button>
        </div>
      )}
      {note && (
        <p className="muted settings-note" role="status">
          {note}
        </p>
      )}
      {zero && (
        <details className="sz-answers" onToggle={(e) => setReading(e.currentTarget.open)}>
          <summary>Read players' answers</summary>
          {reading && <SessionZeroAnswers gameId={gameId} game={game} questions={zero.questions} />}
        </details>
      )}
    </section>
  );
}

/** Each player's answers, read only while the GM has them open. */
function SessionZeroAnswers({ gameId, game, questions }: { gameId: string; game: GameDoc; questions: SessionQuestion[] }) {
  const answers = useCollection<SessionAnswers>(`games/${gameId}/sessionZero`);
  if (!answers) return <p className="muted small">Loading…</p>;
  const players = game.memberIds.filter((uid) => uid !== game.gmId && game.members[uid]?.role !== "gm");
  if (!players.length) return <p className="muted small">No players yet.</p>;
  return (
    <ul className="plain sz-answer-list">
      {players.map((uid) => {
        const a = answers[uid];
        const n = answeredCount(questions, a);
        const name = game.members[uid]?.displayName || "A player";
        return (
          <li key={uid} className="sz-player">
            <details>
              <summary>
                <strong>{name}</strong> <span className="muted small">{n ? `${n} of ${questions.length} answered` : "Hasn't answered yet"}</span>
              </summary>
              {n > 0 && (
                <dl className="sz-qa">
                  {questions.map((q) =>
                    a?.answers[q.id] ? (
                      <div key={q.id}>
                        <dt>{q.text}</dt>
                        <dd>{a.answers[q.id]}</dd>
                      </div>
                    ) : null,
                  )}
                </dl>
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}
