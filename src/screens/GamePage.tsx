import { discordEventLabels, discordEventsOn } from "../../shared/discord.ts";
import { SessionZeroCard } from "../components/sessionZero/SessionZero.tsx";
import { ArrowLeftRight, Flame, Headphones, Layers, Sword, Library as LibraryIcon, Map as MapIcon, MonitorPlay, Package, Settings, Smartphone, Sparkles, Swords, UserPen, Users } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import type { Character } from "../../shared/character.ts";
import { characterChecks } from "../../shared/ruleset.ts";
import { pendingCount } from "../../shared/permissions.ts";
import { playerList } from "../../shared/players.ts";
import { type GameDoc, type GmMeta, playersCanCreateEffects, playersCanCreateItems, playersCanReadLibrary, sheetCheckOptions } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { inviteLink } from "../../shared/invites.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { GameMembership } from "../components/GameMembership.tsx";
import { markSetupVisited, SetupCard } from "../components/SetupCard.tsx";
import { ConnectionCheck } from "../components/ConnectionCheck.tsx";
import { ExportReminder } from "../components/ExportReminder.tsx";
import { PlayerPreview } from "../components/PlayerPreview.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell } from "../components/shell/GameShell.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { SessionsPanel } from "../components/sessions/Sessions.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { TourStop } from "../tours.tsx";
import { callLinkOf, callSite } from "../../shared/callLink.ts";

