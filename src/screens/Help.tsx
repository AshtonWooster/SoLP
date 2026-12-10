import { BookOpen, ChevronLeft, ChevronRight, Compass, Crown, GraduationCap, LifeBuoy, Search, Smartphone, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { PRESET_EFFECTS } from "../../shared/effects.ts";
import { HELP_GROUPS, HELP_TOPICS, type HelpGroup, type HelpTopic, neighbours, RULES_TOPIC, searchHelp, topicById, topicsIn } from "../../shared/help.ts";
import type { LibraryEntry } from "../../shared/library.ts";
import { Footer } from "../components/Footer.tsx";
import { Markdown } from "../components/library/Markdown.tsx";
import { RulesBook } from "../components/rules/RulesRef.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { TOURS } from "../../shared/tours.ts";
import { LESSONS, TRACKS } from "../../shared/lessons.ts";
import { useLessonProgress } from "../learn.ts";
import { useAuth } from "../api.ts";
import { beginTour, useTours } from "../tours.tsx";

export const HELP_ICONS: Record<HelpGroup, LucideIcon> = { start: Compass, players: Smartphone, gms: Crown, rules: BookOpen, faq: LifeBuoy };

/** Every topic as a library entry, so [[Title]] in a topic's text links to that topic. */
const TOPIC_ENTRIES: Record<string, LibraryEntry> = Object.fromEntries(
  HELP_TOPICS.map((t) => [t.id, { kind: "doc", name: t.title, visibility: "all", sharedWith: [], createdAt: 0, updatedAt: 0 } satisfies LibraryEntry]),
);

/**
 * The top bar's Help (shared/help.ts): tutorials for players and GMs, how a tabletop RPG works,
 * the full ruleset, and common fixes. Static text, so it reads nothing from the database, and it
 * works logged out too.
 */
export function Help() {
  const { topic: topicId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const topic = topicById(topicId);
  const hits = useMemo(() => searchHelp(query), [query]);

  useEffect(() => {
    document.title = topic ? `${topic.title} · Help · SoLP` : "Help · SoLP";
    return () => {
      document.title = "SoLP";
    };
  }, [topic]);
  // A new topic starts at the top, and clears the search that led to it.
  useEffect(() => {
    window.scrollTo?.({ top: 0 });
    setQuery("");
  }, [topicId]);

  const open = (id: string) => navigate(`/help/${id}`);
  const searching = query.trim().length > 0;

  return (
    <>
      <TopBar />
      <main className={"help" + (topic ? " help-reading" : " help-home")}>
        <header className="help-hero">
          <p className="help-kicker">
            <span className="ornament" aria-hidden="true" />
            Help
            <span className="ornament" aria-hidden="true" />
          </p>
          {topic ? (
            <p className="help-crumbs">
              <Link to="/help">Help</Link> <span aria-hidden="true">›</span> {HELP_GROUPS.find((g) => g.id === topic.group)?.title}
            </p>
          ) : (
            <>
              <h1>How can we help?</h1>
              <p className="muted help-lede">Tutorials for players and GMs, how a tabletop RPG works, and the full ruleset.</p>
            </>
          )}
          <label className="help-search">
            <Search aria-hidden="true" />
            <input type="search" placeholder="Search help (combat, invite, Light…)" aria-label="Search help" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </header>

        {searching ? (
          <section className="help-results" aria-label="Search results">
            {hits.length ? (
              <ul className="help-topic-list">
                {hits.map((t) => (
                  <TopicLink key={t.id} t={t} />
                ))}
              </ul>
            ) : (
              <p className="muted">
                Nothing in Help matches “{query.trim()}”. Try the <Link to={`/help/${RULES_TOPIC}`}>ruleset</Link>, which has its own search.
              </p>
            )}
          </section>
        ) : topic ? (
          <div className="help-layout">
            <HelpNav current={topic.id} />
            <article className="panel help-article">
              <h1>{topic.title}</h1>
              <p className="muted help-blurb">{topic.blurb}</p>
              {topic.id === RULES_TOPIC ? (
                <RulesBook effects={PRESET_EFFECTS} at={params.get("s") ?? ""} onGo={(to) => setParams(to ? { s: to } : {})} />
              ) : (
                <Markdown body={topic.body} entries={TOPIC_ENTRIES} onOpen={open} />
              )}
              <PrevNext id={topic.id} />
            </article>
          </div>
        ) : (
          <>
          <LearnCard />
          <GuidedTours />
          <div className="help-groups">
            {HELP_GROUPS.map((g) => {
              const Icon = HELP_ICONS[g.id];
              return (
                <section key={g.id} className={`panel help-group help-group-${g.id}`}>
                  <h2>
                    <Icon className="help-group-icon" aria-hidden="true" />
                    {g.title}
                  </h2>
                  <p className="muted small">{g.blurb}</p>
                  <ul className="help-topic-list">
                    {topicsIn(g.id).map((t) => (
                      <TopicLink key={t.id} t={t} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}

/** The top of Help: the hands-on lessons (src/screens/Learn.tsx), one link per track. */
function LearnCard() {
  const progress = useLessonProgress();
  return (
    <section className="panel help-tours help-learn" aria-labelledby="help-learn-title">
      <div className="help-tours-head">
        <h2 id="help-learn-title">
          <GraduationCap className="help-group-icon" aria-hidden="true" />
          Learn by playing
        </h2>
        <p className="muted small">
          {LESSONS.length} short lessons on a practice table that runs the real rules: Clashes, Stagger, making gear, running a fight. {progress.done.length > 0 && `${progress.done.length} done on this device.`}
        </p>
      </div>
      <ul className="help-tour-list">
        {TRACKS.map((t) => (
          <li key={t.id} className="help-tour">
            <span className="help-tour-text">
              <strong>{t.title}</strong>
              <span className="muted small">{t.blurb}</span>
            </span>
            <Link className="button-like" to={`/learn/${LESSONS.find((l) => l.track === t.id && !progress.done.includes(l.id))?.id ?? ""}`}>
              {LESSONS.filter((l) => l.track === t.id).every((l) => progress.done.includes(l.id)) ? "Review" : "Start"}
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/learn" className="small">
        See every lesson
      </Link>
    </section>
  );
}

/** The top of Help: start (or retake) the Welcome tour and the player and GM walkthroughs. */
function GuidedTours() {
  const { user } = useAuth();
  const tours = useTours();
  const navigate = useNavigate();
  return (
    <section className="panel help-tours" aria-labelledby="help-tours-title">
      <div className="help-tours-head">
        <h2 id="help-tours-title">
          <Compass className="help-group-icon" aria-hidden="true" />
          Guided tours
        </h2>
        <p className="muted small">A spotlight walk through the app that follows you from page to page. Close it any time with ✕.</p>
      </div>
      <ul className="help-tour-list">
        {TOURS.map((t) => {
          const seen = tours.seen.includes(t.id);
          const going = tours.active?.tour === t.id;
          return (
            <li key={t.id} className="help-tour">
              <span className="help-tour-text">
                <strong>
                  {t.title}
                  {seen && !going && <span className="chip static ok">Taken</span>}
                  {going && <span className="chip static warn">In progress</span>}
                </strong>
                <span className="muted small">{t.blurb}</span>
              </span>
              {user && (
                <button
                  type="button"
                  className={seen ? "" : "primary"}
                  onClick={() => {
                    beginTour(t.id);
                    navigate("/");
                  }}
                >
                  {going ? "Start over" : seen ? "Take again" : "Start"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {user === null && (
        <p className="muted small">
          <Link to="/login">Log in</Link> or <Link to="/signup">make an account</Link> to take a tour.
        </p>
      )}
    </section>
  );
}

function TopicLink({ t }: { t: HelpTopic }) {
  return (
    <li>
      <Link to={`/help/${t.id}`} className="help-topic-link">
        <strong>{t.title}</strong>
        <span className="muted small">{t.blurb}</span>
      </Link>
    </li>
  );
}

/** Every topic, by group, beside the one being read. On a phone it folds into one line. */
function HelpNav({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [current]);
  return (
    <nav className={"help-nav" + (open ? " open" : "")} aria-label="Help topics">
      <button type="button" className="help-nav-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        All topics
      </button>
      <div className="help-nav-groups">
        {HELP_GROUPS.map((g) => {
          const Icon = HELP_ICONS[g.id];
          return (
            <div key={g.id} className="help-nav-group">
              <h2>
                <Icon aria-hidden="true" />
                {g.title}
              </h2>
              <ul>
                {topicsIn(g.id).map((t) => (
                  <li key={t.id}>
                    <NavLink to={`/help/${t.id}`} className="help-nav-link">
                      {t.title}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

function PrevNext({ id }: { id: string }) {
  const { prev, next } = neighbours(id);
  return (
    <nav className="help-prevnext" aria-label="More topics">
      {prev ? (
        <Link to={`/help/${prev.id}`} className="help-step prev">
          <ChevronLeft aria-hidden="true" />
          <span>
            <span className="muted small">Previous</span>
            {prev.title}
          </span>
        </Link>
      ) : (
        <span />
      )}
      {next && (
        <Link to={`/help/${next.id}`} className="help-step next">
          <span>
            <span className="muted small">Next</span>
            {next.title}
          </span>
          <ChevronRight aria-hidden="true" />
        </Link>
      )}
    </nav>
  );
}
