// The Rules quick reference (shared/rulesRef.ts): a searchable panel with the ruleset's Acts, and
// links from keywords in the log, on Pages and in Effects. The index is a static file built from the
// ruleset, loaded the first time it's needed, so it costs no database reads.
//
// <RulesProvider> goes around a screen: it loads the index, draws the panel when it's open, and
// lets <RulesText> anywhere inside turn keywords into links. Tapping one shows a quick look at it
// (the first lines of the rule, or a status effect's text) with a way into the whole reference.
// With the reference turned off (a player's phone while the GM hasn't allowed it) only the game's
// status effects link, since players see those on their tokens anyway. Without a provider
// <RulesText> is plain text.
import { BookOpen, X } from "lucide-react";
import { createContext, Fragment, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { EffectDef } from "../../../shared/effects.ts";
import {
  linkKeywords,
  type RulesBlock,
  type RulesIndex,
  type RulesInline,
  searchRules,
  actOf,
  sectionById,
  peekText,
  withEffectKeywords,
} from "../../../shared/rulesRef.ts";
import { useDrag } from "../drag.ts";
import { LibraryStatusIcon } from "../effects/StatusIcons.tsx";
import { effectText } from "../effects/EffectBuilder.tsx";
import { Overlay } from "../player/Overlay.tsx";

let loading: Promise<RulesIndex> | null = null;
/** The index, fetched once per visit as its own file (so it isn't in the app's main download). */
export function loadRulesIndex(): Promise<RulesIndex> {
  loading ??= import("../../rules/rules-index.json").then((m) => m.default as RulesIndex);
  return loading;
}

interface RulesValue {
  /** Keyword → "section id" or "effect:<id>"; null until the index loads. Only effects while `full` is off. */
  keywords: Record<string, string> | null;
  /** The whole reference is on (the panel, the Rules button, rule links); off: status effects only. */
  full: boolean;
  /** Shows a quick look at a keyword's rule or effect, beside the link tapped. */
  peek: (to: string, from: DOMRect) => void;
  /** Opens the panel at a section or an effect ("" for the contents). */
  open: (to?: string) => void;
  close: () => void;
  isOpen: boolean;
}

const RulesContext = createContext<RulesValue | null>(null);
export const useRules = () => useContext(RulesContext);

/**
 * Makes the reference available to everything inside. `enabled` false gives plain text and no
 * panel. `shell` is how the panel shows: "float" beside the GM's map, "overlay" full screen on a phone.
 */
export function RulesProvider({
  enabled,
  effects,
  shell,
  children,
}: {
  enabled: boolean;
  effects: Record<string, EffectDef>;
  shell: "float" | "overlay";
  children: ReactNode;
}) {
  const [index, setIndex] = useState<RulesIndex | null>(null);
  const [error, setError] = useState("");
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || index) return;
    let live = true;
    loadRulesIndex().then(
      (i) => live && setIndex(i),
      () => live && setError("Couldn't load the rules reference. Check your connection and try again."),
    );
    return () => {
      live = false;
    };
  }, [enabled, index]);
  const [peeking, setPeeking] = useState<{ to: string; from: DOMRect } | null>(null);
  // With the reference off, the game's status effects still link (their text is on every token).
  const keywords = useMemo(() => (enabled ? (index ? withEffectKeywords(index.keywords, effects) : null) : withEffectKeywords({}, effects)), [enabled, index, effects]);
  const value = useMemo<RulesValue>(
    () => ({ keywords, full: enabled, peek: (to, from) => setPeeking({ to, from }), open: (to = "") => (setPeeking(null), setAt(to)), close: () => setAt(null), isOpen: at !== null }),
    [enabled, keywords, at],
  );
  return (
    <RulesContext.Provider value={value}>
      {children}
      {peeking && (
        <RulesPeek
          to={peeking.to}
          from={peeking.from}
          index={index}
          effects={effects}
          onOpen={enabled ? () => value.open(peeking.to) : undefined}
          onClose={() => setPeeking(null)}
        />
      )}
      {enabled && at !== null && (
        <RulesShell shell={shell} onClose={() => setAt(null)}>
          {index ? <RulesPanel index={index} effects={effects} keywords={keywords!} at={at} onGo={setAt} /> : <p className={error ? "error" : "muted"}>{error || "Loading…"}</p>}
        </RulesShell>
      )}
    </RulesContext.Provider>
  );
}

