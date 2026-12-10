// An entry's tags (shared/libraryBrowse.ts): words that group entries across folders.
import { Tag, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { LibraryEntry } from "../../../shared/library.ts";
import { allTags, cleanTag, cleanTags, MAX_TAGS } from "../../../shared/libraryBrowse.ts";

/** Adds and removes an entry's tags; suggests tags the library already uses. */
export function TagsField({ tags, entries, onChange }: { tags: string[]; entries: Record<string, LibraryEntry>; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const known = useMemo(() => allTags(entries).map((t) => t.tag), [entries]);
  const add = (raw: string) => {
    const t = cleanTag(raw);
    setText("");
    if (!t) return;
    onChange(cleanTags([...tags, t]));
  };
  const full = tags.length >= MAX_TAGS;
  return (
    <div className="lib-tags-field">
      <span className="muted small">
        <Tag aria-hidden="true" /> Tags
      </span>
      {tags.map((t) => (
        <span key={t} className="lib-tag">
          #{t}
          <button type="button" className="lib-tag-x" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
      {!full && (
        <input
          aria-label="Add a tag"
          placeholder="Add a tag…"
          list="lib-known-tags"
          value={text}
          maxLength={40}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(",")) add(v.slice(0, -1));
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && tags.length) onChange(tags.slice(0, -1));
          }}
          onBlur={() => text.trim() && add(text)}
        />
      )}
      <datalist id="lib-known-tags">
        {known
          .filter((k) => !tags.some((t) => t.toLowerCase() === k.toLowerCase()))
          .map((k) => (
            <option key={k} value={k} />
          ))}
      </datalist>
    </div>
  );
}
