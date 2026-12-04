import { CircleUserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { frameById, frameGeometry, markAngles, ringColor, TOKEN_FRAMES, TOKEN_SIZE, type TokenFrame, type TokenFrameId } from "../../shared/tokenMaker.ts";
import { friendlyError } from "../firebase.ts";
import { canResize, type ImageCrop, resizeImage } from "../imageSize.ts";
import { ImageEditor } from "./ImageEditor.tsx";
import { IMAGE_ACCEPT, IMAGE_TYPES, uploadImage } from "./ImageUpload.tsx";
import { useDialogFocus } from "./useDialogFocus.ts";

const FRAME_KEY = "solp.tokenFrame";

/** Draw a round token: the picture clipped to a circle, then the frame's rings and marks. */
export function drawToken(canvas: HTMLCanvasElement, picture: CanvasImageSource, frame: TokenFrame, color: string, size = TOKEN_SIZE) {
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d")!;
  const k = frameGeometry(frame, size);
  g.clearRect(0, 0, size, size);
  g.save();
  g.beginPath();
  g.arc(k.centre, k.centre, k.pictureRadius, 0, Math.PI * 2);
  g.clip();
  g.drawImage(picture, 0, 0, size, size);
  g.restore();
  if (frame.inner) {
    g.strokeStyle = frame.inner;
    g.lineWidth = k.innerWidth;
    g.beginPath();
    g.arc(k.centre, k.centre, k.innerRadius, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = color;
  g.lineWidth = k.ringWidth;
  if (frame.marks === "dashes") g.setLineDash([k.ringWidth * 2.2, k.ringWidth * 0.6]);
  g.beginPath();
  g.arc(k.centre, k.centre, k.ringRadius, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  // A dark hairline outside the ring, so it reads on any map.
  g.strokeStyle = "#000000aa";
  g.lineWidth = Math.max(1, size / 256);
  g.beginPath();
  g.arc(k.centre, k.centre, k.ringRadius + k.ringWidth / 2, 0, Math.PI * 2);
  g.stroke();
  const outerR = k.ringRadius + k.ringWidth / 2;
  for (const a of markAngles(frame.marks)) {
    const x = k.centre + Math.cos(a) * k.ringRadius;
    const y = k.centre + Math.sin(a) * k.ringRadius;
    g.fillStyle = frame.marks === "studs" ? frame.inner ?? "#000" : color;
    if (frame.marks === "notches") {
      // A diamond sticking out of the ring.
      const s = k.ringWidth * 0.9;
      g.save();
      g.translate(x, y);
      g.rotate(a + Math.PI / 4);
      g.fillRect(-s / 2, -s / 2, s, s);
      g.strokeStyle = "#000000aa";
      g.lineWidth = Math.max(1, size / 256);
      g.strokeRect(-s / 2, -s / 2, s, s);
      g.restore();
    } else if (frame.marks === "ticks") {
      g.strokeStyle = frame.inner ?? "#000";
      g.lineWidth = Math.max(1, k.ringWidth / 5);
      g.beginPath();
      g.moveTo(k.centre + Math.cos(a) * (outerR - k.ringWidth), k.centre + Math.sin(a) * (outerR - k.ringWidth));
      g.lineTo(k.centre + Math.cos(a) * outerR, k.centre + Math.sin(a) * outerR);
      g.stroke();
    } else if (frame.marks === "brackets") {
      // A short arc just outside the ring at each diagonal.
      g.strokeStyle = color;
      g.lineWidth = k.ringWidth / 2;
      g.beginPath();
      g.arc(k.centre, k.centre, outerR + k.ringWidth * 0.1, a - 0.22, a + 0.22);
      g.stroke();
    } else if (frame.marks === "studs") {
      g.beginPath();
      g.arc(x, y, k.ringWidth * 0.22, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/**
 * "Make a token": pick a picture, frame it in a circle, choose a frame (a plain ring in any colour or
 * one of the themes'), and upload the round token as an ordinary portrait image.
 */
export function TokenMakerButton({ folder, onMade, label = "Make a token…", defaultColor }: { folder: string; onMade: (url: string, name: string) => void; label?: string; defaultColor?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState("");
  const close = () => {
    picture?.close();
    setPicture(null);
    setFile(null);
  };
  const framed = async (crop: ImageCrop | undefined) => {
    if (!file) return;
    try {
      const blob = await resizeImage(file, "portrait", crop);
      setPicture(await createImageBitmap(blob));
    } catch (e) {
      setError(friendlyError(e));
      setFile(null);
    }
  };
  return (
    <>
      <label className="button-like token-maker-open" title="Make a round, framed token from any picture">
        <CircleUserRound aria-hidden="true" /> {label}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          aria-label={label.replace("…", "")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            setError("");
            if (!f) return;
            if (!IMAGE_TYPES.includes(f.type) || !canResize(f.type)) return setError("Pick a PNG, JPEG or WebP picture.");
            setFile(f);
          }}
        />
      </label>
      {error && <span className="error small">{error}</span>}
      {file && !picture && <ImageEditor file={file} kind="portrait" title="Frame the face" onDone={(crop) => void framed(crop)} onCancel={close} />}
      {file && picture && (
        <TokenDialog
          picture={picture}
          name={file.name}
          folder={folder}
          defaultColor={defaultColor}
          onCancel={close}
          onMade={(url) => {
            const name = file.name;
            close();
            onMade(url, name);
          }}
        />
      )}
    </>
  );
}

function TokenDialog({ picture, name, folder, defaultColor, onCancel, onMade }: { picture: ImageBitmap; name: string; folder: string; defaultColor?: string; onCancel: () => void; onMade: (url: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box);
  const preview = useRef<HTMLCanvasElement>(null);
  const [frameId, setFrameId] = useState<TokenFrameId>(() => {
    try {
      return frameById(localStorage.getItem(FRAME_KEY) ?? undefined).id;
    } catch {
      return "ring";
    }
  });
  const [picked, setPicked] = useState(defaultColor && /^#[0-9a-f]{6}$/i.test(defaultColor) ? defaultColor : "#cfa64e");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const frame = frameById(frameId);
  const color = ringColor(frame, picked);
  useEffect(() => {
    if (preview.current) drawToken(preview.current, picture, frame, color);
  }, [picture, frame, color]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const make = async () => {
    setBusy(true);
    setError("");
    try {
      try {
        localStorage.setItem(FRAME_KEY, frameId);
      } catch {
        /* private window */
      }
      const canvas = document.createElement("canvas");
      drawToken(canvas, picture, frame, color);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.9));
      if (!blob) throw new Error("The token couldn't be made.");
      const base = name.replace(/\.[a-z0-9]+$/i, "");
      const ext = blob.type === "image/webp" ? "webp" : "png";
      onMade(await uploadImage(folder, new File([blob], `${base} token.${ext}`, { type: blob.type }), "portrait"));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Make a token">
      <div className="overlay-box token-maker" ref={box}>
        <div className="overlay-head">
          <h2>Make a token</h2>
          <button className="icon" aria-label="Close" onClick={onCancel} disabled={busy}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body">
          <div className="token-maker-body">
            <canvas ref={preview} className="token-maker-preview" aria-label={`Your token with the ${frame.label} frame`} />
            <div className="token-maker-frames" role="radiogroup" aria-label="Frame">
              {TOKEN_FRAMES.map((f) => (
                <button key={f.id} role="radio" aria-checked={f.id === frameId} className={f.id === frameId ? "on" : ""} onClick={() => setFrameId(f.id)}>
                  <span className="swatch" style={{ background: f.id === "ring" ? picked : f.color }} /> {f.label}
                </button>
              ))}
              {frame.id === "ring" && (
                <label className="inline">
                  Colour <input type="color" value={picked} onChange={(e) => setPicked(e.target.value)} aria-label="Ring colour" />
                </label>
              )}
            </div>
          </div>
          {error && <p className="error small">{error}</p>}
          <div className="row">
            <button className="big-button" onClick={make} disabled={busy}>
              {busy ? "Uploading…" : "Use this token"}
            </button>
            <span className="muted small">Saved as a 512-pixel picture (about 50 to 150 KB).</span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
