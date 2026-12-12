// "Share" on a character sheet: draws the character (shared/shareCard.ts) on a canvas in the current
// theme's colours, to save or copy as a picture, and gives the deck code (shared/deckCode.ts) to
// copy or paste. Everything happens on this device: nothing is uploaded or stored.
import { Copy, Download, Share2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Character } from "../../../shared/character.ts";
import { decodeDeck, deckCodeSummary, encodeDeck, withDeckCode, type DeckCodeData } from "../../../shared/deckCode.ts";
import type { StatFormulas } from "../../../shared/formulas.ts";
import { shareCardModel, type ShareCardModel, type ShareOptions } from "../../../shared/shareCard.ts";
import { toast } from "../feedback/toastStore.ts";
import { useDialogFocus } from "../useDialogFocus.ts";

export const SHARE_W = 1600;
export const SHARE_H = 900;

function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, d: string) => css.getPropertyValue(name).trim() || d;
  return {
    bg: v("--bg", "#100c09"),
    panel: v("--panel", "#1b140e"),
    line: v("--line", "#4b3922"),
    text: v("--text", "#eadcc0"),
    muted: v("--muted", "#9b8868"),
    accent: v("--accent", "#cfa64e"),
    hi: v("--accent-hi", v("--accent", "#f0d68e")),
    hp: v("--hp", "#c8483d"),
    stagger: v("--stagger", "#d9b13f"),
    sanity: v("--sanity", "#5f86c9"),
    light: v("--light", "#f3e3a2"),
    ok: v("--ok", "#8fb35a"),
    display: v("--f-display", "Georgia, serif"),
    body: v("--f-body", "system-ui, sans-serif"),
  };
}

/** Loads a picture for the canvas. Without CORS on the file's host it can't be drawn, so it resolves null. */
function loadImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
    setTimeout(() => resolve(null), 6000);
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** Text cut with "…" to fit a width. */
function fit(g: CanvasRenderingContext2D, text: string, w: number): string {
  if (g.measureText(text).width <= w) return text;
  let t = text;
  while (t.length > 1 && g.measureText(t + "…").width > w) t = t.slice(0, -1);
  return t + "…";
}

/** Chips in rows from (x, y) within width w; returns the y under the last row. */
function chips(g: CanvasRenderingContext2D, items: { text: string; color: string }[], x: number, y: number, w: number, font: string, fg: string): number {
  g.font = font;
  let cx = x;
  let cy = y;
  const h = 34;
  for (const it of items) {
    const tw = Math.min(w, g.measureText(it.text).width + 26);
    if (cx + tw > x + w) {
      cx = x;
      cy += h + 8;
    }
    roundRect(g, cx, cy, tw, h, h / 2);
    g.fillStyle = it.color + "22";
    g.fill();
    g.strokeStyle = it.color + "99";
    g.lineWidth = 1.5;
    g.stroke();
    g.fillStyle = fg;
    g.fillText(fit(g, it.text, tw - 26), cx + 13, cy + 23);
    cx += tw + 8;
  }
  return cy + h;
}

