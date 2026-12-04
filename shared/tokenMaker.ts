// The token maker: a picture cropped to a circle inside a frame, made in the GM's browser and uploaded
// as an ordinary portrait (src/components/TokenMaker.tsx draws it). The frames are described here so
// every theme has one that matches it, and so the shapes can be checked without a canvas.

export type TokenFrameId = "ring" | "library" | "reception" | "facility" | "limbus" | "backstreets" | "daylight";

export interface TokenFrame {
  id: TokenFrameId;
  label: string;
  /** The ring's colour; "ring" uses the colour the GM picks. */
  color: string;
  /** A second, thinner ring inside the first. */
  inner?: string;
  /** Marks around the ring: notches at the compass points, ticks all round, corner brackets, or a dashed edge. */
  marks?: "notches" | "ticks" | "brackets" | "dashes" | "studs";
  /** The ring's width as a share of the token's radius. */
  width: number;
}

/** One frame per theme, plus a plain ring in any colour. Colours are each theme's accent. */
export const TOKEN_FRAMES: TokenFrame[] = [
  { id: "ring", label: "Plain ring", color: "#cfa64e", width: 0.08 },
  { id: "library", label: "Library", color: "#cfa64e", inner: "#3a2a14", marks: "studs", width: 0.1 },
  { id: "reception", label: "Reception", color: "#63d3ff", inner: "#0b2633", marks: "notches", width: 0.08 },
  { id: "facility", label: "Facility", color: "#59f08a", inner: "#08200f", marks: "brackets", width: 0.07 },
  { id: "limbus", label: "Limbus", color: "#d4213d", inner: "#2a070d", marks: "ticks", width: 0.09 },
  { id: "backstreets", label: "Backstreets", color: "#e86a2b", inner: "#2b1408", marks: "dashes", width: 0.08 },
  { id: "daylight", label: "Daylight", color: "#f1e6d3", inner: "#9c620e", width: 0.09 },
];

export const frameById = (id: string | undefined): TokenFrame => TOKEN_FRAMES.find((f) => f.id === id) ?? TOKEN_FRAMES[0];

/** Size of a made token, in pixels: the largest a portrait is stored at (IMAGE_PRESETS.portrait). */
export const TOKEN_SIZE = 512;

/** The circles a frame is drawn with, in pixels, for a token `size` across. */
export function frameGeometry(frame: TokenFrame, size = TOKEN_SIZE) {
  const r = size / 2;
  const ring = Math.max(2, Math.round(r * frame.width));
  // The picture fills the circle inside the ring; the ring sits just inside the edge, leaving room for its marks.
  const outer = r - Math.max(2, Math.round(r * 0.03));
  return {
    centre: r,
    /** The ring's middle line and width. */
    ringRadius: outer - ring / 2,
    ringWidth: ring,
    /** The picture is clipped to this circle. */
    pictureRadius: outer - ring + 1,
    /** The thin inner line, just inside the ring. */
    innerRadius: outer - ring - Math.max(1, ring / 5) / 2,
    innerWidth: Math.max(1, ring / 5),
  };
}

/** Where the marks go: angles in radians, starting at the top, clockwise. */
export function markAngles(marks: TokenFrame["marks"]): number[] {
  const n = marks === "notches" ? 4 : marks === "ticks" ? 24 : marks === "brackets" ? 4 : marks === "dashes" ? 16 : marks === "studs" ? 8 : 0;
  const offset = marks === "brackets" ? Math.PI / 4 : 0;
  return Array.from({ length: n }, (_, i) => offset + (i * 2 * Math.PI) / n - Math.PI / 2);
}

/** A colour the GM typed, or the frame's own. */
export function ringColor(frame: TokenFrame, picked: string | undefined): string {
  return frame.id === "ring" && picked && /^#[0-9a-f]{6}$/i.test(picked) ? picked : frame.color;
}
