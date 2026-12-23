import { TeamsMenu } from "../components/TeamsMenu.tsx";
import { teamList, usesTeams } from "../../shared/teams.ts";
import { RulesTip } from "../components/RulesTip.tsx";
import { combatSummary, type CombatSummary } from "../../shared/discord.ts";
import { postToDiscord } from "../discord.ts";
import { ArrowDown, ArrowUp, Bell, Flag, Globe2, CalendarDays, KeyRound, Clapperboard, CloudFog, History, Shapes, Dices, ExternalLink, Hourglass, Library as LibraryIcon, Mail, Map as MapIcon, Maximize, Music, PencilRuler, Play, ScrollText, Swords, Tent, Undo2, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTakeoverCheck } from "../net/takeover.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { inviteLink } from "../../shared/invites.ts";
import { GmDiceMenu, type GmRollEntry } from "../components/dice/GmDice.tsx";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RoundCard } from "../motion/RoundCard.tsx";
import { ChatPanel } from "../components/ChatPanel.tsx";
import { RoundSummaryCard } from "../components/RoundSummary.tsx";
import type { GameDoc, GmMeta, TableAction, TableState, Token } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc, useStatFormulas } from "../api.ts";
import { activeToken, gmAsksClash } from "../../shared/engine.ts";
import { SlotChoice } from "../components/player/SlotChoice.tsx";
import { aimTargets, Grid } from "../components/Grid.tsx";
import { useClashPlayback } from "../components/ClashFx.tsx";
import { useSpeedRollPlayback } from "../components/SpeedRollFx.tsx";
import { useStoryRollPlayback } from "../components/StoryRollFx.tsx";
import type { SpeedStep } from "../components/speedRoll.ts";
import { ActionPanel, PHASE_LABELS } from "../components/ActionPanel.tsx";
import { Autopilot } from "../components/Autopilot.tsx";
import type { Behavior, TurnPlan } from "../../shared/autopilot.ts";
import type { JobOptions } from "../../shared/plannerJobs.ts";
import { planRoundAsync, planTurnAsync } from "../net/planner.ts";
import { PlanOverlay } from "../components/autopilot/PlanOverlay.tsx";
import { RoundPlans } from "../components/autopilot/RoundPlans.tsx";
import { isMassAttack, MAX_REST_HOURS, normalizeNpc, NPC_SIDES, npcSpawnData, restPerHour } from "../../shared/ruleset.ts";
import { NumberInput } from "../components/Fields.tsx";
import type { Character, NpcTemplate, Page } from "../../shared/character.ts";
import { playerList } from "../../shared/players.ts";
import { tokenGear } from "../../shared/tokenPreview.ts";
import { PlayerPreview } from "../components/PlayerPreview.tsx";
import { TokenPopup } from "../components/TokenPopup.tsx";
import { TurnOrder } from "../components/TurnOrder.tsx";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { useSnap } from "../components/maps/MapEditor.tsx";
import { MapWorkspace } from "../components/maps/EditMode.tsx";
import { Rail, ToolbarMenu } from "../components/RailMenu.tsx";
import { gmMode, type GmMode } from "../components/gmScreen.ts";
import { LayerSwitch } from "../components/maps/LayerSwitch.tsx";
import type { TableLayer } from "../../shared/maps.ts";
import { MapList, MapPreview } from "../components/maps/MapsList.tsx";
import { WorldMap } from "../components/maps/WorldMap.tsx";
import { MapExits } from "../components/maps/MapExits.tsx";
import { MapView } from "../components/maps/MapView.tsx";
import { boxAction, drawHint, FogDraw, FogTools, type FogMode } from "../components/maps/Fog.tsx";
import { AreaDraw, AreaTools, RulerButton, RulerDraw, type AreaDraft } from "../components/maps/Areas.tsx";
import { ConnectionBadge } from "../components/Status.tsx";
import { ConnectionTroubleBar } from "../components/ConnectionTroubleBar.tsx";
import { TableError } from "../components/TableError.tsx";
import { useGmTable } from "../net/hooks.ts";
import type { HostSeed } from "../net/host.ts";
import { useStandby } from "../net/standby.ts";
import { partyCombatants } from "../../shared/encounters.ts";
import { enemyAutopilotOn, playersUseMapOn, standbyHostOn } from "../../shared/types.ts";
import { isGameGm } from "../../shared/gms.ts";
import { useDrag } from "../components/drag.ts";
import { egoLocked, gmTurnToken } from "../../shared/combat.ts";
import { BLANK_DRAFT, GmPopups, type PopupDraft } from "../components/GmPopups.tsx";
import { openNoticeChecks, SecretsMenu } from "../components/maps/SecretsPanel.tsx";
import { GmLibraryMenu } from "../components/library/GmLibraryMenu.tsx";
import { GmQuestsMenu } from "../components/quests/QuestParts.tsx";
import { personNpc } from "../../shared/people.ts";
import { upPopups } from "../../shared/popups.ts";
import { useStatusVfx } from "../components/vfx/useVfx.ts";
import { cinematicMs, studioOptions, useVfxById } from "../components/vfx/StudioFx.tsx";
import { DEFAULT_VOLUME } from "../../shared/sound.ts";
import { StableLabel } from "../components/StableLabel.tsx";
import { RulesButton, RulesProvider, RulesText } from "../components/rules/RulesRef.tsx";
import { useEffectLibrary } from "../components/effects/library.tsx";
import { GmClocksMenu } from "../components/clocks/Clocks.tsx";
import { GmScenesMenu } from "../components/scenes/Scenes.tsx";
import { GmSoundMenu, SoundPlayer } from "../components/sound/SoundParts.tsx";
import { GmSessionMenu } from "../components/sessions/Sessions.tsx";
import { GmMessagesMenu, unreadCount, useThreads } from "../components/messages/Messages.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { TourStop } from "../tours.tsx";
import { NeedsYou } from "../components/NeedsYou.tsx";
import { GroupBar } from "../components/GroupBar.tsx";
import { WhyButton } from "../components/WhyButton.tsx";
import { withWhy } from "../../shared/why.ts";
import { inboxItems } from "../../shared/gmInbox.ts";
import { usePrefs } from "../prefs.ts";

