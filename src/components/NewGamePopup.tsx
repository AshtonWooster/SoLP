// The New Game tile's popup. Join takes an invite code; Create walks the GM through the game
// (name, description, image), then its Game settings, then makes it in one call and shows the invite.
import { ChevronLeft, Crown, DoorOpen } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { doc, updateDoc } from "firebase/firestore";
import { newGameSettings, type SettingsPreset, type SwitchKey } from "../../shared/gameSettings.ts";
import { inviteLink } from "../../shared/invites.ts";
import { cleanDescription, GAME_DESCRIPTION_MAX, GAME_NAME_MAX } from "../../shared/newGame.ts";
import type { GameDoc, GmMeta } from "../../shared/types.ts";
import { useDoc } from "../api.ts";
import { createGameFn, db, friendlyError } from "../firebase.ts";
import { canResize, type ImageCrop } from "../imageSize.ts";
import { CopyButton } from "./CopyButton.tsx";
import { Presets, SwitchList } from "./GameSwitches.tsx";
import { ImageEditor } from "./ImageEditor.tsx";
import { IMAGE_ACCEPT, IMAGE_TYPES, uploadImage } from "./ImageUpload.tsx";
import { Overlay } from "./player/Overlay.tsx";
import { StableLabel } from "./StableLabel.tsx";

type Step = "game" | "settings" | "invite";

const STEPS: { key: Step; label: string }[] = [
  { key: "game", label: "Your game" },
  { key: "settings", label: "Settings" },
  { key: "invite", label: "Invite players" },
];

/** The cover image the GM picked, kept here until the game exists to upload it to. */
interface PickedImage {
  file: File;
  crop?: ImageCrop;
  preview: string;
}

/** Step 1: the name, a description and the cover image. */
function GameStep({ name, setName, about, setAbout, image, setImage }: { name: string; setName: (v: string) => void; about: string; setAbout: (v: string) => void; image?: PickedImage; setImage: (v?: PickedImage) => void }) {
  const [framing, setFraming] = useState<File | null>(null);
  const [error, setError] = useState("");
  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError("Pick a PNG, JPEG, GIF or WebP image.");
    setError("");
    // GIFs skip framing so they keep animating, as everywhere else.
    if (canResize(file.type)) setFraming(file);
    else setImage({ file, preview: URL.createObjectURL(file) });
  };
  return (
    <div className="new-game-about">
      <label className="field">
        <span>Name</span>
        <input placeholder="Game name" aria-label="Game name" value={name} onChange={(e) => setName(e.target.value)} maxLength={GAME_NAME_MAX} required autoFocus />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea
          aria-label="Game description"
          rows={4}
          maxLength={GAME_DESCRIPTION_MAX}
          placeholder="A few lines for your players: the setting, the tone, when you play."
          value={about}
          onChange={(e) => setAbout(e.target.value)}
        />
        <span className="muted small">Shown on the game's page. Optional.</span>
      </label>
      <div className="field new-game-image">
        <span>Image</span>
        <div className="image-upload cover">
          <label className="image-preview pickable" title={image ? "Change game image" : "Add game image"}>
            {image ? <img src={image.preview} alt="" /> : <span className="muted small">Tap to add game image</span>}
            <input
              type="file"
              accept={IMAGE_ACCEPT}
              hidden
              aria-label="Game image"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                pick(file);
              }}
            />
          </label>
          <div className="image-actions">
            {image && (
              <button type="button" className="link" onClick={() => setImage(undefined)}>
                Remove
              </button>
            )}
            {error && <span className="error small">{error}</span>}
          </div>
        </div>
        <span className="muted small">Behind the game's box on everyone's front page, and at the top of its page. Optional.</span>
      </div>
      {framing && (
        <ImageEditor
          file={framing}
          kind="gameCover"
          onCancel={() => setFraming(null)}
          onDone={(crop) => {
            setImage({ file: framing, crop, preview: URL.createObjectURL(framing) });
            setFraming(null);
          }}
        />
      )}
    </div>
  );
}

