// Posting to Discord (shared/discord.ts): the two Cloud Functions' work, apart from onCall so the
// tests can run it against the emulators with a pretend Discord.
//
// The webhook URL lives in games/{gameId}/secret/discord, which no client can read or write
// (firestore.rules). A post costs one function call and two reads (the game and the secret), and
// nothing is written; deleting the game deletes the secret with everything else.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { cleanDiscordPost, cleanWebhookUrl, discordMessage, discordOn, discordSettings, type DiscordMessage } from "../../shared/discord.ts";
import { isGameGm } from "../../shared/gms.ts";
import type { GameDoc } from "../../shared/types.ts";

export type Fetch = (url: string, init: { method: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; json(): Promise<unknown> }>;

export interface DiscordSecret {
  url: string;
  by: string;
  at: number;
}

const secretRef = (db: Firestore, gameId: string) => db.doc(`games/${gameId}/secret/discord`);
const TIMEOUT_MS = 8000;

async function gmGame(db: Firestore, uid: string, gameId: unknown): Promise<{ id: string; game: GameDoc }> {
  if (typeof gameId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(gameId)) throw new HttpsError("invalid-argument", "Which game?");
  const snap = await db.doc(`games/${gameId}`).get();
  const game = snap.data() as GameDoc | undefined;
  if (!game || !isGameGm(game, uid)) throw new HttpsError("permission-denied", "Only a GM of this game can do that.");
  return { id: gameId, game };
}

/** Sends one message; waits out one "slow down" from Discord and tries again. */
async function send(fetchFn: Fetch, url: string, message: DiscordMessage): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetchFn(`${url}?wait=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return;
    if (res.status === 429 && attempt === 0) {
      const wait = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Math.min(5, Number.isFinite(wait) && wait > 0 ? wait : 1) * 1000));
      continue;
    }
    if (res.status === 404 || res.status === 401) throw new HttpsError("failed-precondition", "Discord doesn't know this webhook any more. Paste a new one in Game settings.");
    if (res.status === 429) throw new HttpsError("resource-exhausted", "Discord asked us to slow down. Try again in a minute.");
    throw new HttpsError("unavailable", `Discord didn't take the post (${res.status}). Try again later.`);
  }
}

/**
 * A GM connects a webhook (or, with no URL, disconnects it): it must be a Discord webhook that
 * works, so its name is looked up and a test post sent before it's kept.
 */
export async function connectDiscord(db: Firestore, fetchFn: Fetch, uid: string, data: unknown, now = Date.now()): Promise<{ webhook?: string }> {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const { id, game } = await gmGame(db, uid, d.gameId);
  const gameRef = db.doc(`games/${id}`);
  if (d.url === null || d.url === "") {
    await secretRef(db, id).delete();
    await gameRef.update({ "settings.discord.connectedAt": FieldValue.delete(), "settings.discord.webhook": FieldValue.delete() });
    return {};
  }
  const url = cleanWebhookUrl(d.url);
  if (!url) throw new HttpsError("invalid-argument", "That isn't a Discord webhook link. In Discord: channel settings, Integrations, Webhooks, Copy Webhook URL.");
  let name = "Webhook";
  try {
    const res = await fetchFn(url, { method: "GET", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new HttpsError("failed-precondition", "Discord doesn't know this webhook. Check you copied the whole link.");
    const info = (await res.json()) as { name?: unknown };
    if (typeof info?.name === "string" && info.name.trim()) name = info.name.trim().slice(0, 80);
    await send(fetchFn, url, {
      username: "Seed of Light",
      embeds: [{ title: "Connected", description: `Posts from **${(game.name || "this game").replace(/[*_`~|@<>]/g, "")}** will appear in this channel.`, color: 0xc9a227 }],
      allowed_mentions: { parse: [] },
    });
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    throw new HttpsError("unavailable", "Couldn't reach Discord. Try again in a moment.");
  }
  await secretRef(db, id).set({ url, by: uid, at: now } satisfies DiscordSecret);
  await gameRef.update({ "settings.discord.connectedAt": now, "settings.discord.webhook": name });
  return { webhook: name };
}

/** A GM's screen posts an event, if the game has a webhook and the GM turned that event on. */
export async function postDiscord(db: Firestore, fetchFn: Fetch, uid: string, data: unknown): Promise<{ posted: boolean }> {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const { id, game } = await gmGame(db, uid, d.gameId);
  const post = cleanDiscordPost(d.post);
  if (!post) throw new HttpsError("invalid-argument", "Nothing to post.");
  if (!discordOn(game, post.event)) return { posted: false };
  const secret = (await secretRef(db, id).get()).data() as DiscordSecret | undefined;
  const url = cleanWebhookUrl(secret?.url);
  if (!url) return { posted: false };
  // A link back to this game's page in SoLP, and nowhere else.
  const link = typeof d.link === "string" && /^https:\/\/[A-Za-z0-9.:-]{1,200}\/games\/[A-Za-z0-9_-]+$/.test(d.link) && d.link.endsWith(`/games/${id}`) ? d.link : undefined;
  try {
    await send(fetchFn, url, discordMessage(post, game.name, link, { mentionHere: discordSettings(game).mentionHere === true }));
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    throw new HttpsError("unavailable", "Couldn't reach Discord. Try again in a moment.");
  }
  return { posted: true };
}