/** The GM's laptop: runs the table and can override anything. */
export function Gm() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const meta = useDoc<GmMeta>(isGm ? `games/${id}/gm/meta` : null);
  // Already running on another GM screen? Join that table, or move hosting here.
  const takeover = useTakeoverCheck(id, isGm);
  const link = takeover.status === "go" ? "host" : takeover.status === "join" ? "join" : undefined;
  // A standby that took over hosts with the table it kept (shared/standby.ts).
  const [seed, setSeed] = useState<HostSeed>();
  const snapshot = useGmTable(id, user, game.data, link, seed);
  const standby = useStandby(id, user?.id, link === "join" && standbyHostOn(game.data), snapshot, (s) => {
    setSeed(s);
    takeover.takeOver();
  });
  const host = snapshot.host;
  // The map shows clash damage once its die has played; the panels show the live values.
  // Status effect VFX, when they're on in Game settings.
  const vfx = useStatusVfx(isGm ? id : "", game.data);
  const vfxById = useVfxById(vfx);
  // E.G.O. cinematics and map marks are each person's own preference (Account settings).
  const prefs = usePrefs();
  const cinematics = prefs.egoCinematics;
  const { step: fx, table: mapTable } = useClashPlayback(snapshot.table, { introMs: (f) => cinematicMs(f, snapshot.table, vfxById, cinematics) });
  // Speed rolls tumble on the map and the turn order deals out once they land.
  const speed = useSpeedRollPlayback(snapshot.table);
  const story = useStoryRollPlayback(snapshot.table);
  // The Rules quick reference, with this game's status effects in it.
  const rulesEffects = useEffectLibrary(isGm ? id : null, true);
  const online = new Set(snapshot.online);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Several tokens picked with shift-click, for one change to all of them (shared/groupActions.ts).
  const [groupIds, setGroupIds] = useState<string[]>([]);
  /** The target the GM tapped for a single-target Page while it holds a Page: Clash with it, or go Unopposed. */
  const [choosing, setChoosing] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  // Game Mode runs the table; Edit Mode (?mode=edit) opens the map editor on this same screen. The
  // GM's view there is theirs alone: players stay on the table's map until the GM moves them.
  const [params, setParams] = useSearchParams();
  const mode = gmMode(params);
  // ?map=<id> opens that map in Edit Mode.
  const [editingId, setEditingId] = useState<string | null>(() => params.get("map"));
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [worldOpen, setWorldOpen] = useState(false);
  // Drawing fog of war over the table's map, when it's on in Game settings.
  const [fogMode, setFogMode] = useState<FogMode>(null);
  // The ruler, and putting an area template down (shared/areas.ts).
  const [measuring, setMeasuring] = useState(false);
  const [areaDraft, setAreaDraft] = useState<AreaDraft>({ shape: "burst", size: 2, color: "#e0b04f" });
  const [drawingArea, setDrawingArea] = useState(false);
  // Which layer clicks on the table's map work on: tokens as usual, or dragging assets or pins.
  const [layer, setLayer] = useState<TableLayer>("tokens");
  const [snap, setSnap] = useSnap();
  // Player characters (for the player list and their tokens' gear) and the GM's own characters.
  const characters = useCollection<Character>(isGm ? `games/${id}/characters` : null);
  const templates = useCollection<NpcTemplate>(isGm ? `games/${id}/enemies` : null);
  const formulas = useStatFormulas(id);
  // Private messages with players: the toolbar shows how many threads have something new.
  const threads = useThreads(isGm ? id : "", user?.id, true);
  const unread = user ? unreadCount(threads, user.id) : 0;
  // The table's sound plays on the board; the GM can hear it here too (remembered on this device).
  const [hearHere, setHearHere] = useState(() => {
    try {
      return localStorage.getItem("solp.gmHearSound") === "1";
    } catch {
      return false;
    }
  });
  const setHear = (on: boolean) => {
    setHearHere(on);
    try {
      localStorage.setItem("solp.gmHearSound", on ? "1" : "0");
    } catch {
      // Not remembered in a private window.
    }
  };
  // A GM character picked from the Characters menu, waiting for the GM to click a tile for it.
  const [placing, setPlacing] = useState<{ templateId: string; template: NpcTemplate } | null>(null);
  // The GM's dice rolls (usability 9C): hidden ones are kept here only, while this screen is open.
  const [rolls, setRolls] = useState<GmRollEntry[]>([]);
  const addRoll = (e: Omit<GmRollEntry, "id">) => setRolls((r) => [...r.slice(-30), { ...e, id: Date.now() + Math.random() }]);
  // A popup to players being written in the Popups menu, kept while the menu is closed.
  const [popupDraft, setPopupDraft] = useState<PopupDraft>(BLANK_DRAFT);
  // Redraws the "Needs you" tray after a notice prompt is waved off (that list lives outside React).
  const [, setInboxTick] = useState(0);
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPlacing(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placing]);

  // Ctrl+Z (or Cmd+Z) takes back the GM's last table action, unless they're typing in a field.
  const undoRef = useRef(snapshot.doUndo);
  undoRef.current = snapshot.doUndo;
  useEffect(() => {
    if (!link) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (gmMode(params) === "edit") return; // the map editor has its own undo
      if (undoRef.current()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [link, params]);

  if (game.error) return <TableError error={game.error} gameId={id} />;
  if (game.loading) return <PageLoader />;
  if (!isGm) return <TableError error="Only the game's GMs can open this screen." gameId={id} />;

  if (takeover.status === "checking") return <PageLoader />;
  if (takeover.status === "ask") {
    return (
      <main className="center waiting-screen">
        <div className="waiting-card panel" role="alertdialog" aria-labelledby="takeover-title">
          <h2 id="takeover-title">This table may be open on another GM screen</h2>
          <p className="muted">
            A GM screen for this game opened {takeover.since ? new Date(takeover.since).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "earlier"}. Join it to run the
            table from here too, with both screens live. Or move hosting here: that screen stops, and phones and the board reconnect on their own.
          </p>
          <div className="row waiting-actions">
            <button type="button" className="big-button" autoFocus onClick={takeover.join}>
              Join the table
            </button>
            <button type="button" onClick={takeover.takeOver}>
              Move hosting here
            </button>
            <Link to={`/games/${id}`}>← Back to the game</Link>
          </div>
        </div>
      </main>
    );
  }
  if (snapshot.status === "replaced") {
    return (
      <HostGone
        gameId={id}
        title="Another GM screen is hosting now"
        text="Hosting moved to another GM screen. Join it to keep running the table from here."
        action={{ label: "Join the table", onClick: takeover.join }}
      />
    );
  }
  if (link === "host" && snapshot.status === "closed") {
    return (
      <HostGone
        gameId={id}
        title="The table closed for the Map editor"
        text="The Map editor closed this table so maps could be edited there. The table was saved first. Run it again here when you're ready; phones and the board reconnect on their own."
        action={{ label: "Run the table here", onClick: () => window.location.reload() }}
      />
    );
  }
  if (link === "join" && (snapshot.status === "waiting" || snapshot.status === "closed")) {
    return (
      <HostGone
        gameId={id}
        title={snapshot.status === "waiting" ? "No GM screen is hosting this table" : "Couldn't join the table"}
        text={snapshot.status === "waiting" ? "The GM screen you joined closed, or it was never open. Run the table here instead." : (snapshot.message ?? "The hosting GM screen turned this one away.")}
        action={{ label: "Run the table here", onClick: takeover.takeOver }}
      />
    );
  }
  if (snapshot.status === "error") return <TableError error={snapshot.message ?? "Couldn't open the table."} gameId={id} />;

  /** Actions on the GM screen apply instantly when it hosts; joined, the host applies them and sends the table back. */
  const act = (action: TableAction): boolean => {
    try {
      snapshot.act(action, setActionError);
      setActionError("");
      return true;
    } catch (err) {
      setActionError((err as Error).message);
      return false;
    }
  };

  const table = snapshot.table;
  /** Target someone with the Page being aimed. If they have a Page slotted, the GM picks Clash or Unopposed first. */
  const target = (tokenId: string) => {
    if (table && gmAsksClash(table, tokenId)) setChoosing(tokenId);
    else act({ type: "slot", targets: [tokenId] });
  };
  const choiceAim = choosing ? table?.combat?.aim : undefined;
  const choicePage = choiceAim && (table!.combat!.pages[choiceAim.pageId] ?? table!.tokens[choiceAim.tokenId]?.pages?.find((p) => p.id === choiceAim.pageId));
  const selected = selectedId ? table?.tokens[selectedId] : undefined;
  const groupTokens = table ? groupIds.map((x) => table.tokens[x]).filter((t): t is Token => !!t) : [];
  const groupSet = new Set(groupTokens.map((t) => t.id));
  const players = playerList(id, game.data!, characters, true);
  // Finished popups stay in the menu's record but don't count as up.
  // Item trades and crafting requests (shared/crafting.ts) waiting for the GM show in the Popups menu, so they count here too.
  const popupsUp = table ? upPopups(table).length + (table.transfers?.length ?? 0) + (table.crafts?.filter((c) => c.state === "asked").length ?? 0) : 0;
  const clockCount = (table?.clocks?.length ?? 0) + (table?.timers?.length ?? 0);
  // Everything waiting on the GM, in one list (shared/gmInbox.ts).
  const nameOfUid = (uid: string) => characters?.[uid]?.name || game.data!.members[uid]?.displayName || "A player";
  const inbox = table
    ? inboxItems({
        table,
        characters,
        name: nameOfUid,
        notices: openNoticeChecks(table).map((c) => ({ tokenId: c.token.id, who: c.token.name, label: c.label, need: c.need, itemId: c.itemId, wallId: c.wallId })),
      })
    : [];
  const setMode = (next: GmMode) => {
    setActionError("");
    setFogMode(null);
    setMeasuring(false);
    setDrawingArea(false);
    setPlacing(null);
    setParams(next === "edit" ? { mode: "edit" } : {}, { replace: true });
  };
  const openInEditor = (mapId: string) => {
    setEditingId(mapId);
    setPreviewId(null);
    setMode("edit");
  };

  const header = (
    <header className="gm-header">
      <Link to={`/games/${id}`} className="muted">
        ← {game.data!.name}
      </Link>
      <ModeToggle mode={mode} onMode={setMode} />
      {mode === "game" && (
        <button
          type="button"
          className="small undo-btn"
          disabled={!snapshot.undo}
          title={snapshot.undo ? `Undo ${snapshot.undo} (Ctrl+Z)` : "Nothing to undo"}
          aria-label={snapshot.undo ? `Undo ${snapshot.undo}` : "Undo"}
          onClick={() => snapshot.doUndo()}
        >
          <Undo2 aria-hidden="true" /> Undo
        </button>
      )}
      <a href={`/games/${id}/board`} target="_blank" rel="noreferrer" className="button-like quiet small gm-open-board">
        <ExternalLink aria-hidden="true" /> Open board
      </a>
      {meta.data && <span className="muted">Invite code: {meta.data.inviteCode}</span>}
      {actionError && <span className="error">{actionError}</span>}
      {/* Last, so its changing text ("Hosting", "Reconnecting…") never pushes the links over. */}
      {link === "join" && snapshot.status !== "connected" && (
        <button type="button" className="small" onClick={takeover.takeOver} title="Stops the other GM screen's hosting">
          Host here
        </button>
      )}
      {standby.standing && (
        <span className="badge ok standby-chip" title="If the hosting GM screen drops, this screen takes over hosting by itself (Game settings).">
          Standby
        </span>
      )}
      <ConnectionBadge status={snapshot.status} />
      <ConnectionTroubleBar trouble={snapshot.trouble} warning={snapshot.connectionWarning} />
      {(standby.left !== undefined || standby.claiming || standby.error) && (
        <div className="standby-bar" role="alert">
          <span>
            {standby.error ||
              (standby.claiming ? "Taking over hosting…" : `The hosting GM screen dropped. This screen takes over in ${standby.left} s.`)}
          </span>
          {!standby.claiming && (
            <span className="row">
              <button type="button" className="small big-button" onClick={standby.takeOverNow}>
                Take over now
              </button>
              {!standby.error && (
                <button type="button" className="small" onClick={standby.hold}>
                  Don't
                </button>
              )}
            </span>
          )}
        </div>
      )}
    </header>
  );
  const world = table && worldOpen && (
    <WorldMap table={table} mode="play" act={act} onClose={() => setWorldOpen(false)} onPreview={(mapId) => setPreviewId(mapId)} onEdit={(mapId) => (setWorldOpen(false), openInEditor(mapId))} />
  );
  const preview = table && previewId && (
    <MapPreview table={table} mapId={previewId} act={act} onClose={() => setPreviewId(null)} onEdit={() => openInEditor(previewId)} />
  );

  if (mode === "edit") {
    return (
      <main className="gm gm-edit">
        {header}
        {hearHere && <SoundPlayer sound={table?.sound} />}
        {!table ? (
          <p className="muted">Opening the table…</p>
        ) : (
          <MapWorkspace
            gameId={id}
            table={table}
            act={act}
            mapId={editingId}
            onMapId={setEditingId}
            onEditToken={(tokenId) => {
              setSelectedId(tokenId);
              setMode("game");
            }}
          />
        )}
      </main>
    );
  }

  const sheetHref = (t: Token) =>
    (t.side === "player" ? t.ownerId && `/games/${id}/characters/${t.ownerId}` : t.templateId && `/games/${id}/npcs`) || undefined;
  // How the Enemy autopilot plays each GM character: its own (this fight, or its encounter group's) over its template's.
  const templateBehaviorOf = (t: Token): Behavior | undefined => (t.templateId && templates?.[t.templateId] ? normalizeNpc(templates[t.templateId]).behavior : undefined);
  const behaviorOf = (t: Token): Behavior | undefined => t.behavior ?? templateBehaviorOf(t);
  const behaviorsOf = (tb: TableState): Record<string, Behavior | undefined> => Object.fromEntries(Object.values(tb.tokens).filter((t) => t.side !== "player").map((t) => [t.id, behaviorOf(t)]));
  const gearSource = (t: Token) =>
    t.side === "player"
      ? t.ownerId
        ? characters?.[t.ownerId]
        : undefined
      : t.templateId && templates?.[t.templateId]
        ? normalizeNpc(templates[t.templateId])
        : undefined;

  return (
    <RulesProvider enabled={isGm} effects={rulesEffects} shell="float">
    <main className="gm gm-table">
      <RoundCard round={table?.combat?.round} />
      <RoundSummaryCard table={snapshot.table} view="gm" />
      <RulesTip game={game.data} table={mapTable} />
      {header}
      {hearHere && <SoundPlayer sound={table?.sound} offset={snapshot.hostOffset} />}

      <section className="gm-main">
        {table && (
          <>
          <Rail label="Table tools">
            <ToolbarMenu
              icon={Bell}
              title="Needs you"
              label="Needs you"
              badge={inbox.length ? <span className="count-badge" aria-label={`${inbox.length} waiting`}>{inbox.length}</span> : null}
              wide
            >
              {() => <NeedsYou gameId={id} items={inbox} characters={characters} act={act} onDone={() => setInboxTick((n) => n + 1)} />}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            <ToolbarMenu icon={MapIcon}
              title="Maps"
              label={
                <>
                  Maps{" "}
                  <span className="muted small toolbar-map-name" title={table.map.name}>
                    · {table.map.name}
                  </span>
                </>
              }
            >
              {(close) => (
                <>
                  <p className="muted small">Pick a map to preview it before moving the players there.</p>
                  <button type="button" className="world-open" onClick={() => (setWorldOpen(true), close())}>
                    <Globe2 aria-hidden="true" /> World map
                  </button>
                  <MapList
                    table={table}
                    onPick={(mapId) => {
                      setPreviewId(mapId);
                      close();
                    }}
                  />
                  <button onClick={() => openInEditor(table.map.id ?? "")}>Edit this map</button>
                </>
              )}
            </ToolbarMenu>
            <ToolbarMenu icon={Users} title="Characters" label="Characters">
              {(close) => (
                <TemplateList
                  gameId={id}
                  templates={templates}
                  table={table}
                  onPlace={(templateId, template) => {
                    setPlacing({ templateId, template });
                    setLayer("tokens");
                    setSelectedId(null);
                    close();
                  }}
                />
              )}
            </ToolbarMenu>
            <ToolbarMenu icon={Clapperboard} title="Scenes" label="Scenes" wide>
              {() => (
                <GmScenesMenu
                  gameId={id}
                  table={table}
                  act={act}
                  templates={templates}
                  party={partyCombatants(players.flatMap((p) => (characters?.[p.uid] ? [characters[p.uid]] : [])), formulas)}
                />
              )}
            </ToolbarMenu>
            <ToolbarMenu icon={CloudFog} title="Fog of war" label="Fog" badge={fogMode ? <span className="count-badge" aria-label="Fog brush on">on</span> : null}>
              {() => <FogTools mode={fogMode} setMode={(m) => (setFogMode(m), m && (setMeasuring(false), setDrawingArea(false)))} onAll={(hidden) => act({ type: "fogAll", mapId: table.map.id!, hidden })} map={table.map} act={act} />}
            </ToolbarMenu>
            <ToolbarMenu icon={Shapes} title="Ruler and areas" label="Measure" badge={measuring || drawingArea ? <span className="count-badge" aria-label="Measuring on">on</span> : table.areas?.length ? <span className="count-badge">{table.areas.length}</span> : null}>
              {() => (
                <div className="measure-menu">
                  <RulerButton on={measuring} onChange={(on) => (setMeasuring(on), on && (setFogMode(null), setDrawingArea(false)))} />
                  <p className="muted small">Press on a tile and drag to another to count the tiles between. Only you see it.</p>
                  <h4 className="small">Area templates</h4>
                  <AreaTools
                    drawing={drawingArea}
                    setDrawing={(on) => (setDrawingArea(on), on && (setFogMode(null), setMeasuring(false)))}
                    draft={areaDraft}
                    setDraft={setAreaDraft}
                    areas={table.areas ?? []}
                    onRemove={(areaId) => act({ type: "removeArea", areaId })}
                  />
                </div>
              )}
            </ToolbarMenu>
            <ToolbarMenu
              icon={KeyRound}
              title="Secrets and things to use"
              label="Secrets"
              badge={openNoticeChecks(table).length ? <span className="count-badge" aria-label="Characters near something hidden">{openNoticeChecks(table).length}</span> : null}
              wide
            >
              {() => <SecretsMenu table={table} act={act} selectedId={selectedId} playersUse={playersUseMapOn(game.data)} />}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            {/* Stays put during combat (greyed out), so the fog tools beside it don't jump. */}
            <ToolbarMenu icon={Swords}
              title="Start combat"
              label={<StableLabel labels={["Combat", "In combat"]} show={table.combat ? 1 : 0} />}
              disabled={!!table.combat}
              disabledTitle="End combat from the combat panel on the right"
            >
              {(close) => <CombatStart table={table} act={act} onStarted={close} />}
            </ToolbarMenu>
            <ToolbarMenu icon={Flag} title="Teams: who fights whom" label="Teams" wide badge={usesTeams(table) ? <span className="count-badge" aria-label={`${teamList(table).length} teams`}>{teamList(table).length}</span> : null}>
              {() => <TeamsMenu table={table} act={act} />}
            </ToolbarMenu>
            <ToolbarMenu icon={History} title="Combat replay" label="Replay" disabled={!!table.combat} disabledTitle="Replay the combat once it ends">
              {(close) => (
                <div className="replay-menu">
                  {snapshot.replay ? (
                    <>
                      <p className="small">
                        The last combat: {snapshot.replay.clashes} {snapshot.replay.clashes === 1 ? "Clash" : "Clashes and attacks"} over {snapshot.replay.rounds} round{snapshot.replay.rounds === 1 ? "" : "s"}.
                      </p>
                      <button type="button" className="primary" onClick={() => (host?.playReplay(), close())}>
                        Play it on the board
                      </button>
                      <p className="muted small">Every open board plays it back from the start, showing only what players saw. It's kept in this tab only, until the next combat or a reload.</p>
                    </>
                  ) : (
                    <p className="muted small">{host ? "Once a combat ends, play its Clashes back on the board here, as a highlight reel. Nothing is saved: it's kept in this tab until the next combat or a reload." : "Play replays from the GM screen that's hosting the game."}</p>
                  )}
                </div>
              )}
            </ToolbarMenu>
            <ToolbarMenu icon={Tent} title="Rest" label="Rest" disabled={!!table.combat} disabledTitle="Characters can't rest during combat">
              {(close) => <RestMenu table={table} characters={characters} act={act} onDone={close} />}
            </ToolbarMenu>
            <ToolbarMenu icon={Hourglass}
              title="Clocks and calendar"
              label="Clocks"
              badge={clockCount ? <span className="count-badge" aria-label={`${clockCount} clocks and timers`}>{clockCount}</span> : null}
              wide
            >
              {() => <GmClocksMenu table={table} act={act} />}
            </ToolbarMenu>
            <ToolbarMenu icon={Dices} title="Dice" label="Dice">
              {() => <GmDiceMenu act={act} history={rolls} addHistory={addRoll} />}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            <ToolbarMenu icon={Maximize}
              title="Popups for players"
              label="Popups"
              badge={popupsUp ? <span className="count-badge" aria-label={`${popupsUp} up`}>{popupsUp}</span> : null}
              wide
            >
              {() => (
                <GmPopups
                  gameId={id}
                  table={table}
                  players={players}
                  act={act}
                  draft={popupDraft}
                  setDraft={setPopupDraft}
                  characters={characters}
                />
              )}
            </ToolbarMenu>
            <ToolbarMenu icon={Mail}
              title="Messages"
              label="Messages"
              badge={unread > 0 ? <span className="count-badge" aria-label={`${unread} unread`}>{unread}</span> : null}
              wide
            >
              {() => <GmMessagesMenu gameId={id} game={game.data!} uid={user!.id} threads={threads} />}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            <RulesButton className="rail-btn" icon rail />
            <ToolbarMenu icon={ScrollText} title="Quests" label="Quests" wide>
              {() => <GmQuestsMenu gameId={id} act={act} players={players.map((p) => ({ uid: p.uid, name: p.character?.name || p.username }))} />}
            </ToolbarMenu>
            <ToolbarMenu icon={LibraryIcon} title="Campaign library" label="Library" wide>
              {(close) => (
                <GmLibraryMenu
                  gameId={id}
                  players={players}
                  act={act}
                  encounters={{
                    table,
                    templates,
                    party: partyCombatants(players.flatMap((p) => (characters?.[p.uid] ? [characters[p.uid]] : [])), formulas),
                  }}
                  onPlace={(templateId) => {
                    const template = personNpc({ npc: templateId }, templates) ? templates?.[templateId] : undefined;
                    if (!template) return false;
                    setPlacing({ templateId, template });
                    setLayer("tokens");
                    setSelectedId(null);
                    close();
                    return true;
                  }}
                />
              )}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            <ToolbarMenu icon={Music}
              title="Music and soundboard"
              label="Sound"
              badge={table.sound?.music || table.sound?.ambience ? <span className="count-badge" aria-label="Playing"><Music aria-hidden="true" /></span> : null}
              wide
            >
              {() => (
                <GmSoundMenu
                  gameId={id}
                  table={table}
                  act={act}
                  here={{ on: hearHere, set: setHear }}
                />
              )}
            </ToolbarMenu>
            {/* Sound and Session share a group, so they share a row when the rail has two columns. */}
            <ToolbarMenu icon={CalendarDays} title="End the session" label="Session" wide>
              {() =>
                host ? (
                  <GmSessionMenu gameId={id} game={game.data!} soFar={() => host.sessionSoFar()} onEnded={() => host.startNextSession()} />
                ) : (
                  <p className="muted small">This screen joined a table another GM screen hosts. End the session from that screen: it has the whole session's log.</p>
                )
              }
            </ToolbarMenu>
          </Rail>
          <div className="gm-hint-row">
            <MapExits table={table} onPreview={(mapId) => setPreviewId(mapId)} onWorld={() => setWorldOpen(true)} />
            <span className="muted small gm-hint">
              {fogMode
                ? drawHint(fogMode)
                : layer === "assets"
                  ? "Drag an asset to move it. Hold Alt to flip snapping."
                  : layer === "pins"
                    ? "Drag a pin to move it, or click it to read its note."
                    : "Click a token to see it; with it open, click a tile to move it. Shift-click to pick several."}
            </span>
          </div>
          </>
        )}
        <div className={"gm-map-area" + (placing ? " placing" : "")} style={table ? ({ "--map-ratio": `${table.map.width / table.map.height}` } as React.CSSProperties) : undefined}>
          {table && (
            // The map, with its layer switch and view buttons over its bottom-left corner.
            <div className="gm-map-frame">
              <MapView
                key={(mapTable ?? table).map.id ?? ""}
                overlay
                corner={
                  <LayerSwitch
                    layer={layer}
                    onLayer={(l) => {
                      setLayer(l);
                      if (l !== "tokens") {
                        setSelectedId(null);
                        setPlacing(null);
                      }
                    }}
                    snap={snap}
                    onSnap={setSnap}
                  />
                }
              >
                <Grid gmTeams
                  state={mapTable ?? table}
                  pings={snapshot.pings}
                  emotes={snapshot.emotes}
                  onPing={snapshot.ping}
                  fx={fx}
                  speed={speed}
                  story={story}
                  vfx={vfx}
                  studio={studioOptions(game.data, prefs, hearHere ? (table.sound?.volume.effects ?? DEFAULT_VOLUME.effects) : 0)}
                  selectedId={selectedId}
                  activeId={table.combat ? activeToken(table)?.id : undefined}
                  slotControls={{ isGm: true, uid: user?.id, act }}
                  groupIds={groupSet}
                  onTokenClick={(t, how) => {
                    // While a Page is being aimed, clicking a lit token targets it.
                    const aim = table.combat?.aim;
                    if (aim && aimTargets(table).targetable.has(t.id)) {
                      const page = table.combat!.pages[aim.pageId] ?? table.tokens[aim.tokenId]?.pages?.find((p) => p.id === aim.pageId);
                      if (page && isMassAttack(page.type)) act({ type: "aimTarget", tokenId: t.id });
                      else target(t.id);
                      return;
                    }
                    if (how?.add) {
                      // Shift-click: pick several. The token already open joins the group too.
                      const base = groupIds.length ? groupIds : selectedId && selectedId !== t.id ? [selectedId] : [];
                      const next = base.includes(t.id) ? base.filter((x) => x !== t.id) : [...base, t.id];
                      setGroupIds(next);
                      setSelectedId(null);
                      return;
                    }
                    setGroupIds([]);
                    setSelectedId(t.id === selectedId ? null : t.id);
                  }}
                  layer={layer}
                  snap={snap}
                  onMoveItem={(itemId, to) => act({ type: "updateMapItem", mapId: table.map.id!, itemId, patch: to })}
                  onCellClick={(x, y) => {
                    if (layer !== "tokens") return;
                    if (placing) {
                      act({ type: "spawnEnemy", templateId: placing.templateId, template: npcSpawnData(placing.template, formulas), x, y });
                      setPlacing(null);
                    } else if (selectedId) act({ type: "move", tokenId: selectedId, x, y });
                  }}
                  fog="gm"
                  onDoor={(w) => act({ type: "setDoor", mapId: table.map.id!, wallId: w.id, open: !w.open })}
                >
                  {fogMode && <FogDraw map={table.map} mode={fogMode} onDraw={(r) => act(boxAction(table.map, fogMode, r))} />}
                  {measuring && !fogMode && <RulerDraw map={table.map} />}
                  {table.combat && enemyAutopilotOn(game.data) && <PlanOverlay table={table} />}
                  {drawingArea && !fogMode && !measuring && <AreaDraw map={table.map} draft={areaDraft} onPlace={(area) => act({ type: "placeArea", area })} />}
                </Grid>
              </MapView>
            </div>
          )}
          {table?.combat && !(speed?.whole && speed.stage === "roll") && (
            <EnemyTurnPopup
              table={table}
              act={act}
              onTarget={target}
              autopilot={enemyAutopilotOn(game.data)}
              behaviorOf={behaviorOf}
              templateBehaviorOf={templateBehaviorOf}
              plan={
                host
                  ? async (tokenId, opts) => {
                      const d = host.planData();
                      if (!d) return undefined;
                      return planTurnAsync({ kind: "turn", table: d.table, data: d.data, tokenId, behaviors: behaviorsOf(d.table), opts });
                    }
                  : undefined
              }
            />
          )}
          {choosing && choiceAim && choicePage && table?.tokens[choosing] && (
            <SlotChoice
              gm
              table={table}
              page={choicePage}
              meId={choiceAim.tokenId}
              simOdds={host && choiceAim.cardId ? (targetDie) => host.simulatedOdds(choiceAim.tokenId, choiceAim.source, choiceAim.cardId!, choosing, targetDie) : undefined}
              targetId={choosing}
              onClose={() => setChoosing(null)}
              onPick={(how) => {
                setChoosing(null);
                act({ type: "slot", targets: [choosing], ...how });
              }}
            />
          )}
          {groupTokens.length > 0 && <GroupBar tokens={groupTokens} act={act} onClear={() => setGroupIds([])} {...(snapshot.table ? { table: snapshot.table } : {})} />}
          {selected && (
            <TokenPopup
              key={selected.id}
              token={selected}
              gear={tokenGear(selected, gearSource(selected))}
              gm={{ act, note: snapshot.notes[selected.id] ?? "", sheetHref: sheetHref(selected), onRemoved: () => setSelectedId(null), emote: (key) => snapshot.emote(selected.id, key),
                others: Object.values(snapshot.table?.tokens ?? {}).filter((t) => t.id !== selected.id),
                ...(snapshot.table ? { table: snapshot.table } : {}),
                ...(() => {
                  // E.G.O. Pages, locked in combat until the GM unlocks them (5 December rulebook).
                  const c = snapshot.table?.combat;
                  const deck = c?.decks[selected.id];
                  // A player's hand, in combat: the GM sees it.
                  const hand = c && deck && selected.side === "player" ? { hand: deck.hand.map((card) => c.pages[card.pageId]).filter((p): p is Page => !!p) } : {};
                  return { ...(c?.egoLocked && deck?.ego?.length ? { egoUnlocked: !egoLocked(c, selected.id) } : {}), ...hand };
                })(),
              }}
              onClose={() => setSelectedId(null)}
            />
          )}
        </div>
        <ul className="gm-players plain" aria-label="Players">
          {players.length === 0 && (
            <li className="muted row">
              No players yet.
              {meta.data?.inviteCode && <CopyButton text={inviteLink(location.origin, meta.data.inviteCode)} label="Copy invite link" />}
            </li>
          )}
          {players.map((p) => (
            <li key={p.uid} className="gm-player">
              <span className="game-player-name">
                <span className={"dot " + (online.has(p.uid) ? "ok" : "bad")} /> {p.username}
              </span>
              {p.character ? <PlayerPreview entry={p} newTab /> : <span className="muted small">No character yet</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="gm-side">
        {table?.combat && host && enemyAutopilotOn(game.data) && (
          <RoundPlans
            table={table}
            act={act}
            behaviorOf={behaviorOf}
            templateBehaviorOf={templateBehaviorOf}
            plan={async () => {
              const d = host.planData();
              return d ? planRoundAsync({ kind: "round", table: d.table, data: d.data, behaviors: behaviorsOf(d.table), opts: {} }) : undefined;
            }}
          />
        )}
        {table?.combat && (
          <CombatPanel
            table={table}
            act={act}
            speed={speed}
            onEnded={(summary) => void postToDiscord(id, game.data, { event: "combat", summary })}
            quiet={(uid) => characters?.[uid]?.discordQuiet === true}
          />
        )}
        {/* The session chat and the log share this space: chat on top, log underneath. */}
        <ChatPanel className="gm-chat" lines={table?.chat} me={user?.id} onSend={(text) => act({ type: "chat", text })} onClear={() => act({ type: "clearChat" })} />
        <div className="gm-log" data-tour="gm-log">
          <h3>Log</h3>
          <ol className="log">
            {table &&
              withWhy(table.log.slice(-200))
                .reverse()
                .map(({ line, why }, i) => (
                  <li key={`${table.log.length}-${i}`} className={line.startsWith(" ") ? "detail" : ""}>
                    <RulesText text={line.trim()} />
                    {why && <WhyButton why={why} />}
                  </li>
                ))}
          </ol>
        </div>
      </section>
      {world}
      {preview}
      <TourStop page="gm" />
    </main>
    </RulesProvider>
  );
}

/** The switch in the GM header between running the table (Game Mode) and editing maps (Edit Mode). */
function ModeToggle({ mode, onMode }: { mode: GmMode; onMode: (m: GmMode) => void }) {
  return (
    <div className="mode-toggle" role="group" aria-label="Screen mode" data-tour="gm-mode">
      <button type="button" aria-pressed={mode === "game"} className={mode === "game" ? "on" : ""} onClick={() => onMode("game")} title="Run the table">
        <Play aria-hidden="true" /> Game Mode
      </button>
      <button type="button" aria-pressed={mode === "edit"} className={mode === "edit" ? "on" : ""} onClick={() => onMode("edit")} title="Edit maps on this screen while the game keeps running">
        <PencilRuler aria-hidden="true" /> Edit Mode
      </button>
    </div>
  );
}

/** Pick who's in the fight, roll Speed and start combat. */
function CombatStart({ table, act, onStarted }: { table: TableState; act: (action: TableAction) => boolean; onStarted: () => void }) {
  const tokens = Object.values(table.tokens);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(tokens.map((t) => t.id)));
  return (
    <div className="combat-start">
      <h3>Who's in this fight?</h3>
      <p className="muted small">Each rolls 1d6 + Justice for Speed.</p>
      {tokens.length === 0 && <p className="muted small">Place some characters first.</p>}
      <ul className="pick-list">
        {tokens.map((t) => (
          <li key={t.id}>
            <label>
              <input
                type="checkbox"
                checked={picked.has(t.id)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(t.id);
                  else next.delete(t.id);
                  setPicked(next);
                }}
              />
              <span className="swatch" style={{ background: t.color }} /> {t.name}
              <span className="muted small">
                ({t.side}, Justice {t.justice ?? 0})
              </span>
            </label>
          </li>
        ))}
      </ul>
      <button className="big-button" disabled={picked.size === 0} onClick={() => act({ type: "startCombat", tokenIds: [...picked] }) && onStarted()}>
        Roll Speed and start
      </button>
    </div>
  );
}

/** Act 7, Resting: the players' characters rest for some hours, recovering Health and Sanity. */
function RestMenu({ table, characters, act, onDone }: { table: TableState; characters?: Record<string, Character>; act: (action: TableAction) => boolean; onDone: () => void }) {
  const players = Object.values(table.tokens).filter((t) => t.side === "player");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(players.map((t) => t.id)));
  const [hours, setHours] = useState(8);
  return (
    <div className="combat-start rest-menu">
      <h3>Rest</h3>
      <p className="muted small">Out of combat and in shelter. Each hour restores 6 + (10 − Rank)×2 + Fortitude×2 Health and (10 − Rank)×2 + Prudence Sanity.</p>
      <label className="inline">
        Hours
        <NumberInput label="Hours" value={hours} min={1} max={MAX_REST_HOURS} onChange={(n) => setHours(Math.max(1, Math.min(MAX_REST_HOURS, Math.round(n))))} />
      </label>
      {players.length === 0 && <p className="muted small">No players' characters on this map.</p>}
      <ul className="pick-list">
        {players.map((t) => {
          const c = t.ownerId ? characters?.[t.ownerId] : undefined;
          const per = c ? restPerHour({ rank: c.rank, fortitude: c.primary?.fortitude ?? 0, prudence: c.primary?.prudence ?? 0 }) : undefined;
          return (
            <li key={t.id}>
              <label>
                <input
                  type="checkbox"
                  checked={picked.has(t.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(t.id);
                    else next.delete(t.id);
                    setPicked(next);
                  }}
                />
                <span className="swatch" style={{ background: t.color }} /> {t.name}
                <span className="muted small">
                  {t.status?.dead ? "(Dead)" : per ? `(+${per.hp * hours} Health, +${per.sanity * hours} Sanity)` : "(no sheet)"}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <button className="big-button" disabled={picked.size === 0} onClick={() => act({ type: "rest", hours, tokenIds: [...picked] }) && onDone()}>
        Rest {hours} hour{hours === 1 ? "" : "s"}
      </button>
    </div>
  );
}

/**
 * On a GM character's turn, their Combat Actions pop up over the map, so the side panel never has
 * to scroll. Closing it hides it for this turn; the next GM character's turn brings it back.
 */
function EnemyTurnPopup({
  table,
  act,
  onTarget,
  autopilot,
  behaviorOf,
  templateBehaviorOf,
  plan,
}: {
  table: TableState;
  act: (action: TableAction) => boolean;
  onTarget: (tokenId: string) => void;
  /** The Game setting "Enemy autopilot". */
  autopilot: boolean;
  behaviorOf: (t: Token) => Behavior | undefined;
  templateBehaviorOf: (t: Token) => Behavior | undefined;
  /** The hosting screen works out the plan (in a Web Worker); a joined one can't. */
  plan?: (tokenId: string, opts: JobOptions) => Promise<TurnPlan | undefined>;
}) {
  const token = gmTurnToken(table);
  const combat = table.combat!;
  const turnKey = `${combat.round}:${combat.turn}:${token?.id}`;
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const drag = useDrag<HTMLElement>();
  if (!token) return null;
  if (hiddenFor === turnKey) {
    return (
      <button type="button" className="turn-popup-reopen" onClick={() => setHiddenFor(null)}>
        Show {token.name}'s actions
      </button>
    );
  }
  return (
    <aside className="turn-popup" aria-label={`${token.name}'s turn`} ref={drag.ref} style={drag.style}>
      <header className="popup-head" {...drag.handle}>
        <span className="swatch" style={{ background: token.color }} />
        <strong className="turn-popup-title">{token.name}'s turn</strong>
        <button type="button" className="icon" aria-label="Close" onClick={() => setHiddenFor(turnKey)}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="popup-body">
        {autopilot && <Autopilot key={token.id} table={table} token={token} behavior={behaviorOf(token)} templateBehavior={templateBehaviorOf(token)} act={act} plan={plan ? (opts) => plan(token.id, opts) : undefined} />}
        <ActionPanel table={table} token={token} canAct send={(a) => void act(a)} onTarget={onTarget} />
      </div>
    </aside>
  );
}

/** Run the turn order and end combat. */
function CombatPanel({
  table,
  act,
  speed,
  onEnded,
  quiet,
}: {
  table: TableState;
  act: (action: TableAction) => boolean;
  speed: SpeedStep | null;
  /** Combat ended, with its summary for Discord (taken just before, while the tally is still there). */
  onEnded?: (summary: CombatSummary) => void;
  /** Players who keep their character out of Discord posts. */
  quiet?: (uid: string) => boolean;
}) {
  const tokens = Object.values(table.tokens);
  const combat = table.combat!;

  const outside = tokens.filter((t) => !combat.order.some((c) => c.tokenId === t.id));
  const active = activeToken(table);
  return (
    <div className="combat-panel">
      <div className="row-between">
        <h3>Combat · Round {combat.round}</h3>
        <ConfirmButton className="danger" confirmLabel="End it?" onConfirm={() => {
            const summary = combatSummary(table, quiet ?? (() => false));
            if (act({ type: "endCombat" }) && summary) onEnded?.(summary);
          }}
        >
          End combat
        </ConfirmButton>
      </div>
      {active && (
        <p className="muted small">
          {active.name}'s turn · {PHASE_LABELS[combat.phase]} · {combat.movementLeft} Movement left
        </p>
      )}
      {active?.side === "player" && combat.aim && (
        <p className="muted small">
          {active.name} is aiming {combat.pages[combat.aim.pageId]?.name}. Lit tokens can be clicked to target for them.
        </p>
      )}
      <TurnOrder
        table={table}
        speed={speed}
        onMove={(tokenId, to) => act({ type: "reorderCombatant", tokenId, to })}
        controls={(tokenId, i) => (
          <>
            <button aria-label="Move up" disabled={i === 0} onClick={() => act({ type: "reorderCombatant", tokenId, dir: -1 })}>
              <ArrowUp aria-hidden="true" />
            </button>
            <button aria-label="Move down" disabled={i === combat.order.length - 1} onClick={() => act({ type: "reorderCombatant", tokenId, dir: 1 })}>
              <ArrowDown aria-hidden="true" />
            </button>
            <button aria-label="Remove from turn order" onClick={() => act({ type: "removeCombatant", tokenId })}>
              <X aria-hidden="true" />
            </button>
          </>
        )}
      />
      <div className="row">
        <button className="big-button" onClick={() => act({ type: "endTurn" })}>
          Next turn
        </button>
        <button onClick={() => act({ type: "rerollSpeed" })}>Re-roll Speed</button>
      </div>
      {outside.length > 0 && (
        <select aria-label="Add to turn order" value="" onChange={(e) => e.target.value && act({ type: "addCombatant", tokenId: e.target.value })}>
          <option value="">+ Add to turn order…</option>
          {outside.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** The GM's characters (enemies, allies and others), ready to place on the map. */
function TemplateList({
  gameId,
  templates,
  table,
  onPlace,
}: {
  gameId: string;
  templates: Record<string, NpcTemplate> | undefined;
  table: TableState;
  /** Picked: the GM then clicks a tile to put it there. */
  onPlace: (templateId: string, t: NpcTemplate) => void;
}) {
  const list = Object.entries(templates ?? {})
    .map(([tid, raw]) => [tid, normalizeNpc(raw)] as const)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  return (
    <div className="template-panel">
      <div className="row-between">
        <strong>Characters</strong>
        <a href={`/games/${gameId}/npcs`} target="_blank" rel="noreferrer" className="small">
          Manage ↗
        </a>
      </div>
      {templates && list.length === 0 && <p className="muted small">None yet. Make some under Manage.</p>}
      <ul className="plain">
        {list.map(([tid, t]) => (
          <li key={tid}>
            <span>
              <span className="swatch" style={{ background: t.color }} /> {t.name || "Unnamed"}{" "}
              <span className="muted small">
                {NPC_SIDES.find((s) => s.value === t.side)?.label} · ×{Object.values(table.tokens).filter((x) => x.templateId === tid).length} on map
              </span>
            </span>
            <button onClick={() => onPlace(tid, t)}>Place…</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The GM screen when it isn't hosting the table and can't reach the one that is. */
function HostGone({ gameId, title, text, action }: { gameId: string; title: string; text: string; action: { label: string; onClick: () => void } }) {
  return (
    <main className="center waiting-screen">
      <div className="waiting-card panel" role="alertdialog" aria-labelledby="host-gone-title">
        <h2 id="host-gone-title">{title}</h2>
        <p className="muted">{text}</p>
        <div className="row waiting-actions">
          <button type="button" className="big-button" autoFocus onClick={action.onClick}>
            {action.label}
          </button>
          <Link to={`/games/${gameId}`}>← Back to the game</Link>
        </div>
      </div>
    </main>
  );
}
