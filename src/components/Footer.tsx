import { Link } from "react-router-dom";
import { LEGAL_PAGES } from "../../shared/legal.ts";
import { ReportProblem } from "./ReportProblem.tsx";

/** Where SoLP's code is. The AGPL-3.0 (LICENSE) asks every copy run as a website to offer its source. */
export const SOURCE_URL = "https://github.com/AshtonWooster/SoLP";
/** Every release's changes (CHANGELOG.md). */
export const CHANGELOG_URL = `${SOURCE_URL}/blob/main/CHANGELOG.md`;

/** Legal links at the bottom of the account pages (not the board, GM or phone play screens). */
export function Footer({ build = false }: { build?: boolean }) {
  return (
    <footer className="site-footer">
      <nav aria-label="Legal">
        {LEGAL_PAGES.map((p) => (
          <Link key={p.path} to={p.path}>
            {p.title}
          </Link>
        ))}
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          Source code
        </a>
        <ReportProblem />
      </nav>
      {build && (
        <p className="build muted small">
          SoLP {__APP_RELEASE__} · build {__APP_VERSION__} · <a href={CHANGELOG_URL} target="_blank" rel="noreferrer">What's new</a>
        </p>
      )}
      <p className="muted small">SoLP is a fan-made table for the LoR PMTTRPG, open source under the AGPL-3.0. It isn't affiliated with or endorsed by Project Moon.</p>
    </footer>
  );
}
