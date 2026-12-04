// The watch link on the Game settings page, while "Spectator link" is on (shared/watch.ts).
import { useEffect, useState } from "react";
import { watchLinks } from "../../shared/watch.ts";
import { currentWatchCode, makeWatchLink, removeWatchLink } from "../watch.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { CopyButton } from "./CopyButton.tsx";

export function WatchLinkSection({ gameId }: { gameId: string }) {
  const [code, setCode] = useState<string | undefined | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    currentWatchCode(gameId).then(setCode, () => setCode(undefined));
  }, [gameId]);
  const run = async (fn: () => Promise<void>) => {
    try {
      setError("");
      await fn();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const links = code ? watchLinks(window.location.origin, code) : undefined;
  return (
    <section className="panel settings-section watch-link" aria-label="Spectator link">
      <h2>Spectator link</h2>
      {code === null ? (
        <p className="muted small">Loading…</p>
      ) : links ? (
        <>
          <p className="muted small">Anyone with these links can watch, without an account, while your GM screen is open. They see only what the board shows.</p>
          <div className="watch-row">
            <span className="small">Watch the board</span>
            <code className="watch-url">{links.board}</code>
            <CopyButton text={links.board} />
          </div>
          <div className="watch-row">
            <span className="small">Stream overlay</span>
            <code className="watch-url">{links.overlay}</code>
            <CopyButton text={links.overlay} />
          </div>
          <p className="muted small">For OBS: add a Browser source with the overlay link, sized 1920×1080. Its background is see-through.</p>
          <div className="row">
            <ConfirmButton onConfirm={() => run(async () => setCode(await makeWatchLink(gameId, code)))} confirmLabel="Sure?" confirmHint="The old links stop working" title="Make new links; the old ones stop working">
              New link
            </ConfirmButton>
            <ConfirmButton onConfirm={() => run(async () => (await removeWatchLink(gameId, code!), setCode(undefined)))} confirmLabel="Sure?" confirmHint="Spectators can't open it any more" title="Turn the links off">
              Turn off the link
            </ConfirmButton>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => run(async () => setCode(await makeWatchLink(gameId)))}>
          Make a watch link
        </button>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}