/**
 * The whole ruleset as part of a page (the Help page's Rules), not a popup: the same contents,
 * search and sections as the panel, with the built-in Status effects. `at` is the section open
 * ("" for the contents), so the page can keep it in the address.
 */
export function RulesBook({ effects, at, onGo }: { effects: Record<string, EffectDef>; at: string; onGo: (to: string) => void }) {
  const [index, setIndex] = useState<RulesIndex | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    loadRulesIndex().then(
      (i) => live && setIndex(i),
      () => live && setError("Couldn't load the rules. Check your connection and try again."),
    );
    return () => {
      live = false;
    };
  }, []);
  const keywords = useMemo(() => (index ? withEffectKeywords(index.keywords, effects) : null), [index, effects]);
  return (
    <div className="rules-book">
      {index && keywords ? <RulesPanel index={index} effects={effects} keywords={keywords} at={at} onGo={onGo} autoFocus={false} /> : <p className={error ? "error" : "muted"}>{error || "Loading the rules…"}</p>}
    </div>
  );
}

function RulesShell({ shell, onClose, children }: { shell: "float" | "overlay"; onClose: () => void; children: ReactNode }) {
  const drag = useDrag<HTMLDivElement>();
  useEffect(() => {
    if (shell !== "float") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".overlay") && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shell, onClose]);
  if (shell === "overlay") {
    return (
      <Overlay title="Rules" onClose={onClose}>
        <div className="rules-overlay">{children}</div>
      </Overlay>
    );
  }
  return (
    <div className="rules-float" role="dialog" aria-label="Rules reference" ref={drag.ref} style={drag.style}>
      <header className="popup-head" {...drag.handle}>
        <strong>Rules</strong>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="popup-body">{children}</div>
    </div>
  );
}

/** A button that opens (or closes) the reference; nothing when it's off. */
export function RulesButton({ className, icon, rail }: { className?: string; icon?: boolean; rail?: boolean }) {
  const rules = useRules();
  if (!rules?.full) return null;
  return (
    <button type="button" className={(className ?? "") + (rules.isOpen ? " on" : "")} aria-pressed={rules.isOpen} aria-label={rail ? "Rules" : undefined} onClick={() => (rules.isOpen ? rules.close() : rules.open())}>
      {icon && <BookOpen aria-hidden="true" />}
      {rail ? (
        <span className="rail-tip" aria-hidden="true">
          Rules
        </span>
      ) : (
        <span className="act-label">Rules</span>
      )}
    </button>
  );
}

