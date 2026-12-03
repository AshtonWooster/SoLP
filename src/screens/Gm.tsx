import { ArrowDown, ArrowUp, CalendarDays, Clapperboard, CloudFog, Dices, Hourglass, Library as LibraryIcon, Mail, Map as MapIcon, Maximize, Music, ScrollText, Swords, Tent, Undo2, Users, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTakeoverCheck } from "../net/takeover.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { inviteLink } from "../../shared/invites.ts";
import { GmDiceMenu, type GmRollEntry } from "../components/dice/GmDice.tsx";
import { useDialogFocus } from "../components/useDialogFocus.ts";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RoundCard } from "../motion/RoundCard.tsx";
import type { GameDoc, GmMeta, TableAction, TableState, Token } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc, useStatFormulas } from "../api.ts";
import { activeToken } from "../../shared/engine.ts";
import { aimTargets, Grid } from "../components/Grid.tsx";
import { useClashPlayback } from "../components/ClashFx.tsx";
import { useSpeedRollPlayback } from "../components/SpeedRollFx.tsx";
import { useStoryRollPlayback } from "../components/StoryRollFx.tsx";
import type { SpeedStep } from "../components/speedRoll.ts";
import { ActionPanel, PHASE_LABELS } from "../components/ActionPanel.tsx";
import { isMassAttack, MAX_REST_HOURS, normalizeNpc, NPC_SIDES, npcSpawnData, restPerHour } from "../../shared/ruleset.ts";
import { NumberInput } from "../components/Fields.tsx";
import type { Character, NpcTemplate } from "../../shared/character.ts";
import { playerList } from "../../shared/players.ts";
import { tokenGear } from "../../shared/tokenPreview.ts";
import { PlayerPreview } from "../components/PlayerPreview.tsx";
import { TokenPopup } from "../components/TokenPopup.tsx";
import { TurnOrder } from "../components/TurnOrder.tsx";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { MapEditor, useSnap } from "../components/maps/MapEditor.tsx";
import { LayerSwitch } from "../components/maps/LayerSwitch.tsx";
import type { TableLayer } from "../../shared/maps.ts";
import { MapList, MapPreview, NewMapForm } from "../components/maps/MapsList.tsx";
import { MapView } from "../components/maps/MapView.tsx";
import { FogDraw, FogTools, type FogMode } from "../components/maps/Fog.tsx";
import { ConnectionBadge } from "../components/Status.tsx";
import { TableError } from "../components/TableError.tsx";
import { useGmTable } from "../net/hooks.ts";
import { isGameGm } from "../../shared/gms.ts";
import { useDrag } from "../components/drag.ts";
import { gmTurnToken } from "../../shared/combat.ts";
import { BLANK_DRAFT, GmPopups, type PopupDraft } from "../components/GmPopups.tsx";
import { GmLibraryMenu } from "../components/library/GmLibraryMenu.tsx";
import { GmQuestsMenu } from "../components/quests/QuestParts.tsx";
import { personNpc } from "../../shared/people.ts";
import { upPopups } from "../../shared/popups.ts";
import { useStatusVfx } from "../components/vfx/useVfx.ts";
import { StableLabel } from "../components/StableLabel.tsx";
import { RulesButton, RulesProvider, RulesText } from "../components/rules/RulesRef.tsx";
import { useEffectLibrary } from "../components/effects/library.tsx";
import { GmClocksMenu } from "../components/clocks/Clocks.tsx";
import { playersCanHearMusic, playersCanSeeCalendar } from "../../shared/types.ts";
import { GmScenesMenu } from "../components/scenes/Scenes.tsx";
import { GmSoundMenu, SoundPlayer } from "../components/sound/SoundParts.tsx";
import { GmSessionMenu } from "../components/sessions/Sessions.tsx";
import { GmMessagesMenu, unreadCount, useThreads } from "../components/messages/Messages.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";

