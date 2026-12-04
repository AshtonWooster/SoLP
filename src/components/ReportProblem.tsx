import { useState } from "react";
import { Bug } from "lucide-react";
import { reportBody, reportUrl, type ReportDetails } from "../../shared/bugReport.ts";
import { recentErrors } from "../errorLog.ts";

const details = (): ReportDetails => ({ version: `${__APP_RELEASE__} (build ${__APP_VERSION__})`, page: location.pathname, browser: navigator.userAgent, errors: recentErrors() });

/**
 * "Report a problem": opens a GitHub issue filled in with the build, page, browser and recent errors,
 * which the person reads and submits themselves. "Copy details" is for anyone without a GitHub account.
 */
export function ReportProblem({ className = "" }: { className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard?.writeText(reportBody(details())).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <span className={"report-problem " + className}>
      <a href={reportUrl(details())} target="_blank" rel="noreferrer" onClick={(e) => (e.currentTarget.href = reportUrl(details()))}>
        <Bug aria-hidden="true" /> Report a problem
      </a>
      <button type="button" className="link small" onClick={copy}>
        {copied ? "Copied" : "Copy details"}
      </button>
    </span>
  );
}
