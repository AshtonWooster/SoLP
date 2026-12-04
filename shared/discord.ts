// Posting to Discord (design/discord-webhook-plan.md): a GM pastes a Discord webhook URL in Game
// settings, and the game posts chosen events to that channel. Everything is off by default.
//
// The URL is a secret: anyone holding it can post to the channel. So no browser ever reads it. The
// discordConnect Cloud Function checks it, sends a test post and keeps it in
// games/{gameId}/secret/discord, which the security rules close to every client; the discordPost
// Cloud Function reads it there, builds the message from the templates below and sends it. Only a GM
// or co-GM of the game can call either. Live play never waits on Discord: a post that fails is
// dropped with a note to the GM.
//
// What the game doc keeps (settings.discord) is only what everyone in the game may see: whether a
// webhook is connected, its name in Discord, and which events post. Players read it to know what
// leaves SoLP. A player can keep their character out of every post (Character.discordQuiet).

import type { Quest } from "./quests.ts";
import type { GameDoc, TableState } from "./types.ts";

export type DiscordEvent = "start" | "poll" | "recap" | "combat" | "quests";

export interface DiscordSettings {
  /** When a GM connected the webhook (written by discordConnect). Missing: nothing posts. */
  connectedAt?: number;
  /** The webhook's own name in Discord, to show which one is connected. */
  webhook?: string;
  /** Which events post. Each is off until a GM turns it on. */
  events?: Partial<Record<DiscordEvent, boolean>>;
  /** "Game starting" posts mention @here, so the channel gets a notification. Off unless turned on. */
  mentionHere?: boolean;
}

export const DISCORD_EVENTS: { key: DiscordEvent; label: string; hint: string }[] = [
  { key: "start", label: "Game starting", hint: "A \"Post to Discord\" button on the next session says the game starts now, with a link." },
  { key: "poll", label: "Availability polls", hint: "A new session with times to vote on posts each time, shown in everyone's own time zone." },
  { key: "recap", label: "Session recaps", hint: "A \"Post to Discord\" button on each recap in the Campaign library." },
  { key: "combat", label: "Combat summaries", hint: "When you end combat: rounds, Clashes won, damage dealt, who fell, and the MVP." },
  { key: "quests", label: "Quest and clue reveals", hint: "A quest you share with everyone, and each clue you reveal in one." },
];

export function discordSettings(game: Pick<GameDoc, "settings"> | undefined): DiscordSettings {
  const d = game?.settings?.discord;
  return d && typeof d === "object" ? d : {};
}

/** A webhook is connected to this game. */
export function discordConnected(game: Pick<GameDoc, "settings"> | undefined): boolean {
  return (discordSettings(game).connectedAt ?? 0) > 0;
}

/** This event posts to Discord in this game: a webhook is connected and the GM turned the event on. */
export function discordOn(game: Pick<GameDoc, "settings"> | undefined, event: DiscordEvent): boolean {
  return discordConnected(game) && discordSettings(game).events?.[event] === true;
}

/** The events that post in this game, for the notice players see. */
export function discordEventsOn(game: Pick<GameDoc, "settings"> | undefined): DiscordEvent[] {
  return DISCORD_EVENTS.map((e) => e.key).filter((k) => discordOn(game, k));
}

/** The events that post, in words: "combat summaries, session recaps". Empty when nothing posts. */
export function discordEventLabels(game: Pick<GameDoc, "settings"> | undefined): string {
  return discordEventsOn(game)
    .map((k) => DISCORD_EVENTS.find((e) => e.key === k)!.label.toLowerCase())
    .join(", ");
}

/** The patch that turns one event on or off. */
export function discordEventPatch(event: DiscordEvent, on: boolean): Record<string, boolean> {
  return { [`settings.discord.events.${event}`]: on };
}

const WEBHOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d{5,25})\/([A-Za-z0-9_-]{20,120})\/?$/;

/**
 * A Discord webhook URL, cleaned ("https://discord.com/api/webhooks/<id>/<token>"), or undefined if
 * this isn't one. Only Discord's own hosts, so the function never posts anywhere else.
 */
