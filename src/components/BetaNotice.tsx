import { useState } from "react";
import { FlaskConical, X } from "lucide-react";
import { CHANGELOG_URL } from "./Footer.tsx";
import { ReportProblem } from "./ReportProblem.tsx";

const KEY = "solp-beta-notice";

/** The front page's open-beta note. Closing it hides it on this device until the next release. */
export function BetaNotice() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === __APP_RELEASE__;
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, __APP_RELEASE__);
    } catch {
      // Private windows can refuse storage: it just shows again next visit.
    }
    setHidden(true);
  };
  return (
    <aside className="beta-notice" aria-label="Open beta">
      <FlaskConical aria-hidden="true" />
      <p>
        <strong>SoLP is in open beta.</strong> It's free, and it's still changing. Your games carry over to each update, but export a copy of your campaign now and then. Found something broken?{" "}
        <ReportProblem className="inline" />{" "}
        <a href={CHANGELOG_URL} target="_blank" rel="noreferrer">What's new</a>
      </p>
      <button type="button" className="icon" aria-label="Hide this note" onClick={close}>
        <X aria-hidden="true" />
      </button>
    </aside>
  );
}