export async function drawShareCard(canvas: HTMLCanvasElement, m: ShareCardModel): Promise<void> {
  const k = themeColors();
  await document.fonts?.ready;
  const [portrait, ...arts] = await Promise.all([loadImage(m.portrait), ...m.pages.map((p) => loadImage(p.image))]);
  canvas.width = SHARE_W;
  canvas.height = SHARE_H;
  const g = canvas.getContext("2d")!;
  // Background and the double gilt rule of a book plate.
  const bg = g.createLinearGradient(0, 0, SHARE_W, SHARE_H);
  bg.addColorStop(0, k.panel);
  bg.addColorStop(1, k.bg);
  g.fillStyle = bg;
  g.fillRect(0, 0, SHARE_W, SHARE_H);
  g.strokeStyle = k.accent;
  g.lineWidth = 3;
  g.strokeRect(18, 18, SHARE_W - 36, SHARE_H - 36);
  g.globalAlpha = 0.35;
  g.lineWidth = 1;
  g.strokeRect(28, 28, SHARE_W - 56, SHARE_H - 56);
  g.globalAlpha = 1;

  const L = 64;
  g.fillStyle = k.accent;
  g.font = `600 22px ${k.body}`;
  g.fillText(m.title.toUpperCase().split("").join(String.fromCharCode(8202)), L, 82);

  // Portrait, or the first letter.
  const px = L;
  const py = 112;
  const pw = 300;
  const ph = 380;
  roundRect(g, px, py, pw, ph, 6);
  g.fillStyle = k.bg;
  g.fill();
  g.strokeStyle = k.line;
  g.lineWidth = 2;
  g.stroke();
  if (portrait) {
    g.save();
    roundRect(g, px, py, pw, ph, 6);
    g.clip();
    const s = Math.max(pw / portrait.width, ph / portrait.height);
    g.drawImage(portrait, px + (pw - portrait.width * s) / 2, py + (ph - portrait.height * s) / 2, portrait.width * s, portrait.height * s);
    g.restore();
  } else {
    g.fillStyle = k.line;
    g.font = `700 160px ${k.display}`;
    g.textAlign = "center";
    g.fillText(m.name.charAt(0).toUpperCase(), px + pw / 2, py + ph / 2 + 56);
    g.textAlign = "left";
  }

  // Name, details, resources, stats and tags.
  const X = px + pw + 44;
  const W = SHARE_W - X - L;
  g.fillStyle = k.hi;
  g.font = `700 68px ${k.display}`;
  g.fillText(fit(g, m.name, W), X, 178);
  g.fillStyle = k.muted;
  g.font = `400 26px ${k.body}`;
  if (m.subtitle) g.fillText(fit(g, m.subtitle, W), X, 222);
  let y = 262;
  if (m.resources.length) {
    const bw = (W - 3 * 24) / 4;
    const colors = { hp: k.hp, stagger: k.stagger, sanity: k.sanity, light: k.light };
    m.resources.forEach((r, i) => {
      const bx = X + i * (bw + 24);
      g.fillStyle = k.muted;
      g.font = `500 22px ${k.body}`;
      g.fillText(`${r.label} ${r.value}`, bx, y);
      roundRect(g, bx, y + 12, bw, 10, 3);
      g.fillStyle = colors[r.key];
      g.fill();
    });
    y += 62;
  }
  if (m.stats.length) y = chips(g, m.stats.map((t) => ({ text: t, color: k.accent })), X, y, W, `500 21px ${k.body}`, k.text) + 14;
  const tagColor = { proficiency: k.ok, weapon: k.sanity, armor: k.sanity, augment: k.accent };
  if (m.tags.length) chips(g, m.tags.map((t) => ({ text: t.text, color: tagColor[t.kind] })), X, y, W, `500 21px ${k.body}`, k.text);

  // The Combat Deck, as small Pages.
  if (m.pages.length) {
    const cy = 530;
    const n = m.pages.length + (m.morePages ? 1 : 0);
    const gap = 18;
    const cw = Math.min(226, (SHARE_W - 2 * L - gap * (n - 1)) / n);
    const ch = 300;
    m.pages.forEach((p, i) => {
      const cx = L + i * (cw + gap);
      const card = g.createLinearGradient(cx, cy, cx, cy + ch);
      card.addColorStop(0, k.panel);
      card.addColorStop(1, k.bg);
      roundRect(g, cx, cy, cw, ch, 6);
      g.fillStyle = card;
      g.fill();
      g.strokeStyle = k.line;
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = k.hi;
      g.font = `700 22px ${k.body}`;
      g.fillText(fit(g, p.name, cw - 60), cx + 14, cy + 34);
      // Light cost in a coin.
      g.beginPath();
      g.arc(cx + cw - 26, cy + 26, 16, 0, Math.PI * 2);
      g.fillStyle = k.accent;
      g.fill();
      g.fillStyle = k.bg;
      g.font = `700 20px ${k.body}`;
      g.textAlign = "center";
      g.fillText(String(p.cost), cx + cw - 26, cy + 33);
      g.textAlign = "left";
      const ax = cx + 12;
      const ay = cy + 52;
      const aw = cw - 24;
      const ah = 120;
      const art = arts[i];
      if (art) {
        g.save();
        roundRect(g, ax, ay, aw, ah, 4);
        g.clip();
        const s = Math.max(aw / art.width, ah / art.height);
        g.drawImage(art, ax + (aw - art.width * s) / 2, ay + (ah - art.height * s) / 2, art.width * s, art.height * s);
        g.restore();
      }
      let dy = art ? ay + ah + 16 : ay + 8;
      const dieColor = (kind: string) => (kind === "block" ? k.sanity : kind === "evade" ? k.ok : k.hp);
      let dx = cx + 12;
      g.font = `600 19px ${k.body}`;
      for (const d of p.dice) {
        const label = `${d.kind.charAt(0).toUpperCase()} ${d.range}`;
        const tw = g.measureText(label).width + 16;
        if (dx + tw > cx + cw - 12) {
          dx = cx + 12;
          dy += 36;
        }
        if (dy > cy + ch - 60) break;
        roundRect(g, dx, dy, tw, 28, 4);
        g.strokeStyle = dieColor(d.kind);
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = k.text;
        g.fillText(label, dx + 8, dy + 20);
        dx += tw + 6;
      }
      g.fillStyle = k.muted;
      g.font = `500 19px ${k.body}`;
      g.fillText(`× ${p.copies}`, cx + 14, cy + ch - 16);
    });
    if (m.morePages) {
      const cx = L + m.pages.length * (cw + gap);
      roundRect(g, cx, cy, cw, ch, 6);
      g.setLineDash([8, 8]);
      g.strokeStyle = k.line;
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = k.muted;
      g.font = `500 24px ${k.body}`;
      g.textAlign = "center";
      g.fillText(`+ ${m.morePages} more`, cx + cw / 2, cy + ch / 2);
      g.textAlign = "left";
    }
  }
  g.fillStyle = k.muted;
  g.font = `400 18px ${k.body}`;
  g.textAlign = "right";
  g.fillText(m.footer, SHARE_W - L, SHARE_H - 40);
  g.textAlign = "left";
}

