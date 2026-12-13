// Learn (shared/lessons.ts): the list of lessons, and one lesson at a time with its step card on the
// left and its practice table, lab or editor on the right. Lessons run in this tab only: they read
// nothing from the database, and the only write is a gear lesson's "Keep it", if you press it.
import { ArrowLeft, ArrowRight, BookOpen, Check as CheckIcon, Circle, GraduationCap, RotateCcw, Sparkles, Wand2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PRESET_EFFECTS } from "../../shared/effects.ts";
import { lessonById, LESSONS, nextLesson, TRACKS, type Lesson, type LessonStep, type LessonWorld } from "../../shared/lessons.ts";
import { practiceAct, startPractice, type Practice } from "../../shared/practice.ts";
import { blankCharacter } from "../../shared/ruleset.ts";
import { sectionById, type RulesIndex } from "../../shared/rulesRef.ts";
import { LESSON_EFFECTS, SCENARIOS } from "../../shared/scenarios.ts";
import type { TableAction } from "../../shared/types.ts";
import { Footer } from "../components/Footer.tsx";
import { ArmorStage, CharacterStage, DeckStage, EnemyStage, newEnemyDraft, newPracticeArmor, newPracticeWeapon, PageStage, sampleWeapon, WeaponStage } from "../components/learn/GearStages.tsx";
import { AnatomyStage, ClashStage, DamageStage, ResourcesStage } from "../components/learn/LabStages.tsx";
import { TableStage } from "../components/learn/TableStage.tsx";
import { loadRulesIndex, RulesProvider, RulesText, useRules } from "../components/rules/RulesRef.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { markLessonDone, resetLessons, useLessonProgress } from "../learn.ts";

const EFFECTS = { ...PRESET_EFFECTS, ...LESSON_EFFECTS };

export function Learn() {
  const { lesson: lessonId } = useParams();
  const lesson = lessonById(lessonId);
  useEffect(() => {
    document.title = lesson ? `${lesson.title} · Learn · SoLP` : "Learn · SoLP";
    return () => {
      document.title = "SoLP";
    };
  }, [lesson]);
  return (
    <RulesProvider enabled effects={EFFECTS} shell="float">
      <TopBar />
      {lesson ? <LessonPlayer key={lesson.id} lesson={lesson} /> : <LearnHome />}
      <Footer />
    </RulesProvider>
  );
}

// ---- The list ----