/** Text with its keywords as links to the reference; plain text where the reference is off. */
export function RulesText({ text, except }: { text: string; except?: string }) {
  const rules = useRules();
  if (!rules?.keywords || !text) return <>{text}</>;
  return (
    <>
      {linkKeywords(text, rules.keywords).map((p, i) =>
        p.to && p.to !== except ? (
          <button
            key={i}
            type="button"
            className="rules-link"
            title="What's this?"
            onClick={(e) => {
              // A keyword on a Page in the hand shouldn't also pick the Page.
              e.stopPropagation();
              // Inside the reference itself a link goes straight there; anywhere else, a quick look first.
              if (rules.isOpen && (e.currentTarget as HTMLElement).closest(".rules-panel")) rules.open(p.to);
              else rules.peek(p.to!, (e.currentTarget as HTMLElement).getBoundingClientRect());
            }}
          >
            {p.text}
          </button>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

// ---- The quick look ----

/** A small card beside a tapped keyword: what it is, in a few lines, and a way into the whole rule. */
function RulesPeek({ to, from, index, effects, onOpen, onClose }: { to: string; from: DOMRect; index: RulesIndex | null; effects: Record<string, EffectDef>; onOpen?: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: from.left, top: from.bottom + 6 });
  // Kept on screen: under the word, or above it when there's no room below.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, from.left));
    const below = from.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, from.top - h - 6) : below;
    setPos({ left, top });
  }, [from, to]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", onKey, true);
    // Next tick, so the tap that opened it doesn't close it.
    const timer = setTimeout(() => window.addEventListener("pointerdown", onDown, true));
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [onClose]);
  let title = "";
  let body = "";
  let icon: ReactNode = null;
  if (to.startsWith("effect:")) {
    const id = to.slice(7);
    const def = effects[id];
    title = def?.name ?? "Status effect";
    body = def ? effectText(def, effects) || def.note || "No rules written for it yet." : "That effect isn't in this game's library any more.";
    if (def) icon = <LibraryStatusIcon id={id} def={def} size={22} />;
  } else {
    const section = index ? sectionById(index, to) : undefined;
    title = section?.title ?? "Rules";
    body = section ? peekText(section.text) || "Open the rules to read it." : "Loading…";
  }
  return createPortal(
    <div ref={box} className="rules-peek" role="dialog" aria-label={title} style={{ left: pos.left, top: pos.top }}>
      <header className="rules-peek-head">
        {icon}
        <strong>{title}</strong>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>
      <p className="rules-peek-body pre">{body}</p>
      {onOpen && (
        <button type="button" className="link small" onClick={onOpen}>
          <BookOpen aria-hidden="true" /> Open in the rules
        </button>
      )}
    </div>,
    document.body,
  );
}

// ---- The panel ----

function RulesPanel({ index, effects, keywords, at, onGo, autoFocus = true }: { index: RulesIndex; effects: Record<string, EffectDef>; keywords: Record<string, string>; at: string; onGo: (to: string) => void; autoFocus?: boolean }) {
  const [query, setQuery] = useState("");
  const [back, setBack] = useState<string[]>([]);
  const prev = useRef(at);
  // Opening a link (from the log, or inside the panel) clears the search and remembers where you were.
  useEffect(() => {
    if (prev.current !== at) {
      setBack((b) => [...b, prev.current].slice(-20));
      prev.current = at;
      setQuery("");
    }
  }, [at]);
  const goBack = () => {
    const to = back[back.length - 1] ?? "";
    setBack((b) => b.slice(0, -1));
    prev.current = to;
    onGo(to);
  };
  const statuses = useMemo(
    () =>
      Object.entries(effects)
        .filter(([, d]) => d.kind === "status")
        .sort(([, a], [, b]) => a.name.localeCompare(b.name)),
    [effects],
  );
  const q = query.trim().toLowerCase();
  const hits = useMemo(() => (q ? searchRules(index, q) : []), [index, q]);
  const effectHits = q ? statuses.filter(([, d]) => d.name.toLowerCase().includes(q)) : [];

  return (
    <div className="rules-panel">
      <div className="rules-search-row">
        {(at || back.length > 0) && !q && (
          <button type="button" className="icon" aria-label="Back" title="Back" onClick={goBack}>
            ‹
          </button>
        )}
        <input type="search" className="rules-search" placeholder="Search the rules (Panic, Cover, Light…)" aria-label="Search the rules" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus={autoFocus} />
      </div>
      {q ? (
        <ul className="rules-hits">
          {effectHits.map(([id, d]) => (
            <li key={id}>
              <button type="button" className="rules-hit" onClick={() => onGo(`effect:${id}`)}>
                <strong>{d.name}</strong>
                <span className="muted small">Status effect</span>
              </button>
            </li>
          ))}
          {hits.map((h) => (
            <li key={h.section.id}>
              <button type="button" className="rules-hit" onClick={() => onGo(h.section.id)}>
                <strong>{h.section.title}</strong>
                <span className="muted small">{h.act && h.act.id !== h.section.id ? h.act.title : "Act"}</span>
                {h.section.text && <span className="rules-snippet small">{snippet(h.section.text, q)}</span>}
              </button>
            </li>
          ))}
          {!hits.length && !effectHits.length && <li className="muted">Nothing in the rules matches “{query.trim()}”.</li>}
        </ul>
      ) : at.startsWith("effect:") ? (
        <EffectEntry id={at.slice(7)} effects={effects} />
      ) : at ? (
        <SectionView index={index} id={at} keywords={keywords} onGo={onGo} />
      ) : (
        <Contents index={index} statuses={statuses} onGo={onGo} />
      )}
      <p className="muted small rules-source">
        From the ruleset at{" "}
        <a href={`https://github.com/${index.source.repo}/blob/main/${index.source.path}`} target="_blank" rel="noreferrer noopener">
          {index.source.repo}
        </a>
      </p>
    </div>
  );
}

/** The words around the first match, so a result shows why it matched. */
function snippet(text: string, q: string): string {
  const at = text.toLowerCase().indexOf(q.split(" ")[0]);
  if (at < 0) return text.slice(0, 110) + (text.length > 110 ? "…" : "");
  const from = Math.max(0, at - 40);
  return (from ? "…" : "") + text.slice(from, at + 80).trim() + (at + 80 < text.length ? "…" : "");
}

function Contents({ index, statuses, onGo }: { index: RulesIndex; statuses: [string, EffectDef][]; onGo: (to: string) => void }) {
  const acts = index.sections.filter((s) => s.level === 2);
  return (
    <div className="rules-contents">
      {acts.map((act) => {
        const under = index.sections.filter((s) => s.parent === act.id);
        return (
          <details key={act.id}>
            <summary>{act.title}</summary>
            <ul>
              {!under.length && <li className="muted small">Nothing written yet.</li>}
              {under.map((s) => (
                <li key={s.id}>
                  <button type="button" className="link rules-toc-link" onClick={() => onGo(s.id)}>
                    {s.title}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      {statuses.length > 0 && (
        <details>
          <summary>Status effects in this game</summary>
          <ul className="rules-status-list">
            {statuses.map(([id, d]) => (
              <li key={id}>
                <button type="button" className="link rules-toc-link" onClick={() => onGo(`effect:${id}`)}>
                  <LibraryStatusIcon id={id} def={d} size={20} /> {d.name}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * A section of the rules, shown with the whole Act it's in on one page: the Act's own text, then every
 * heading under it in order. Opening a heading inside an Act (from a keyword, search or the contents)
 * opens its Act and scrolls to it.
 */
function SectionView({ index, id, keywords, onGo }: { index: RulesIndex; id: string; keywords: Record<string, string>; onGo: (to: string) => void }) {
  const s = sectionById(index, id);
  const act = s ? actOf(index, id) : undefined;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const top = ref.current;
    if (!top) return;
    const target = act && act.id !== id ? top.querySelector<HTMLElement>(`[data-rules-id="${CSS.escape(id)}"]`) : null;
    if (target) {
      target.scrollIntoView?.({ block: "start" });
      return;
    }
    // A new Act starts at the top, search box included.
    // On the Help page the book is part of the page, so the page scrolls back to it instead.
    const box = top.closest(".popup-body, .overlay-body");
    if (box) box.scrollTo?.({ top: 0 });
    else top.closest(".rules-book")?.scrollIntoView?.({ block: "nearest" });
  }, [id, act]);
  if (!s || !act) return <p className="muted">That part of the rules isn't in this version of the ruleset.</p>;
  return (
    <article className="rules-section rules-act" ref={ref}>
      <nav className="rules-crumbs small" aria-label="Where this is">
        <button type="button" className="link" onClick={() => onGo("")}>
          Contents
        </button>
        <span className="muted"> › </span>
      </nav>
      <h3 data-rules-id={act.id}>{act.title}</h3>
      {act.blocks.length > 0 && <Blocks blocks={act.blocks} self={act.id} keywords={keywords} />}
      <SubSections index={index} parent={act.id} keywords={keywords} current={id} />
      {!act.blocks.length && !index.sections.some((x) => x.parent === act.id) && <p className="muted">Nothing written here yet.</p>}
    </article>
  );
}

/** Every heading under one, in order, with its text and the headings under it in turn. */
function SubSections({ index, parent, keywords, current }: { index: RulesIndex; parent: string; keywords: Record<string, string>; current: string }) {
  const under = index.sections.filter((x) => x.parent === parent);
  return (
    <>
      {under.map((u) => {
        const H = u.level <= 3 ? "h4" : "h5";
        return (
          <section key={u.id} className={"rules-sub" + (u.id === current ? " current" : "")} data-rules-id={u.id} aria-label={u.title}>
            <H>{u.title}</H>
            {u.blocks.length > 0 && <Blocks blocks={u.blocks} self={u.id} keywords={keywords} />}
            <SubSections index={index} parent={u.id} keywords={keywords} current={current} />
          </section>
        );
      })}
    </>
  );
}

function EffectEntry({ id, effects }: { id: string; effects: Record<string, EffectDef> }) {
  const def = effects[id];
  if (!def) return <p className="muted">That effect isn't in this game's library any more.</p>;
  return (
    <article className="rules-section">
      <nav className="rules-crumbs small muted">Status effects in this game</nav>
      <h3 className="rules-effect-title">
        <LibraryStatusIcon id={id} def={def} size={28} /> {def.name}
      </h3>
      <p className="pre">{effectText(def, effects) || "No rules written for it yet."}</p>
    </article>
  );
}

// ---- Drawing the ruleset's text ----

function Blocks({ blocks, self, keywords }: { blocks: RulesBlock[]; self: string; keywords: Record<string, string> }) {
  return (
    <>
      {blocks.map((b, i) => {
        const ins = (c: RulesInline[]) => <Inlines parts={c} self={self} />;
        switch (b.t) {
          case "p":
            return <p key={i}>{ins(b.c)}</p>;
          case "quote":
            return (
              <div key={i} className="rules-quote">
                <Blocks blocks={b.c} self={self} keywords={keywords} />
              </div>
            );
          case "list": {
            const L = b.ordered ? "ol" : "ul";
            return (
              <L key={i}>
                {b.items.map((it, k) => (
                  <li key={k}>
                    {ins(it.c)}
                    {it.sub.length > 0 && <Blocks blocks={it.sub} self={self} keywords={keywords} />}
                  </li>
                ))}
              </L>
            );
          }
          case "table":
            return (
              <div key={i} className="rules-table-wrap">
                <table className="rules-table">
                  <thead>
                    <tr>
                      {b.head.map((c, k) => (
                        <th key={k}>{ins(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, k) => (
                      <tr key={k}>
                        {r.map((c, j) => (
                          <td key={j}>{ins(c)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}

/** The ruleset's inline text. Keywords in it link to other sections, never to the one you're reading. */
function Inlines({ parts, self }: { parts: RulesInline[]; self: string }) {
  return (
    <>
      {parts.map((p, i) => {
        switch (p.t) {
          case "text":
            return <RulesText key={i} text={p.text} except={self} />;
          case "code":
            return <code key={i}>{p.text}</code>;
          case "b":
            return (
              <strong key={i}>
                <Inlines parts={p.c} self={self} />
              </strong>
            );
          case "i":
            return (
              <em key={i}>
                <Inlines parts={p.c} self={self} />
              </em>
            );
        }
      })}
    </>
  );
}
