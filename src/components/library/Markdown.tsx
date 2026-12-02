import type { ReactNode } from "react";
import { type Block, type Inline, type LibraryEntry, parseMarkdown, resolveLink } from "../../../shared/library.ts";

/**
 * Draws a library document from its Markdown as React elements (never as HTML), so nothing in a
 * document can run. [[Links]] open the entry they name. For the GM (`markMissing`), a link to no
 * entry shows struck through; for players it's plain text, so a link to something not shared with
 * them gives nothing away.
 */
export function Markdown({ body, entries, onOpen, markMissing }: { body: string; entries?: Record<string, LibraryEntry>; onOpen?: (id: string) => void; markMissing?: boolean }) {
  const blocks = parseMarkdown(body);
  if (!blocks.length) return <p className="muted">Nothing written yet.</p>;
  return <div className="lib-markdown">{blocks.map((b, i) => block(b, i, entries, onOpen, !!markMissing))}</div>;
}

function block(b: Block, key: number, entries: Record<string, LibraryEntry> | undefined, onOpen: ((id: string) => void) | undefined, mark: boolean): ReactNode {
  const ins = (parts: Inline[]) => inline(parts, entries, onOpen, mark);
  switch (b.t) {
    case "heading": {
      const H = (["h2", "h3", "h4"] as const)[b.level - 1];
      return <H key={key}>{ins(b.children)}</H>;
    }
    case "paragraph":
      return <p key={key}>{ins(b.children)}</p>;
    case "quote":
      return <blockquote key={key}>{ins(b.children)}</blockquote>;
    case "list": {
      const L = b.ordered ? "ol" : "ul";
      return (
        <L key={key}>
          {b.items.map((it, i) => (
            <li key={i}>{ins(it)}</li>
          ))}
        </L>
      );
    }
    case "image":
      return <img key={key} src={b.src} alt={b.alt} loading="lazy" />;
    case "rule":
      return <hr key={key} />;
  }
}

function inline(parts: Inline[], entries: Record<string, LibraryEntry> | undefined, onOpen: ((id: string) => void) | undefined, mark: boolean): ReactNode[] {
  return parts.map((p, i) => {
    switch (p.t) {
      case "text":
        return p.text;
      case "code":
        return <code key={i}>{p.text}</code>;
      case "bold":
        return <strong key={i}>{inline(p.children, entries, onOpen, mark)}</strong>;
      case "italic":
        return <em key={i}>{inline(p.children, entries, onOpen, mark)}</em>;
      case "link":
        return (
          <a key={i} href={p.href} target="_blank" rel="noreferrer noopener">
            {inline(p.children, entries, onOpen, mark)}
          </a>
        );
      case "entry": {
        const id = entries ? resolveLink(entries, p.name) : undefined;
        return id && onOpen ? (
          <button key={i} type="button" className="link lib-entry-link" onClick={() => onOpen(id)}>
            {p.name}
          </button>
        ) : id ? (
          p.name
        ) : mark ? (
          <span key={i} className="lib-entry-link missing" title="No entry with this name">
            {p.name}
          </span>
        ) : (
          p.name
        );
      }
    }
  });
}
