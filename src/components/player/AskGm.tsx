// "Ask the GM" on the phone (shared/questions.ts): a short question, and the GM's answers to the
// ones asked before. The answers come back on the table this phone already receives.
import { useState } from "react";
import { MAX_QUESTION_LENGTH, MAX_WAITING_PER_PLAYER, type GmQuestion } from "../../../shared/questions.ts";
import type { TableAction } from "../../../shared/types.ts";
import { useT } from "../../i18n/index.ts";

export function AskGm({ questions, online, act }: { questions: GmQuestion[]; online: boolean; act: (a: TableAction) => Promise<boolean> }) {
  const t = useT();
  const [text, setText] = useState("");
  const waiting = questions.filter((q) => q.answer === undefined).length;
  const full = waiting >= MAX_WAITING_PER_PLAYER;
  return (
    <div className="ask-gm">
      <form
        className="ask-gm-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim() && (await act({ type: "askGm", text }))) setText("");
        }}
      >
        <textarea
          value={text}
          maxLength={MAX_QUESTION_LENGTH}
          rows={3}
          placeholder={t("ask.placeholder")}
          aria-label={t("ask.question")}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="big-button" disabled={!online || !text.trim() || full}>
          {t("ask.send")}
        </button>
        {full && <p className="muted small">{t("ask.full")}</p>}
      </form>
      {questions.length > 0 && (
        <ul className="plain ask-gm-list">
          {[...questions].reverse().map((q) => (
            <li key={q.id} className={"ask-gm-item" + (q.answer !== undefined ? " answered" : "")}>
              <div className="small">{q.text}</div>
              {q.answer !== undefined ? (
                <div className="ask-gm-answer">
                  <strong>{t("ask.gmSays")}</strong> {q.answer}
                </div>
              ) : (
                <div className="muted small">{t("ask.waiting")}</div>
              )}
              <button type="button" className="link small" onClick={() => void act({ type: "dismissQuestion", questionId: q.id })}>
                {t("ask.clear")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Answers this phone hasn't shown yet, for a toast when one arrives. */
export function newAnswers(questions: GmQuestion[] | undefined, seen: ReadonlySet<string>): GmQuestion[] {
  return (questions ?? []).filter((q) => q.answer !== undefined && !seen.has(q.id));
}