/** Step 3: the new game's invite code and link, to send to players. */
function InviteStep({ gameId, name, note }: { gameId: string; name: string; note: string }) {
  const meta = useDoc<GmMeta>(`games/${gameId}/gm/meta`);
  const code = meta.data?.inviteCode;
  const link = inviteLink(location.origin, code);
  return (
    <div className="new-game-invite">
      <p>
        <strong>{name}</strong> is ready. Send your players the code or the link: they join from the New Game tile, or by opening the link.
      </p>
      <div className="new-game-code">
        <span className="muted small">Invite code</span>
        <strong className="invite-code">{code ?? "…"}</strong>
        {code && <CopyButton text={code} label="Copy code" />}
      </div>
      {link && (
        <p className="muted row wrap new-game-link">
          <a href={link}>{link}</a>
          <CopyButton text={link} label="Copy link" />
        </p>
      )}
      <p className="muted small">You'll find both again in Game settings, with your players once they join.</p>
      {note && (
        <p className="error small" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

/** Making a game, one step at a time; nothing is saved until Create game. */
function CreateGame({ onBack, onMade, onOpen }: { onBack: () => void; onMade: (gameId: string) => void; onOpen: (gameId: string) => void }) {
  const [step, setStep] = useState<Step>("game");
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [image, setImage] = useState<PickedImage>();
  const [switches, setSwitches] = useState<Partial<Record<SwitchKey, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ id: string; note: string }>();
  // The switches show through the same parts as Game settings, on a game made of the choices so far.
  const draft = useMemo(() => ({ settings: newGameSettings(switches) }) as GameDoc, [switches]);
  useEffect(() => {
    if (image) return () => URL.revokeObjectURL(image.preview);
  }, [image]);

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await createGameFn({ name: name.trim(), description: cleanDescription(about) || undefined, switches: switches as Record<string, boolean> });
      // The image goes under the game's own folder, so it waits for the game.
      let note = "";
      if (image) {
        try {
          const url = await uploadImage(`games/${data.id}/assets/cover`, image.file, "gameCover", image.crop);
          await updateDoc(doc(db, "games", data.id), { image: url });
        } catch (err) {
          note = `The game was made, but its image didn't upload (${friendlyError(err)}). Add it in Game settings.`;
        }
      }
      onMade(data.id);
      setMade({ id: data.id, note });
      setStep("invite");
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  };
  const next = (e: FormEvent) => {
    e.preventDefault();
    if (step === "game" && name.trim()) setStep("settings");
    else if (step === "settings" && !busy) void create();
  };
  const at = STEPS.findIndex((s) => s.key === step);

  return (
    <form className="new-game-create" onSubmit={next}>
      <ol className="new-game-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s.key} className={i === at ? "current" : i < at ? "done" : undefined} aria-current={i === at ? "step" : undefined}>
            <span className="new-game-step-n">{i + 1}</span> {s.label}
          </li>
        ))}
      </ol>
      <div className="new-game-step-body">
        {step === "game" && <GameStep name={name} setName={setName} about={about} setAbout={setAbout} image={image} setImage={setImage} />}
        {step === "settings" && (
          <div className="new-game-settings">
            <p className="muted small">Everything here can change later in Game settings.</p>
            <Presets game={draft} onApply={(p: SettingsPreset) => setSwitches((s) => ({ ...s, ...p.values }))} />
            <SwitchList game={draft} onSet={(key, on) => setSwitches((s) => ({ ...s, [key]: on }))} />
          </div>
        )}
        {step === "invite" && made && <InviteStep gameId={made.id} name={name.trim()} note={made.note} />}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row-between new-game-foot">
        {step === "game" && (
          <button type="button" className="link new-game-back" onClick={onBack}>
            <ChevronLeft aria-hidden="true" /> Back
          </button>
        )}
        {step === "settings" && (
          <button type="button" className="link new-game-back" onClick={() => setStep("game")} disabled={busy}>
            <ChevronLeft aria-hidden="true" /> Back
          </button>
        )}
        {step === "game" && (
          <button type="submit" disabled={!name.trim()}>
            Next: settings
          </button>
        )}
        {step === "settings" && (
          <button type="submit" disabled={busy}>
            <StableLabel labels={["Create game", "Creating…"]} show={busy ? 1 : 0} />
          </button>
        )}
        {step === "invite" && made && (
          <>
            <span />
            <button type="button" onClick={() => onOpen(made.id)}>
              Open the game
            </button>
          </>
        )}
      </div>
    </form>
  );
}

/** The New Game tile's popup: pick Create or Join. Closing it after making a game opens that game. */
export function NewGamePopup({ onClose, start }: { onClose: () => void; start?: "create" | "join" }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"create" | "join" | undefined>(start);
  const [code, setCode] = useState("");
  const [madeId, setMadeId] = useState<string>();

  const join = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/join/${encodeURIComponent(code.trim().toUpperCase())}`);
  };
  const close = (gameId = madeId) => (gameId ? navigate(`/games/${gameId}`) : onClose());

  return (
    <Overlay title={mode === "create" ? "Create a game" : mode === "join" ? "Join a game" : "New Game"} onClose={() => close()} className={mode === "create" ? "wide" : undefined}>
      <div className="new-game">
        {!mode && (
          <div className="new-game-choices">
            <button type="button" className="new-game-choice gilt-corners" onClick={() => setMode("create")}>
              <Crown className="new-game-icon" aria-hidden="true" />
              <strong>Create a game</strong>
              <span className="muted small">Start a new campaign. You'll be its GM.</span>
            </button>
            <button type="button" className="new-game-choice gilt-corners" onClick={() => setMode("join")}>
              <DoorOpen className="new-game-icon" aria-hidden="true" />
              <strong>Join a game</strong>
              <span className="muted small">Enter the invite code your GM sent you.</span>
            </button>
          </div>
        )}
        {mode === "create" && <CreateGame onBack={() => setMode(undefined)} onMade={setMadeId} onOpen={(id) => close(id)} />}
        {mode === "join" && (
          <form className="stack" onSubmit={join}>
            <p className="muted">Your GM finds the code in Game settings. An invite link works too: just open it.</p>
            <input className="invite-code-input" placeholder="Invite code" aria-label="Invite code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} required autoFocus autoCapitalize="characters" autoComplete="off" />
            <div className="row-between">
              <button type="button" className="link new-game-back" onClick={() => setMode(undefined)}>
                <ChevronLeft aria-hidden="true" /> Back
              </button>
              <button>Join</button>
            </div>
          </form>
        )}
      </div>
    </Overlay>
  );
}