export function cleanWebhookUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().replace(/[?#].*$/, "");
  const m = WEBHOOK.exec(s);
  return m ? `https://discord.com/api/webhooks/${m[1]}/${m[2]}` : undefined;
}

// ---- What a post holds ----

/** One character's line in a combat summary. */
export interface CombatLine {
  name: string;
  side: "party" | "foe";
  won: number;
  dealt: number;
  best: number;
  fell: boolean;
}

export interface CombatSummary {
  rounds: number;
  lines: CombatLine[];
  /** Party members kept out of posts (discordQuiet): counted, never named. */
  quiet: number;
}

/**
 * The summary of the combat running on this table, for the post the GM's screen sends as combat
 * ends: everyone in the turn order, party first, with their tally (shared/combat.ts tallyFx). A
 * hidden character shows as "???", and a player's character they keep out of posts isn't named.
 */
export function combatSummary(table: Pick<TableState, "tokens" | "combat">, quiet: (ownerId: string) => boolean): CombatSummary | undefined {
  const c = table.combat;
  if (!c) return undefined;
  const lines: CombatLine[] = [];
  let quietCount = 0;
  for (const { tokenId } of c.order) {
    const t = table.tokens[tokenId];
    if (!t) continue;
    if (t.side === "player" && t.ownerId && quiet(t.ownerId)) {
      quietCount++;
      continue;
    }
    const tally = c.tally?.[tokenId];
    lines.push({
      name: t.hidden ? "???" : t.name,
      side: t.side === "player" || t.side === "ally" ? "party" : "foe",
      won: tally?.won ?? 0,
      dealt: tally?.dealt ?? 0,
      best: tally?.best ?? 0,
      fell: !!(t.status?.dead || t.status?.knockedOut || t.resources.hp <= 0),
    });
  }
  lines.sort((a, b) => (a.side === b.side ? 0 : a.side === "party" ? -1 : 1));
  return { rounds: c.round, lines: lines.slice(0, MAX_LINES), quiet: quietCount };
}

/**
 * What a change to a quest makes public, for Discord: the quest itself the moment the GM shares it
 * with everyone, and each clue revealed in a quest shared with everyone. A quest shared with only
 * some players stays off Discord, since others in the channel shouldn't read it.
 */
export function questNews(before: Pick<Quest, "visibility" | "clues">, after: Pick<Quest, "title" | "body" | "visibility" | "clues">): DiscordPost[] {
  if (after.visibility !== "all" || !after.title.trim()) return [];
  const out: DiscordPost[] = [];
  if (before.visibility !== "all") out.push({ event: "quests", kind: "quest", quest: after.title, text: after.body.slice(0, 600) });
  const was = new Map(before.clues.map((c) => [c.id, c.revealed]));
  for (const c of after.clues) {
    // Shared just now: clues already revealed went with the quest, so only those revealed now post.
    if (!c.revealed || was.get(c.id) !== false) continue;
    out.push({ event: "quests", kind: "clue", quest: after.title, text: c.text ?? "", ...(c.image ? { image: c.image } : {}) });
  }
  return out;
}

export type DiscordPost =
  | { event: "start"; title?: string }
  | { event: "poll"; title: string; times: number[] }
  | { event: "recap"; title: string; body: string }
  | { event: "combat"; summary: CombatSummary }
  | { event: "quests"; kind: "quest" | "clue"; quest: string; text: string; image?: string };

export const MAX_LINES = 20;
const MAX_TEXT = 3800;

const text = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, max);
const line = (v: unknown, max: number) => text(v, max).replace(/\s+/g, " ");
const count = (v: unknown, max = 99_999) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
};
const httpsUrl = (v: unknown) => (typeof v === "string" && /^https:\/\/[^\s]{1,2040}$/.test(v) ? v : undefined);

/**
 * A post as the function accepts it from a GM's browser: a known event and only its fields, every
 * text cut to Discord's limits. Undefined for anything else.
 */
export function cleanDiscordPost(raw: unknown): DiscordPost | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  switch (r.event) {
    case "start": {
      const title = line(r.title, 80);
      return { event: "start", ...(title ? { title } : {}) };
    }
    case "poll": {
      const times = (Array.isArray(r.times) ? r.times : [])
        .map((t) => Math.round(Number(t)))
        .filter((t) => Number.isFinite(t) && t > 0)
        .slice(0, 10);
      if (!times.length) return undefined;
      return { event: "poll", title: line(r.title, 80) || "Next session", times };
    }
    case "recap": {
      const body = text(r.body, MAX_TEXT);
      return { event: "recap", title: line(r.title, 120) || "Session recap", body };
    }
    case "combat": {
      const s = (r.summary && typeof r.summary === "object" ? r.summary : {}) as Record<string, unknown>;
      const lines = (Array.isArray(s.lines) ? s.lines : []).slice(0, MAX_LINES).map((l: Record<string, unknown>) => ({
        name: line(l?.name, 60) || "???",
        side: l?.side === "party" ? ("party" as const) : ("foe" as const),
        won: count(l?.won),
        dealt: count(l?.dealt),
        best: count(l?.best, 999),
        fell: l?.fell === true,
      }));
      return { event: "combat", summary: { rounds: count(s.rounds, 999), lines, quiet: count(s.quiet, 50) } };
    }
    case "quests": {
      const quest = line(r.quest, 80);
      if (!quest) return undefined;
      const image = httpsUrl(r.image);
      return { event: "quests", kind: r.kind === "clue" ? "clue" : "quest", quest, text: text(r.text, 1500), ...(image ? { image } : {}) };
    }
  }
  return undefined;
}

