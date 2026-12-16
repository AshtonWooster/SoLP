/**
 * The player's screen on a computer (design/desktop-player, option A with option B's keys): the map
 * in the middle, turn order with chat and the table log on the right, and a dock along the bottom
 * with who you are, your speed dice, your hand and End turn. Out of combat the dock holds the tools.
 * It reads nothing the phone screen doesn't: same table, same character, same chat.
 */

/** Narrower or shorter than this, the computer keeps the phone's layout. */
export const DESKTOP_MIN_WIDTH = 1100;
export const DESKTOP_MIN_HEIGHT = 600;

/** This device's pick, kept in its own storage (a layout belongs to a screen, not to an account). */
export type LayoutChoice = "auto" | "phone" | "desktop";
export const LAYOUT_KEY = "solp-play-layout";

export function layoutChoiceOf(value: unknown): LayoutChoice {
  return value === "phone" || value === "desktop" ? value : "auto";
}

/**
 * Whether the player's screen uses the computer layout. "auto": a window at least
 * DESKTOP_MIN_WIDTH by DESKTOP_MIN_HEIGHT with a mouse (phones and tablets keep their layout).
 * A window too small for the dock always gets the phone layout, whatever was picked.
 */
export function wantsDesktop(screen: { width: number; height: number; finePointer: boolean }, choice: LayoutChoice = "auto"): boolean {
  const fits = screen.width >= DESKTOP_MIN_WIDTH && screen.height >= DESKTOP_MIN_HEIGHT;
  if (!fits || choice === "phone") return false;
  return choice === "desktop" || screen.finePointer;
}

/** The tools a letter key opens, as on the dock's toolbelt. */
export const TOOL_KEYS = {
  r: "story",
  e: "emote",
  q: "ask",
  j: "quests",
  c: "crafting",
  y: "cycle",
  i: "info",
  t: "targets",
} as const;
export type ToolKey = (typeof TOOL_KEYS)[keyof typeof TOOL_KEYS];

/** The key shown on a tool's button, if it has one. */
export function keyOfTool(tool: ToolKey): string | undefined {
  return (Object.keys(TOOL_KEYS) as (keyof typeof TOOL_KEYS)[]).find((k) => TOOL_KEYS[k] === tool)?.toUpperCase();
}

export type Hotkey =
  | { kind: "page"; index: number }
  | { kind: "endTurn" }
  | { kind: "clear" }
  | { kind: "chat" }
  | { kind: "tool"; tool: ToolKey };

/**
 * What a key press does on the computer layout: 1–9 pick the Page in that place of the hand, Space
 * ends the turn, Esc clears the pick, Enter jumps to the chat box, and letters open tools. Nothing
 * while typing, with a modifier held (browser shortcuts stay theirs) or while a popup is open
 * (Esc closes that instead).
 */
export function hotkeyOf(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; repeat?: boolean }, where: { typing: boolean; popupOpen: boolean }): Hotkey | null {
  if (where.typing || where.popupOpen || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
  if (/^[1-9]$/.test(e.key)) return { kind: "page", index: Number(e.key) - 1 };
  if (e.key === " ") return { kind: "endTurn" };
  if (e.key === "Escape") return { kind: "clear" };
  if (e.key === "Enter") return { kind: "chat" };
  const tool = TOOL_KEYS[e.key.toLowerCase() as keyof typeof TOOL_KEYS];
  return tool ? { kind: "tool", tool } : null;
}

/** How long a first Space waits for the second one, when End turn asks twice (a free Speed Die and Light to spend). */
export const END_TURN_CONFIRM_MS = 3000;
