import { Plus, X } from "lucide-react";
import { LOOK_NAME_MAX, MAX_LOOKS, USUAL_LOOK, type TokenLook } from "../../shared/tokenLooks.ts";
import { IMAGE_ACCEPT, useImageUpload } from "./ImageUpload.tsx";

/**
 * A character's extra token looks (bleeding, angry…): a picture and a name each. The character
 * sheet and the GM's character editor both use it; the token can switch between them at the table.
 */
export function LooksEditor({
  folder,
  looks = [],
  portrait,
  onChange,
  readOnly,
}: {
  folder: string;
  looks?: TokenLook[];
  /** The usual portrait, shown first so it's clear the looks are extra. */
  portrait?: string;
  onChange: (looks: TokenLook[]) => void;
  readOnly?: boolean;
}) {
  const nextName = () => `Look ${looks.length + 1}`;
  const { busy, error, pick, editor } = useImageUpload(folder, "portrait", (url) => onChange([...looks, { name: nextName(), url }].slice(0, MAX_LOOKS)));
  if (readOnly && !looks.length) return null;
  const set = (i: number, name: string) => onChange(looks.map((l, j) => (j === i ? { ...l, name: name.slice(0, LOOK_NAME_MAX) } : l)));
  return (
    <section className="token-looks" aria-label="Token looks">
      <div className="token-looks-head">
        <strong>Token looks</strong>
        <span className="muted small">{readOnly ? "Pictures this token can switch to." : "Other pictures for the token, like Bleeding or Angry. Switch at the table."}</span>
      </div>
      <ul className="token-looks-list">
        <li className="token-look usual">
          <span className="token-look-pic">{portrait ? <img src={portrait} alt="" /> : <span aria-hidden="true">—</span>}</span>
          <span className="token-look-name muted small">{USUAL_LOOK}</span>
        </li>
        {looks.map((l, i) => (
          <li className="token-look" key={l.url + i}>
            <span className="token-look-pic">
              <img src={l.url} alt="" />
            </span>
            {readOnly ? (
              <span className="token-look-name small">{l.name}</span>
            ) : (
              <>
                <input className="token-look-name" aria-label={`Look ${i + 1} name`} value={l.name} maxLength={LOOK_NAME_MAX} onChange={(e) => set(i, e.target.value)} onBlur={(e) => !e.target.value.trim() && set(i, `Look ${i + 1}`)} />
                <button type="button" className="icon-button token-look-remove" aria-label={`Remove ${l.name || `look ${i + 1}`}`} title="Remove" onClick={() => onChange(looks.filter((_, j) => j !== i))}>
                  <X size={14} aria-hidden="true" />
                </button>
              </>
            )}
          </li>
        ))}
        {!readOnly && looks.length < MAX_LOOKS && (
          <li className="token-look add">
            <label className={"token-look-pic pickable" + (busy ? " busy" : "")} title="Add a look">
              {busy ? <span className="small">…</span> : <Plus size={20} aria-hidden="true" />}
              <input
                type="file"
                accept={IMAGE_ACCEPT}
                hidden
                aria-label="Add a token look"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  pick(file);
                }}
              />
            </label>
            <span className="token-look-name muted small">{busy ? "Uploading…" : "Add a look"}</span>
          </li>
        )}
      </ul>
      {error && <span className="error small">{error}</span>}
      {editor}
    </section>
  );
}

/** Round buttons to switch a token's picture between its looks (the first is the usual portrait). */
export function LookSwitcher({ looks, current = 0, color, onPick, disabled }: { looks: TokenLook[]; current?: number; color?: string; onPick: (look: number) => void; disabled?: boolean }) {
  return (
    <div className="look-switcher" role="group" aria-label="Token look">
      {looks.map((l, i) => (
        <button
          type="button"
          key={i}
          className={"look-option" + (i === current ? " on" : "")}
          aria-pressed={i === current}
          title={l.name}
          disabled={disabled}
          onClick={() => i !== current && onPick(i)}
        >
          <span className="look-pic" style={{ background: l.url ? `center / cover no-repeat url("${l.url}"), ${color ?? "transparent"}` : color }} />
          <span className="look-label">{l.name}</span>
        </button>
      ))}
    </div>
  );
}