/** A game's home: what you can open from here depends on whether you're its GM or a player. */
export function GamePage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const characters = useCollection<Character>(game.data ? `games/${id}/characters` : null);
  // Only the GM can read the invite code; the full invite (link, New code) lives in Game settings.
  const meta = useDoc<GmMeta>(isGm ? `games/${id}/gm/meta` : null);

  if (game.error || (!game.loading && !game.data)) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">{game.error || "Game not found."}</p>
          <Link to="/">Back to your games</Link>
        </main>
      </>
    );
  }
  if (!game.data) return <PageLoader />;

  const players = playerList(id, game.data, characters, isGm);
  const mine = !isGm && user ? characters?.[user.id] : undefined;

  return (
    <>
      <GameShell gameId={id}>
      <main className="game-page">
        <div className="game-page-main">
          <nav className="page-crumbs game-back" aria-label="You are here">
            <span>
              <Link to="/">Your games</Link>
            </span>
          </nav>
          {game.data.image && <img className="game-cover" src={game.data.image} alt="" />}
          <h1>
            {game.data.name} <span className={`role-badge role-${isGm ? "gm" : "player"}`}>{isGm ? "GM" : "Player"}</span>
          </h1>
          {game.data.description && <p className="game-description">{game.data.description}</p>}
          {callLinkOf(game.data) && (
            <a className="big-button secondary call-link" href={callLinkOf(game.data)} target="_blank" rel="noopener noreferrer">
              <Headphones className="tool-icon" aria-hidden="true" />
              Join the call
              <small>Opens {callSite(callLinkOf(game.data)!)} in a new tab</small>
            </a>
          )}
          {mine && <YouCard c={mine} status={characterStatus(mine, sheetCheckOptions(game.data))} />}
          {!isGm && user && <SessionZeroCard gameId={id} game={game.data} uid={user.id} />}

          {isGm ? (
            <>
              <ExportReminder gameId={id} createdAt={game.data.createdAt} />
              <div className="screen-banners">
                <Link className="big-button banner" data-tour="run-game" data-label="Run the game" to={`/games/${id}/gm`} onClick={() => markSetupVisited(id, "run")}>
                  <Swords className="banner-icon" aria-hidden="true" />
                  <span>
                    Run the game
                    <small>GM controls, for your laptop. Keep it open during play: it hosts the table.</small>
                  </span>
                </Link>
                <Link className="big-button banner secondary" data-tour="board" data-label="Open the board" to={`/games/${id}/board`}>
                  <MonitorPlay className="banner-icon" aria-hidden="true" />
                  <span>
                    Open the board
                    <small>Shared map, for the iPad or TV. Log in there as yourself.</small>
                  </span>
                </Link>
              </div>
              <div data-tour="setup">
              <SetupCard
                gameId={id}
                players={players.length}
                withCharacters={players.filter((p) => characters?.[p.uid]).length}
                sessionPlanned={!!game.data.nextSession}
                inviteUrl={meta.data?.inviteCode ? inviteLink(location.origin, meta.data.inviteCode) : ""}
              />
              </div>
              <div className="screen-links tools" data-tour="gm-tools">
                <Link className="big-button secondary" data-kind="system" to={`/games/${id}/remote`}>
                  <Smartphone className="tool-icon" aria-hidden="true" />
                  GM remote
                  <small>Next turn, Health and Stagger, sounds and popups from your phone, while the laptop hosts</small>
                </Link>
                <Link className="big-button secondary" data-kind="prep" to={`/games/${id}/maps`} onClick={() => markSetupVisited(id, "map")}>
                  <MapIcon className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.maps}
                  <small>Build maps in layers: background, images, tokens, pins and notes. Hide anything from players.</small>
                </Link>
                <Link className="big-button secondary" data-kind="prep" to={`/library/${id}`}>
                  <LibraryIcon className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.library}
                  <small>Lore, handouts and notes in folders, plus every map, character, item and effect you've made, in one place</small>
                </Link>
                <Link className="big-button secondary" data-kind="prep" to={`/games/${id}/npcs`} onClick={() => markSetupVisited(id, "enemies")}>
                  <Users className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.characters}
                  <small>Build enemies, allies and other characters to place on the map</small>
                </Link>
                <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/items`}>
                  <Package className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.items}
                  <small>Make the items players add to their inventories</small>
                </Link>
                <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/equipment`}>
                  <Sword className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.equipment}
                  <small>Every Weapon and Armor in the game, to edit, import or give to a character</small>
                </Link>
                <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/pages`}>
                  <Layers className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.pages}
                  <small>Combat Pages to copy onto characters, their art, and spreadsheet imports</small>
                </Link>
                <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/effects`}>
                  <Sparkles className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.effects}
                  <small>Automate Status effects like Burn and Poise, and Passives</small>
                </Link>
                <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/vfx`}>
                  <Flame className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.vfx}
                  <small>Build glows, flames and other looks, and play them on status effects on the map</small>
                </Link>
                <Link className="big-button secondary" data-kind="system" to={`/games/${id}/packages`}>
                  <ArrowLeftRight className="tool-icon" aria-hidden="true" />
                  {PLACE_NAMES.packages}
                  <small>Move maps, characters, encounters and more between your games, or share them as a .solp file</small>
                </Link>
                <Link className="big-button secondary" data-kind="system" data-tour="game-settings" to={`/games/${id}/settings`}>
                  <Settings className="tool-icon" aria-hidden="true" />
                  Game settings
                  <small>Rename the game, set its image, invite players, kick them, and choose what players can edit</small>
                </Link>
              </div>
            </>
          ) : (
            <>
            <div className="screen-banners">
              <Link className="big-button banner" data-tour="table-view" data-label="Open my table view" to={`/games/${id}/play`}>
                <Smartphone className="banner-icon" aria-hidden="true" />
                <span>
                  Open my table view
                  <small>Your character, hand and party, on your phone</small>
                </span>
              </Link>
              <Link className="big-button banner secondary" data-tour="board" data-label="Open the board" to={`/games/${id}/board`}>
                <MonitorPlay className="banner-icon" aria-hidden="true" />
                <span>
                  Open the board
                  <small>The shared map, on any screen</small>
                </span>
              </Link>
            </div>
            <div className="screen-links tools" data-tour="player-tools">
              <Link className="big-button secondary" data-kind="prep" data-tour="my-character" to={`/games/${id}/characters/${user!.id}`}>
                  <UserPen className="tool-icon" aria-hidden="true" />
                {characters?.[user!.id] ? "My character" : "Create my character"}
                <small>
                  {characters?.[user!.id]
                    ? `${characters[user!.id].name || "Unnamed"} · ${characterStatus(characters[user!.id], sheetCheckOptions(game.data))}`
                    : "License, Stats, Personality, then your gear"}
                </small>
              </Link>
              {playersCanReadLibrary(game.data) && (
                <Link className="big-button secondary" data-kind="prep" to={`/library/${id}`}>
                  <LibraryIcon className="tool-icon" aria-hidden="true" />
                  Library
                  <small>Lore, handouts and notes your GM has shared</small>
                </Link>
              )}
              <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/items`}>
                  <Package className="tool-icon" aria-hidden="true" />
                {PLACE_NAMES.items}
                <small>{playersCanCreateItems(game.data) ? "Your GM lets players make items" : "Make items for your GM to approve"}</small>
              </Link>
              <Link className="big-button secondary" data-kind="collection" to={`/games/${id}/effects`}>
                  <Sparkles className="tool-icon" aria-hidden="true" />
                {PLACE_NAMES.effects}
                <small>{playersCanCreateEffects(game.data) ? "Your GM lets players make effects" : "Make effects for your GM to approve"}</small>
              </Link>
            </div>
            </>
          )}
          {discordEventsOn(game.data).length > 0 && (
            // Everyone sees what this game sends to Discord (shared/discord.ts), since it leaves Seed of Light.
            <p className="notice small discord-notice" role="note">
              <strong>Posts to Discord:</strong> {discordEventLabels(game.data)}.
              {!isGm && " Anyone in that channel can read them. You can keep your character out of them on your character sheet."}
            </p>
          )}
          {user && <div data-tour="sessions"><SessionsPanel gameId={id} game={game.data} uid={user.id} isGm={isGm} /></div>}
        </div>

        <aside className="game-players">
          <div className="row-between">
            <h3>Players ({players.length})</h3>
            {isGm && meta.data?.inviteCode && <span data-tour="invite"><CopyButton text={inviteLink(location.origin, meta.data.inviteCode)} label="Copy invite link" /></span>}
          </div>
          {players.length === 0 && <p className="muted">No players yet.</p>}
          <ul className="plain">
            {players.map((p) => {
              const c = characters?.[p.uid];
              return (
                <li key={p.uid} className="game-player">
                  <span className="game-player-name">{p.username}</span>
                  <PlayerPreview
                    entry={p}
                    extra={
                      isGm &&
                      c && (
                        <>
                          <span className="muted small">{characterStatus(c, sheetCheckOptions(game.data))}</span>
                          {pendingCount(c) > 0 && <span className="chip static warn">Changes to approve</span>}
                        </>
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
          <ConnectionCheck />
          {user && <GameMembership gameId={id} gameName={game.data.name} uid={user.id} isOwner={game.data.gmId === user.id} isCoGm={isGm && game.data.gmId !== user.id} />}
        </aside>
      </main>
      </GameShell>
      <TourStop page="game" role={isGm ? "gm" : "player"} />
    </>
  );
}

/**
 * Your character, large, above a player's menu: a portrait in a gilt oval (Library Hall), an agent file
 * (Reception), a title card (Limbus), an agent record (Facility), a fixer license (Backstreets) or a ticket (Daylight). Only data the page already has.
 */
function YouCard({ c, status }: { c: Character; status: string }) {
  const name = c.name || "Unnamed";
  return (
    <section className="game-you" aria-label="Your character">
      <span className="game-you-portrait">{c.portrait ? <img src={c.portrait} alt="" /> : <span aria-hidden="true">{name.charAt(0).toUpperCase()}</span>}</span>
      <div className="game-you-text">
        <span className="game-you-kicker">Your character</span>
        <strong className="game-you-name">{name}</strong>
        <dl className="game-you-stats">
          <div>
            <dt>Rank</dt>
            <dd>{c.rank}</dd>
          </div>
          <div>
            <dt>Sheet</dt>
            <dd>{status === "ready" ? "Ready" : status}</dd>
          </div>
        </dl>
      </div>
      <span className="game-you-band" aria-hidden="true">
        {Array.from({ length: 6 }, () => name).join("  ·  ")}
      </span>
    </section>
  );
}

function characterStatus(c: Character, opts: ReturnType<typeof sheetCheckOptions>): string {
  const left = characterChecks(c, opts).filter((ch) => !ch.ok).length;
  return left === 0 ? "ready" : `${left} to finish`;
}
