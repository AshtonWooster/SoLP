// The Discord part of Game settings (shared/discord.ts): connect a webhook, then pick which events
// post. Off until a GM pastes a webhook; each event is off until turned on. GMs and co-GMs both can.
import { type FormEvent, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { DISCORD_EVENTS, discordConnected, discordEventPatch, discordSettings } from "../../shared/discord.ts";
import type { GameDoc } from "../../shared/types.ts";
import { db, discordConnectFn, friendlyError } from "../firebase.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { Toggle } from "./GameSwitches.tsx";
import { StableLabel } from "./StableLabel.tsx";

export function DiscordSection({ gameId, game }: { gameId: string; game: GameDoc }) {
  const d = discordSettings(game);
  const connected = discordConnected(game);
  const [url, setUrl] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote("");
    try {
      const { data } = await discordConnectFn({ gameId, url });
      setUrl("");
      setReplacing(false);
      setNote(`Connected to "${data.webhook}". A test post is in the channel. Now pick what posts.`);
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy(false);
  };
  const disconnect = async () => {
    setNote("");
    try {
      await discordConnectFn({ gameId, url: null });
      setNote("Disconnected. Nothing posts to Discord now.");
    } catch (err) {
      setNote(friendlyError(err));
    }
  };
  const set = async (patch: Record<string, boolean>) => {
    try {
      await updateDoc(doc(db, "games", gameId), patch);
    } catch (err) {
      setNote(friendlyError(err));
    }
  };

  return (
    <section className="panel settings-section discord-settings" aria-label="Discord">
      <h2>Discord</h2>
      <p className="muted small">
        Post game moments to a Discord channel you pick. What posts leaves Seed of Light: anyone in that channel can read it, and you can't take it back from here. Private messages, your notes and anything hidden never post. Players see which events post, and each can keep their character out.
      </p>
      {connected && !replacing ? (
        <div className="row wrap discord-connected">
          <span className="chip static ok">Connected</span>
          <span>
            Webhook <strong>{d.webhook || "Webhook"}</strong>
          </span>
          <span className="row wrap settings-player-actions">
            <button type="button" className="small" onClick={() => (setReplacing(true), setNote(""))}>
              Change webhook
            </button>
            <ConfirmButton className="small danger" confirmLabel="Disconnect?" confirmHint="Nothing posts until a GM connects one again." ms={4000} onConfirm={disconnect}>
              Disconnect
            </ConfirmButton>
          </span>
        </div>
      ) : (
        <form className="discord-connect" onSubmit={connect}>
          <label className="field">
            <span>Webhook URL</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label="Discord webhook URL"
              placeholder="https://discord.com/api/webhooks/…"
              value={url}
              onChange={(e) => (setUrl(e.target.value), setNote(""))}
              required
            />
          </label>
          <p className="muted small">
            In Discord: channel settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. It's kept on the server: nobody can read it back here, you included.
          </p>
          <div className="row wrap">
            <button type="submit" className="go" disabled={busy || !url.trim()}>
              <StableLabel labels={["Connect", "Connecting…"]} show={busy ? 1 : 0} />
            </button>
            {replacing && (
              <button type="button" onClick={() => (setReplacing(false), setUrl(""))}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {note && (
        <p className="muted settings-note" role="status">
          {note}
        </p>
      )}
      {connected && (
        <div className="settings-switch-list" aria-label="What posts to Discord">
          {DISCORD_EVENTS.map((e) => (
            <div key={e.key}>
              <Toggle label={e.label} hint={e.hint} on={d.events?.[e.key] === true} onChange={(on) => set(discordEventPatch(e.key, on))} />
              {e.key === "start" && d.events?.start === true && (
                <Toggle nested label="Mention @here" hint="Everyone in the channel gets a notification when the game starts." on={d.mentionHere === true} onChange={(on) => set({ "settings.discord.mentionHere": on })} />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
