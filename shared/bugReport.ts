// "Report a problem": a GitHub issue filled in with what helps fix it: the build, the page, the
// browser and the last few errors this tab saw. Nothing is sent anywhere until the person submits
// the issue on GitHub themselves, and they see all of it first. No account details are included,
// and links and email addresses in error text are blanked out.

export const ISSUES_URL = "https://github.com/AshtonWooster/SoLP/issues/new";

/** Errors kept per tab, newest last. */
export const MAX_ERRORS = 8;

export interface LoggedError {
  at: number;
  message: string;
  /** The first lines of the stack, where there is one. */
  where?: string;
}

/** Takes out what could identify someone or open their files: links (with their tokens) and email addresses. */
export function redact(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, "[link]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .slice(0, 500);
}

/** Adds an error to a tab's list: the same message twice in a row counts once, and only the newest are kept. */
export function recordError(list: LoggedError[], e: { message?: unknown; stack?: unknown }, at: number): LoggedError[] {
  const message = redact(typeof e.message === "string" && e.message ? e.message : "Unknown error");
  if (list.length && list[list.length - 1].message === message) return list;
  const where = typeof e.stack === "string" ? redact(e.stack.split("\n").slice(1, 4).map((l) => l.trim()).join(" | ")) : undefined;
  return [...list, { at, message, ...(where ? { where } : {}) }].slice(-MAX_ERRORS);
}

export interface ReportDetails {
  version: string;
  /** The page's path, without its query string. */
  page: string;
  browser: string;
  errors: LoggedError[];
}

/** The issue's text: a few headings to fill in, then the details. */
export function reportBody(d: ReportDetails): string {
  const errs = d.errors.length
    ? d.errors.map((e) => `- ${new Date(e.at).toISOString().slice(11, 19)} ${e.message}${e.where ? `\n  at ${e.where}` : ""}`).join("\n")
    : "None this visit.";
  return [
    "**What happened?**",
    "",
    "",
    "**What did you expect?**",
    "",
    "",
    "**Steps to make it happen again**",
    "1. ",
    "",
    "---",
    `Build: ${d.version}`,
    `Page: ${redact(d.page.split("?")[0])}`,
    `Browser: ${d.browser.slice(0, 200)}`,
    "Recent errors:",
    errs,
  ].join("\n");
}

/** A link to a new GitHub issue with the report filled in (kept under GitHub's link length limit). */
export function reportUrl(d: ReportDetails, title = "Problem: "): string {
  let errors = d.errors;
  for (;;) {
    const url = `${ISSUES_URL}?labels=bug&title=${encodeURIComponent(title)}&body=${encodeURIComponent(reportBody({ ...d, errors }))}`;
    if (url.length <= 7000 || !errors.length) return url;
    errors = errors.slice(1);
  }
}
