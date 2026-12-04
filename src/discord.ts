// The browser's side of posting to Discord (shared/discord.ts): a GM's screen asks the discordPost
// Cloud Function to post an event, only when this game has a webhook and the GM turned that event
// on, so games without Discord never call it. A post that fails never stops the game: the GM gets
// a toast saying why.
import { discordOn, type DiscordPost } from "../shared/discord.ts";
import type { GameDoc } from "../shared/types.ts";
import { toast } from "./components/feedback/toastStore.ts";
import { discordPostFn, friendlyError } from "./firebase.ts";

/** Posts an event to the game's Discord channel. Resolves true once Discord has it. */
export async function postToDiscord(gameId: string, game: Pick<GameDoc, "settings"> | undefined, post: DiscordPost, opts: { confirm?: boolean } = {}): Promise<boolean> {
  if (!gameId || !discordOn(game, post.event)) return false;
  try {
    const { data } = await discordPostFn({ gameId, post, link: `${location.origin}/games/${gameId}` });
    if (data.posted && opts.confirm) toast("Posted to Discord.", "ok");
    return data.posted;
  } catch (err) {
    toast(`Couldn't post to Discord: ${friendlyError(err)}`, "bad");
    return false;
  }
}