// ---- The message Discord gets ----

export interface DiscordMessage {
  username: string;
  content?: string;
  embeds: {
    title: string;
    description?: string;
    url?: string;
    color: number;
    fields?: { name: string; value: string; inline?: boolean }[];
    image?: { url: string };
    footer?: { text: string };
  }[];
  /** Nobody is pinged by a name in game text; only "Game starting" may mention @here, when the GM turned that on. */
  allowed_mentions: { parse: "everyone"[] };
}

const COLOR = 0xc9a227;

/** Text Discord would read as a mention or a link to the channel, made harmless. */
const safe = (s: string) => s.replace(/@(everyone|here)/gi, "@​$1").replace(/<([@#&!]|t:)/g, "<​$1");

/** The MVP: the party member who dealt the most damage (Clashes won break ties). */
export function combatMvp(s: CombatSummary): CombatLine | undefined {
  return s.lines
    .filter((l) => l.side === "party" && (l.dealt > 0 || l.won > 0))
    .sort((a, b) => b.dealt - a.dealt || b.won - a.won)[0];
}

function combatText(s: CombatSummary): { description: string; fields: { name: string; value: string; inline?: boolean }[] } {
  const row = (l: CombatLine) => `**${safe(l.name)}**${l.fell ? " (fell)" : ""}: ${l.won} Clash${l.won === 1 ? "" : "es"} won, ${l.dealt} damage, best roll ${l.best}`;
  const party = s.lines.filter((l) => l.side === "party");
  const foes = s.lines.filter((l) => l.side === "foe");
  const fields = [];
  if (party.length || s.quiet) fields.push({ name: "Party", value: [...party.map(row), ...(s.quiet ? [`…and ${s.quiet} more`] : [])].join("\n").slice(0, 1024) });
  if (foes.length) fields.push({ name: "Foes", value: foes.map(row).join("\n").slice(0, 1024) });
  const fell = s.lines.filter((l) => l.fell).map((l) => safe(l.name));
  const mvp = combatMvp(s);
  const description = [
    `Combat ended after ${s.rounds} round${s.rounds === 1 ? "" : "s"}.`,
    fell.length ? `Fell: ${fell.join(", ")}.` : "Nobody fell.",
    mvp ? `🏆 MVP: **${safe(mvp.name)}**` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { description, fields };
}

/**
 * The message for a post. `link` is the game's page in SoLP. The game's name heads each one, and
 * players' text can never mention anyone.
 */
export function discordMessage(post: DiscordPost, gameName: string, link?: string, opts: { mentionHere?: boolean } = {}): DiscordMessage {
  const game = safe(line(gameName, 60) || "Seed of Light");
  const base = { color: COLOR, ...(link ? { url: link } : {}), footer: { text: game } };
  const none: DiscordMessage["allowed_mentions"] = { parse: [] };
  switch (post.event) {
    case "start": {
      const here = opts.mentionHere === true;
      return {
        username: "Seed of Light",
        ...(here ? { content: "@here" } : {}),
        embeds: [{ ...base, title: `${game} starts now`, description: `${post.title ? `**${safe(post.title)}** is starting. ` : ""}${link ? "Join the table in Seed of Light." : ""}`.trim() || undefined }],
        allowed_mentions: here ? { parse: ["everyone"] } : none,
      };
    }
    case "poll": {
      const times = post.times.map((t, i) => `${i + 1}. <t:${Math.floor(t / 1000)}:F>`).join("\n");
      return {
        username: "Seed of Light",
        embeds: [{ ...base, title: `When can you play? ${safe(post.title)}`, description: `Vote Yes, Maybe or No on each time in Seed of Light.\n\n${times}` }],
        allowed_mentions: none,
      };
    }
    case "recap":
      return {
        username: "Seed of Light",
        embeds: [{ ...base, title: safe(post.title), ...(post.body ? { description: safe(post.body).slice(0, 4000) } : {}) }],
        allowed_mentions: none,
      };
    case "combat": {
      const { description, fields } = combatText(post.summary);
      return { username: "Seed of Light", embeds: [{ ...base, title: "⚔ Combat summary", description, ...(fields.length ? { fields } : {}) }], allowed_mentions: none };
    }
    case "quests":
      return {
        username: "Seed of Light",
        embeds: [
          {
            ...base,
            title: post.kind === "clue" ? `🔎 New clue: ${safe(post.quest)}` : `🧭 New quest: ${safe(post.quest)}`,
            ...(post.text ? { description: safe(post.text).slice(0, 4000) } : {}),
            ...(post.image ? { image: { url: post.image } } : {}),
          },
        ],
        allowed_mentions: none,
      };
  }
}