function LearnHome() {
  const progress = useLessonProgress();
  const total = LESSONS.length;
  const done = progress.done.length;
  return (
    <main className="learn learn-home">
      <header className="help-hero">
        <p className="help-kicker">
          <span className="ornament" aria-hidden="true" />
          Learn
          <span className="ornament" aria-hidden="true" />
        </p>
        <h1>Learn by playing</h1>
        <p className="muted help-lede">Short, hands-on lessons on a practice table that runs the real rules. Nothing you do here touches your games.</p>
        <p className="learn-progress-line">
          <GraduationCap aria-hidden="true" /> {done} of {total} lessons done
          {done > 0 && (
            <button type="button" className="link small" onClick={resetLessons}>
              Reset
            </button>
          )}
        </p>
      </header>
      <div className="learn-tracks">
        {TRACKS.map((t) => (
          <section key={t.id} className={`panel learn-track learn-track-${t.id}`} aria-labelledby={`track-${t.id}`}>
            <h2 id={`track-${t.id}`}>{t.title}</h2>
            <p className="muted small">{t.blurb}</p>
            <ol className="learn-lesson-list">
              {LESSONS.filter((l) => l.track === t.id).map((l) => {
                const finished = progress.done.includes(l.id);
                return (
                  <li key={l.id}>
                    <Link to={`/learn/${l.id}`} className={"learn-lesson-link" + (finished ? " done" : "")}>
                      <span className="learn-lesson-mark" aria-hidden="true">
                        {finished ? <CheckIcon /> : <Circle />}
                      </span>
                      <span className="learn-lesson-text">
                        <strong>{l.title}</strong>
                        <span className="muted small">{l.blurb}</span>
                      </span>
                      <span className="muted small learn-minutes">{l.minutes} min</span>
                      <span className="sr-only">{finished ? "Done" : ""}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
      <p className="muted small learn-foot">
        Looking for where things are in the app? The <Link to="/help">guided tours in Help</Link> show you around. The full ruleset is in <Link to="/help/ruleset">Help</Link> too.
      </p>
    </main>
  );
}

// ---- One lesson ----

/** What a lesson starts with: a fresh table, or a fresh draft for its editor. */
function initialWorld(lesson: Lesson): LessonWorld {
  const w: LessonWorld = { events: [] };
  const s = lesson.stage.kind;
  if (s === "weapon") w.weapon = newPracticeWeapon();
  if (s === "page") w.weapon = sampleWeapon();
  if (s === "armor") w.armor = newPracticeArmor();
  if (s === "deck") {
    const c = blankCharacter("practice", "Rookie");
    c.weapons = [sampleWeapon()];
    w.character = c;
  }
  if (s === "character") w.character = blankCharacter("practice", "");
  if (s === "enemy") w.enemy = newEnemyDraft();
  return w;
}

function useRulesIndex(): RulesIndex | null {
  const [index, setIndex] = useState<RulesIndex | null>(null);
  useEffect(() => {
    let live = true;
    loadRulesIndex().then((i) => live && setIndex(i), () => {});
    return () => {
      live = false;
    };
  }, []);
  return index;
}

function LessonPlayer({ lesson }: { lesson: Lesson }) {
  const navigate = useNavigate();
  const [at, setAt] = useState(0);
  const [world, setWorldState] = useState<LessonWorld>(() => initialWorld(lesson));
  const [finished, setFinished] = useState(false);
  const practice = useRef<Practice | null>(null);
  const [table, setTable] = useState(() => {
    if (lesson.stage.kind !== "table") return undefined;
    practice.current = startPractice(SCENARIOS[lesson.stage.scenario]);
    return structuredClone(practice.current.table);
  });
  const [round, setRound] = useState(0);

  const emit = useCallback((e: string) => setWorldState((w) => (w.events.includes(e) ? w : { ...w, events: [...w.events, e] })), []);
  const setWorld = useCallback((patch: Partial<LessonWorld>) => setWorldState((w) => ({ ...w, ...patch })), []);
  const act = useCallback((a: TableAction) => {
    const p = practice.current;
    if (!p) return "No practice table here.";
    const err = practiceAct(p, a);
    setTable(structuredClone(p.table));
    return err;
  }, []);
  const reset = () => {
    if (lesson.stage.kind !== "table") return;
    practice.current = startPractice(SCENARIOS[lesson.stage.scenario]);
    setTable(structuredClone(practice.current.table));
    setRound((n) => n + 1);
    setAt(0);
  };

  const live: LessonWorld = useMemo(() => ({ ...world, table }), [world, table]);
  const step = lesson.steps[at];
  const doneHere = !step.goal || step.goal.done(live);
  const last = at === lesson.steps.length - 1;
  const track = TRACKS.find((t) => t.id === lesson.track)!;
  const next = nextLesson(lesson.id);

  const finish = () => {
    markLessonDone(lesson.id);
    setFinished(true);
  };

  return (
    <main className="learn learn-lesson">
      <header className="learn-head">
        <p className="help-crumbs">
          <Link to="/learn">Learn</Link> <span aria-hidden="true">›</span> {track.title}
        </p>
        <h1>{lesson.title}</h1>
        <ol className="learn-dots" aria-label={`Step ${at + 1} of ${lesson.steps.length}`}>
          {lesson.steps.map((s, i) => (
            <li key={i} className={(i < at ? "past" : i === at ? "now" : "") + (s.goal?.done(live) ? " met" : "")} aria-current={i === at ? "step" : undefined}>
              <span className="sr-only">{s.title}</span>
            </li>
          ))}
        </ol>
      </header>
      <div className={`learn-split stage-${lesson.stage.kind}`}>
        <aside className="panel learn-coach" aria-live="polite">
          {finished ? (
            <Finished lesson={lesson} next={next} onAgain={() => navigate(0)} />
          ) : (
            <StepCard
              key={at}
              step={step}
              index={at}
              count={lesson.steps.length}
              done={doneHere}
              live={live}
              onSolve={
                step.goal?.solve && table && !doneHere
                  ? () => {
                      for (const a of step.goal!.solve!(practice.current!.table)) act(a);
                    }
                  : undefined
              }
              onButton={act}
              onBack={at > 0 ? () => setAt(at - 1) : undefined}
              onNext={last ? finish : () => setAt(at + 1)}
              last={last}
            />
          )}
        </aside>
        <section className="panel learn-stage" aria-label="Practice">
          {lesson.stage.kind === "resources" && <ResourcesStage emit={emit} />}
          {lesson.stage.kind === "anatomy" && <AnatomyStage emit={emit} />}
          {lesson.stage.kind === "clash" && <ClashStage emit={emit} />}
          {lesson.stage.kind === "damage" && <DamageStage emit={emit} />}
          {lesson.stage.kind === "table" && practice.current && table && <TableStage key={round} practice={practice.current} table={table} act={act} onReset={reset} />}
          {lesson.stage.kind === "weapon" && <WeaponStage world={world} setWorld={setWorld} emit={emit} />}
          {lesson.stage.kind === "armor" && <ArmorStage world={world} setWorld={setWorld} emit={emit} />}
          {lesson.stage.kind === "page" && <PageStage world={world} setWorld={setWorld} emit={emit} />}
          {lesson.stage.kind === "deck" && <DeckStage world={world} setWorld={setWorld} emit={emit} />}
          {lesson.stage.kind === "character" && <CharacterStage world={world} setWorld={setWorld} emit={emit} />}
          {lesson.stage.kind === "enemy" && <EnemyStage world={world} setWorld={setWorld} emit={emit} />}
        </section>
      </div>
    </main>
  );
}

function RuleLink({ id }: { id: string }) {
  const rules = useRules();
  const index = useRulesIndex();
  const section = index ? sectionById(index, id) : undefined;
  if (!rules?.full) return null;
  return (
    <button type="button" className="link learn-rule" onClick={() => rules.open(id)}>
      <BookOpen aria-hidden="true" /> Read the rule{section ? `: ${section.title}` : ""}
    </button>
  );
}

function StepCard({
  step,
  index,
  count,
  done,
  onSolve,
  onButton,
  onBack,
  onNext,
  last,
}: {
  step: LessonStep;
  index: number;
  count: number;
  done: boolean;
  live: LessonWorld;
  onSolve?: () => void;
  onButton: (a: TableAction) => void;
  onBack?: () => void;
  onNext: () => void;
  last: boolean;
}) {
  const [answer, setAnswer] = useState<number | null>(null);
  return (
    <div className="learn-step">
      <p className="learn-step-count muted small">
        Step {index + 1} of {count}
      </p>
      <h2>{step.title}</h2>
      <p className="learn-body">
        <RulesText text={step.body} />
      </p>
      {step.rule && <RuleLink id={step.rule} />}
      {step.buttons && (
        <div className="learn-lab-buttons">
          {step.buttons.map((b) => (
            <button key={b.label} type="button" className={done ? "" : "primary"} onClick={() => onButton(b.action)}>
              {b.label}
            </button>
          ))}
        </div>
      )}
      {step.goal && (
        <div className={"learn-goal" + (done ? " met" : "")}>
          <span className="learn-goal-mark" aria-hidden="true">
            {done ? <CheckIcon /> : <Sparkles />}
          </span>
          <span>
            <strong>{done ? "Done" : "Your turn"}</strong>
            <span className="small">{step.goal.hint}</span>
          </span>
          {onSolve && (
            <button type="button" className="link small learn-solve" onClick={onSolve}>
              <Wand2 aria-hidden="true" /> Do it for me
            </button>
          )}
        </div>
      )}
      {step.check && (
        <fieldset className="learn-check-q">
          <legend>{step.check.question}</legend>
          <div className="learn-options">
            {step.check.options.map((o, i) => (
              <button
                key={o}
                type="button"
                className={answer === null ? "" : i === step.check!.answer ? "right" : i === answer ? "wrong" : ""}
                aria-pressed={answer === i}
                onClick={() => setAnswer(i)}
              >
                {o}
              </button>
            ))}
          </div>
          {answer !== null && (
            <p className="small" role="status">
              <strong>{answer === step.check.answer ? "Right." : "Not quite."}</strong> {step.check.why}
            </p>
          )}
        </fieldset>
      )}
      <div className="learn-nav">
        <button type="button" onClick={onBack} disabled={!onBack}>
          <ArrowLeft aria-hidden="true" /> Back
        </button>
        <button type="button" className="primary" onClick={onNext} disabled={!done} title={done ? undefined : "Do the step first"}>
          {last ? "Finish" : "Next"} <ArrowRight aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function Finished({ lesson, next, onAgain }: { lesson: Lesson; next?: Lesson; onAgain: () => void }) {
  return (
    <div className="learn-step learn-finished">
      <p className="learn-finished-mark" aria-hidden="true">
        <CheckIcon />
      </p>
      <h2>Lesson done</h2>
      <p>You finished {lesson.title}. It's ticked off on this device.</p>
      <div className="learn-nav">
        <button type="button" onClick={onAgain}>
          <RotateCcw aria-hidden="true" /> Again
        </button>
        {next ? (
          <Link className="button primary" to={`/learn/${next.id}`}>
            Next: {next.title} <ArrowRight aria-hidden="true" />
          </Link>
        ) : (
          <Link className="button primary" to="/learn">
            All lessons <ArrowRight aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