const fileName = (name: string) => `${(name.trim() || "character").replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").toLowerCase()}.png`;

export function ShareButton(props: { c: Character; formulas: StatFormulas; gameName: string; canEdit: boolean; update: (fn: (d: Character) => void) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="small share-btn" onClick={() => setOpen(true)}>
        <Share2 aria-hidden="true" /> Share
      </button>
      {open && <ShareDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ c, formulas, gameName, canEdit, update, onClose }: { c: Character; formulas: StatFormulas; gameName: string; canEdit: boolean; update: (fn: (d: Character) => void) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [opts, setOpts] = useState<ShareOptions>({});
  const code = useMemo(() => encodeDeck(c), [c]);
  const model = useMemo(() => shareCardModel(c, formulas, { ...opts, gameName }), [c, formulas, opts, gameName]);
  const [paste, setPaste] = useState("");
  const [read, setRead] = useState<DeckCodeData | null>(null);
  const [pasteError, setPasteError] = useState("");
  useEffect(() => {
    if (canvas.current) void drawShareCard(canvas.current, model);
  }, [model]);
  const blob = () => new Promise<Blob | null>((r) => canvas.current?.toBlob(r, "image/png"));
  const save = async () => {
    const b = await blob().catch(() => null);
    if (!b) return toast("Couldn't make the picture. Try again without the portrait.", "bad");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = fileName(c.name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copyPicture = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob().then((b) => b ?? Promise.reject(new Error("no picture"))) })]);
      toast("Picture copied. Paste it into Discord.", "ok");
    } catch {
      toast("This browser can't copy pictures. Use Save picture instead.", "bad");
    }
  };
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast("Deck code copied.", "ok");
    } catch {
      toast("Couldn't copy. Select the code and copy it yourself.", "bad");
    }
  };
  const tick = (key: keyof ShareOptions, label: string) => (
    <label className="row small">
      <input type="checkbox" checked={!!opts[key]} onChange={(e) => setOpts((o) => ({ ...o, [key]: e.target.checked }))} /> {label}
    </label>
  );
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label={`Share ${c.name || "this character"}`}>
      <div ref={ref} className="overlay-box wide share-dialog">
        <div className="overlay-head">
          <h2>Share {c.name || "this character"}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body">
        <canvas ref={canvas} className="share-canvas" width={SHARE_W} height={SHARE_H} aria-label="The picture to share" />
        <div className="row wrap share-row">
          {tick("hideStats", "Hide my Resources and Stats")}
          {tick("hideDeck", "Hide my Combat Deck")}
        </div>
        <div className="row wrap share-row">
          <button type="button" className="primary" onClick={() => void save()}>
            <Download aria-hidden="true" /> Save picture
          </button>
          <button type="button" onClick={() => void copyPicture()}>
            <Copy aria-hidden="true" /> Copy picture
          </button>
          <span className="muted small">Made on this device. Nothing is uploaded.</span>
        </div>
        <h3>Deck code</h3>
        <p className="muted small">Your Weapons, their Pages and your Combat Deck as text. A friend pastes it into their own character.</p>
        <div className="row share-row">
          <input readOnly value={code} aria-label="Deck code" className="share-code" onFocus={(e) => e.target.select()} />
          <button type="button" onClick={() => void copyCode()}>
            <Copy aria-hidden="true" /> Copy code
          </button>
        </div>
        {canEdit && (
          <>
            <h3>Use a deck code</h3>
            <div className="row share-row">
              <input
                value={paste}
                aria-label="Paste a deck code"
                placeholder="SOLP1-…"
                className="share-code"
                onChange={(e) => {
                  setPaste(e.target.value);
                  setRead(null);
                  setPasteError("");
                }}
              />
              <button
                type="button"
                disabled={!paste.trim()}
                onClick={() => {
                  try {
                    setRead(decodeDeck(paste));
                  } catch (err) {
                    setPasteError((err as Error).message);
                  }
                }}
              >
                Read it
              </button>
            </div>
            {pasteError && <p className="error small">{pasteError}</p>}
            {read && (
              <div className="share-confirm">
                <p className="small">
                  {read.from ? `From ${read.from}: ` : ""}
                  {deckCodeSummary(read)}. This replaces your Weapons and Combat Deck; your Armor, E.G.O. Pages and the rest stay.
                </p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    update((d) => Object.assign(d, withDeckCode(d, read)));
                    toast("Deck code used.", "ok");
                    setRead(null);
                    setPaste("");
                  }}
                >
                  Use this deck
                </button>
              </div>
            )}
          </>
        )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