/** The GM's laptop: runs the table and can override anything. */
export function Gm() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const meta = useDoc<GmMeta>(isGm ? `games/${id}/gm/meta` : null);
  // Already running on another GM screen? Join that table, or move hosting here.
  const takeover = useTakeoverCheck(id, isGm);
  const mode = takeover.status === "go" ? "host" : takeover.status === "join" ? "join" : undefined;
  const snapshot = useGmTable(id, user, game.data, mode);
  const host = snapshot.host;
  // The map shows clash damage once its die has played; the panels show the live values.
  const { step: fx, table: mapTable } = useClashPlayback(snapshot.table);
  // Speed rolls tumble on the map and the turn order deals out once they land.
  const speed = useSpeedRollPlayback(snapshot.table);
  const story = useStoryRollPlayback(snapshot.table);
  // Status effect VFX, when they're on in Game settings.
  const vfx = useStatusVfx(isGm ? id : "", game.data);
  // The Rules quick reference, with this game's status effects in it.
  const rulesEffects = useEffectLibrary(isGm ? id : null);
  const online = new Set(snapshot.online);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  // The map editor is its own tab. The GM's view there is theirs alone: players stay on the
  // table's map until the GM moves them.
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "maps" ? "maps" : "table";
  // ?map=<id> (from the Campaign library) opens that map in the map editor.
  const [editingId, setEditingId] = useState<string | null>(() => params.get("map"));
  const [previewId, setPreviewId] = useState<string | null>(null);
  // Drawing fog of war over the table's map, when it's on in Game settings.
  const [fogMode, setFogMode] = useState<FogMode>(null);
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
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (params.get("tab") === "maps") return; // the map editor has its own undo
      if (undoRef.current()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, params]);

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
  if (mode === "join" && (snapshot.status === "waiting" || snapshot.status === "closed")) {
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
  const selected = selectedId ? table?.tokens[selectedId] : undefined;
  const players = playerList(id, game.data!, characters, true);
  // Finished popups stay in the menu's record but don't count as up.
  const popupsUp = table ? upPopups(table).length : 0;
  const clockCount = (table?.clocks?.length ?? 0) + (table?.timers?.length ?? 0);
  const setTab = (next: "table" | "maps") => {
    setActionError("");
    setParams(next === "maps" ? { tab: "maps" } : {}, { replace: true });
  };
  const editing = table && editingId && (editingId === table.map.id || table.maps?.[editingId]) ? editingId : (table?.map.id ?? "");
  const openInEditor = (mapId: string) => {
    setEditingId(mapId);
    setPreviewId(null);
    setTab("maps");
  };

  const header = (
    <header className="gm-header">
      <Link to={`/games/${id}`} className="muted">
        ← {game.data!.name}
      </Link>
      <nav className="gm-tabs" aria-label="GM screen">
        <button className={tab === "table" ? "on" : ""} aria-current={tab === "table" ? "page" : undefined} onClick={() => setTab("table")}>
          Table
        </button>
        <button className={tab === "maps" ? "on" : ""} aria-current={tab === "maps" ? "page" : undefined} onClick={() => setTab("maps")}>
          Map editor
        </button>
      </nav>
      {tab === "table" && (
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
      <a href={`/games/${id}/board`} target="_blank" rel="noreferrer">
        Open board
      </a>
      {meta.data && <span className="muted">Invite code: {meta.data.inviteCode}</span>}
      {actionError && <span className="error">{actionError}</span>}
      {/* Last, so its changing text ("Hosting", "Reconnecting…") never pushes the links over. */}
      {mode === "join" && snapshot.status !== "connected" && (
        <button type="button" className="small" onClick={takeover.takeOver} title="Stops the other GM screen's hosting">
          Host here
        </button>
      )}
      <ConnectionBadge status={snapshot.status} />
    </header>
  );
  const preview = table && previewId && (
    <MapPreview table={table} mapId={previewId} act={act} onClose={() => setPreviewId(null)} onEdit={() => openInEditor(previewId)} />
  );

  if (tab === "maps") {
    const onTable = editing === table?.map.id;
    return (
      <main className="gm gm-maps">
        {header}
        {!table ? (
          <p className="muted">Opening the table…</p>
        ) : (
          <>
            <aside className="gm-maps-list">
              <h3>Maps</h3>
              <MapList table={table} editingId={editing} onPick={setPreviewId} act={act} />
              <NewMapForm act={act} onCreated={setEditingId} />
            </aside>
            <section className="gm-maps-editor">
              <div className={"me-banner" + (onTable ? " live" : "")}>
                {onTable ? (
                  <span>
                    <strong>Players are on this map.</strong> They see your changes as you make them, except anything hidden.
                  </span>
                ) : (
                  <>
                    <span>
                      Players are on <strong>{table.map.name}</strong>. You're getting <strong>{table.maps?.[editing]?.name}</strong> ready; they can't see it
                      until you move them.
                    </span>
                    <button className="big-button" onClick={() => setPreviewId(editing)}>
                      Move players here…
                    </button>
                  </>
                )}
              </div>
              <MapEditor
                gameId={id}
                table={table}
                mapId={editing}
                act={act}
                onEditToken={(tokenId) => {
                  setSelectedId(tokenId);
                  setTab("table");
                }}
              />
            </section>
          </>
        )}
        {preview}
      </main>
    );
  }

  const sheetHref = (t: Token) =>
    (t.side === "player" ? t.ownerId && `/games/${id}/characters/${t.ownerId}` : t.templateId && `/games/${id}/npcs`) || undefined;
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
      {header}
      {hearHere && <SoundPlayer sound={table?.sound} offset={snapshot.hostOffset} />}

      <section className="gm-main">
        {table && (
          <>
          <nav className="gm-toolbar" aria-label="Table tools">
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
                  <MapList
                    table={table}
                    onPick={(mapId) => {
                      setPreviewId(mapId);
                      close();
                    }}
                  />
                  <button onClick={() => setTab("maps")}>Open the map editor</button>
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
                  party={players.flatMap((p) => (characters?.[p.uid] ? [{ rank: characters[p.uid].rank }] : []))}
                />
              )}
            </ToolbarMenu>
            <ToolbarMenu icon={CloudFog} title="Fog of war" label="Fog" badge={fogMode ? <span className="count-badge" aria-label="Fog brush on">on</span> : null}>
              {() => <FogTools mode={fogMode} setMode={setFogMode} onAll={(hidden) => act({ type: "fogAll", mapId: table.map.id!, hidden })} />}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            {/* Stays put during combat (greyed out), so the fog tools beside it don't jump. */}
            <ToolbarMenu icon={Swords}
              title="Start combat"
              label={<StableLabel labels={["Start combat", "In combat"]} show={table.combat ? 1 : 0} />}
              disabled={!!table.combat}
              disabledTitle="End combat from the combat panel on the right"
            >
              {(close) => <CombatStart table={table} act={act} onStarted={close} />}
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
              {() => <GmClocksMenu table={table} act={act} calendarShown={playersCanSeeCalendar(game.data)} settingsHref={`/games/${id}/settings`} />}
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
              {() => <GmQuestsMenu gameId={id} act={act} />}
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
                    party: players.flatMap((p) => (characters?.[p.uid] ? [{ rank: characters[p.uid].rank }] : [])),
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
                  phonesOn={playersCanHearMusic(game.data)}
                  settingsHref={`/games/${id}/settings`}
                  here={{ on: hearHere, set: setHear }}
                />
              )}
            </ToolbarMenu>
            <span className="rail-sep" aria-hidden="true" />
            <ToolbarMenu icon={CalendarDays} title="End the session" label="Session" wide>
              {() =>
                host ? (
                  <GmSessionMenu gameId={id} game={game.data!} soFar={() => host.sessionSoFar()} onEnded={() => host.startNextSession()} />
                ) : (
                  <p className="muted small">This screen joined a table another GM screen hosts. End the session from that screen: it has the whole session's log.</p>
                )
              }
            </ToolbarMenu>
          </nav>
          <span className="muted small gm-hint">
            {fogMode
              ? `Drag across the map to ${fogMode} an area. Esc to stop.`
              : layer === "assets"
                ? "Drag an asset to move it. Hold Alt to flip snapping."
                : layer === "pins"
                  ? "Drag a pin to move it, or click it to read its note."
                  : "Click a token to see it; with it open, click a tile to move it."}
          </span>
          </>
        )}
        <div className={"gm-map-area" + (placing ? " placing" : "")} style={table ? ({ "--map-ratio": `${table.map.width / table.map.height}` } as React.CSSProperties) : undefined}>
          {table && (
            // The map and its layer switch, which sits on the map's bottom-left corner.
            <div className="gm-map-frame">
              <MapView key={(mapTable ?? table).map.id ?? ""}>
                <Grid
                  state={mapTable ?? table}
                  fx={fx}
                  speed={speed}
                  story={story}
                  vfx={vfx}
                  selectedId={selectedId}
                  activeId={table.combat ? activeToken(table)?.id : undefined}
                  slotControls={{ isGm: true, uid: user?.id, act }}
                  onTokenClick={(t) => {
                    // While a Page is being aimed, clicking a lit token targets it.
                    const aim = table.combat?.aim;
                    if (aim && aimTargets(table).targetable.has(t.id)) {
                      const page = table.combat!.pages[aim.pageId] ?? table.tokens[aim.tokenId]?.pages?.find((p) => p.id === aim.pageId);
                      act(page && isMassAttack(page.type) ? { type: "aimTarget", tokenId: t.id } : { type: "slot", targets: [t.id] });
                      return;
                    }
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
                >
                  {fogMode && <FogDraw map={table.map} mode={fogMode} onDraw={(r) => act({ type: "drawFog", mapId: table.map.id!, ...r })} />}
                </Grid>
              </MapView>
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
            </div>
          )}
          {table?.combat && !(speed?.whole && speed.stage === "roll") && <EnemyTurnPopup table={table} act={act} />}
          {selected && (
            <TokenPopup
              key={selected.id}
              token={selected}
              gear={tokenGear(selected, gearSource(selected))}
              gm={{ act, note: snapshot.notes[selected.id] ?? "", sheetHref: sheetHref(selected), onRemoved: () => setSelectedId(null) }}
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
        {table?.combat && <CombatPanel table={table} act={act} speed={speed} />}
        <div className="gm-log">
          <h3>Log</h3>
          <ol className="log">
            {table?.log
              .slice(-200)
              .reverse()
              .map((line, i) => (
                <li key={`${table.log.length}-${i}`} className={line.startsWith(" ") ? "detail" : ""}>
                  <RulesText text={line.trim()} />
                </li>
              ))}
          </ol>
        </div>
      </section>
      {preview}
    </main>
    </RulesProvider>
  );
}

/** A button on the rail beside the map that opens a dropdown; clicking outside closes it. */
function ToolbarMenu({
  icon: Icon,
  title,
  label,
  badge,
  wide,
  disabled,
  disabledTitle,
  children,
}: {
  /** Its icon on the rail beside the map; the label shows beside it on hover. */
  icon: LucideIcon;
  title: string;
  label: React.ReactNode;
  /** A count or mark on the button's corner (popups up, unread messages). */
  badge?: React.ReactNode;
  wide?: boolean;
  disabled?: boolean;
  disabledTitle?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useDrag<HTMLDivElement>();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.(".overlay") && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="toolbar-menu" ref={ref}>
      <button className={"rail-btn" + (open ? " on" : "")} aria-expanded={open} aria-label={title} disabled={disabled} title={disabled ? disabledTitle : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon aria-hidden="true" />
        <span className="rail-tip" aria-hidden="true">
          {label}
        </span>
        {badge}
      </button>
      {open && !disabled && (
        <ToolbarDropdown wide={wide} title={title} drag={drag}>
          <header className="popup-head" {...drag.handle}>
            <strong>{title}</strong>
            <button type="button" className="icon" aria-label="Close" onClick={() => setOpen(false)}>
              <X aria-hidden="true" />
            </button>
          </header>
          <div className="popup-body">{children(() => setOpen(false))}</div>
        </ToolbarDropdown>
      )}
    </div>
  );
}

/** A rail menu's box. Focus moves into it when it opens and back to its button when it closes; Tab isn't trapped, since the map stays usable beside it. */
function ToolbarDropdown({ wide, title, drag, children }: { wide?: boolean; title: string; drag: ReturnType<typeof useDrag<HTMLDivElement>>; children: React.ReactNode }) {
  useDialogFocus(drag.ref, false);
  return (
    <div className={"toolbar-dropdown" + (wide ? " wide" : "")} role="dialog" aria-label={title} ref={drag.ref} style={drag.style} tabIndex={-1}>
      {children}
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
function EnemyTurnPopup({ table, act }: { table: TableState; act: (action: TableAction) => boolean }) {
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
        <ActionPanel table={table} token={token} canAct send={(a) => void act(a)} />
      </div>
    </aside>
  );
}

/** Run the turn order and end combat. */
function CombatPanel({ table, act, speed }: { table: TableState; act: (action: TableAction) => boolean; speed: SpeedStep | null }) {
  const tokens = Object.values(table.tokens);
  const combat = table.combat!;

  const outside = tokens.filter((t) => !combat.order.some((c) => c.tokenId === t.id));
  const active = activeToken(table);
  return (
    <div className="combat-panel">
      <div className="row-between">
        <h3>Combat · Round {combat.round}</h3>
        <ConfirmButton className="danger" confirmLabel="End it?" onConfirm={() => act({ type: "endCombat" })}>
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
