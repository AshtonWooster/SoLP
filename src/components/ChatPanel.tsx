// The session chat (shared/chat.ts): everyone at the table in one stream, sitting above the log in
// the same space on the GM screen and the phone. It rides on the hosted table, like the log.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { CHAT_MAX, type ChatLine } from "../../shared/chat.ts";

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function ChatPanel({
  lines,
  me,
  onSend,
  onClear,
  className = "",
  emptyText = "No one has said anything yet. Say hello.",
  placeholder = "Say something to the table",
  title = "Chat",
}: {
  lines: ChatLine[] | undefined;
  me?: string;
  /** Sends a line; resolves false when it didn't go (the input keeps the text). */
  onSend?: (text: string) => boolean | Promise<boolean>;
  /** The GM clears the chat. */
  onClear?: () => void;
  className?: string;
  emptyText?: string;
  placeholder?: string;
  title?: string;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const all = lines ?? [];
  // Stay at the newest line unless the reader scrolled up to read older ones.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [all.length, all[all.length - 1]?.id]);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  const send = async () => {
    const said = text.trim();
    if (!said || !onSend || busy) return;
    setBusy(true);
    const ok = await onSend(said);
    setBusy(false);
    if (ok) {
      setText("");
      stick.current = true;
    }
  };
  return (
    <section className={"chat-panel " + className} aria-label={title}>
      <div className="chat-head">
        <h3>{title}</h3>
        {onClear && all.length > 0 && (
          <button type="button" className="link small" onClick={onClear}>
            Clear
          </button>
        )}
      </div>
      <ol
        className="chat-lines"
        ref={list}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {all.length === 0 && <li className="muted small chat-empty">{emptyText}</li>}
        {all.map((l) => (
          <li key={l.id} className={"chat-line" + (l.by === me ? " by-me" : "") + (l.gm ? " by-gm" : "")}>
            <span className="chat-who" style={l.color ? { color: l.color } : undefined}>
              {l.name}
              {l.gm && <span className="chat-gm"> GM</span>}
            </span>
            <span className="chat-time muted">{timeOf(l.at)}</span>
            <span className="chat-text">{l.text}</span>
          </li>
        ))}
      </ol>
      {onSend && (
        <form
          className="chat-say"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input
            aria-label="Chat message"
            placeholder={placeholder}
            value={text}
            maxLength={CHAT_MAX}
            enterKeyHint="send"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="icon go" aria-label="Send" disabled={!text.trim() || busy}>
            <Send aria-hidden="true" />
          </button>
        </form>
      )}
    </section>
  );
}

/** How long a chat line stays on the shared board. */
const BOARD_CHAT_MS = 45_000;

/**
 * The shared board's view of the chat: the newest few lines, over the corner of the map, gone after a
 * while. `offset` is the host's clock minus this screen's, so lines age alike everywhere.
 */
export function BoardChat({ lines, offset = 0 }: { lines: ChatLine[] | undefined; offset?: number }) {
  const [now, setNow] = useState(() => Date.now());
  const newest = lines?.at(-1)?.at ?? 0;
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [newest]);
  const shown = (lines ?? []).filter((l) => now + offset - l.at < BOARD_CHAT_MS).slice(-3);
  if (!shown.length) return null;
  return (
    <ol className="board-chat" aria-label="Chat" aria-live="polite">
      {shown.map((l) => (
        <li key={l.id}>
          <span className="chat-who" style={l.color ? { color: l.color } : undefined}>
            {l.name}
          </span>
          {l.text}
        </li>
      ))}
    </ol>
  );
}
