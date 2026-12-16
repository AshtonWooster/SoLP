import { partyStashOn } from "../../shared/stash.ts";
import { proficiencyRanksOn } from "../../shared/proficiencies.ts";
import { craftingOn, equipmentBreaksOn } from "../../shared/recipe.ts";
import { describeChoice } from "../../shared/effects.ts";
import { RulesTip } from "../components/RulesTip.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { deleteField, doc, updateDoc } from "firebase/firestore";
import { RoundCard } from "../motion/RoundCard.tsx";
import { RoundSummaryCard } from "../components/RoundSummary.tsx";
import type { Character, InventoryItem, ItemTemplate, Page } from "../../shared/character.ts";
import { activeToken, ammoLoaded, reachableTiles, canRecoverFromPanic, canRevive, egoLocked, revivable, validTargets, weaponDown } from "../../shared/engine.ts";
import { blankCharacter, linkInventory, loadedAmmo, moveCost, pageRange, PANIC_TYPES, PANIC_UPKEEPS, STAGGER_UPKEEPS, STAGGERED_RESISTANCE, asMeleeWithoutAmmo, asThrown, canThrow, isAmmo, isMassAttack, PRIMARY_STATS, SECONDARY_STATS, STORY_DIE, usedAtTable, useItemIn, weaponOfPage } from "../../shared/ruleset.ts";
import { partsNeedingApproval, proposeEdits, withProposals } from "../../shared/permissions.ts";
import { ammoSwitchedFromInventory, playersCanOpenRules, playersCanSeeQuests, playersCanRollTables, playersCanStoryRoll, rangedPagesUseAmmo, wallsBlockMovementOn, playersUseMapOn, playersSeeClashOddsOn, weaponPropertiesOn, massAttackWeaponRangeOn, type Card, type GameDoc, type PageSource, type PlayerEditKey, type TableAction } from "../../shared/types.ts";
import { QuestLog, usePlayerQuests } from "../components/quests/QuestParts.tsx";
import { RulesButton, RulesProvider, RulesText } from "../components/rules/RulesRef.tsx";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { ConnectionBadge } from "../components/Status.tsx";
import { Waiting } from "../components/Waiting.tsx";
import { useClashPlayback } from "../components/ClashFx.tsx";
import { SpeedRollCard, useSpeedRollPlayback } from "../components/SpeedRollFx.tsx";
import { StoryRollCard, useStoryRollPlayback } from "../components/StoryRollFx.tsx";
import { CycleCharacters, Portrait, SpeedDiceRows } from "../components/player/CombatViews.tsx";
import { EffectsBar } from "../components/effects/StatusIcons.tsx";
import { useEffectLibrary } from "../components/effects/library.tsx";
import { simulatedOdds } from "../../shared/autopilot.ts";
import { characterLoadout, contextFrom } from "../../shared/plannerData.ts";
import { isShown } from "../../shared/secrets.ts";
import { InfoPanel, type PanelKey } from "../components/player/InfoPanels.tsx";
import { PassivesPanel } from "../components/player/PassivesPanel.tsx";
import { momentOf } from "../../shared/mattersNow.ts";
import { AnyStatIcon } from "../components/LorIcons.tsx";
import { Overlay } from "../components/player/Overlay.tsx";
import { PhoneMessages } from "../components/messages/Messages.tsx";
import { AmmoSwitch } from "../components/items/AmmoSwitch.tsx";
import { GiveItem } from "../components/items/GiveItem.tsx";
import { GmPopupView } from "../components/player/GmPopupView.tsx";
import { PvCard } from "../components/player/LorCard.tsx";
import { PageView } from "../components/player/PageView.tsx";
import { SlotChoice } from "../components/player/SlotChoice.tsx";
import { FullCoverChoice } from "../components/SlotPages.tsx";
import { db, friendlyError } from "../firebase.ts";
import { useClient } from "../net/hooks.ts";
import { TrackerStrip } from "../components/clocks/Clocks.tsx";
import { PhoneSoundControls, SoundPlayer, useLocalVolume } from "../components/sound/SoundParts.tsx";
import { PlayerTables } from "../components/library/PlayerTables.tsx";
import { CraftingPanel } from "../components/player/CraftingPanel.tsx";
import { ResourceTile, type HudResource } from "../components/player/Hud.tsx";
import { buzz, usePrefs } from "../prefs.ts";
import { HandDiceDialog, type HandDiceAsk } from "../components/player/HandDiceDialog.tsx";
import { ChatPanel } from "../components/ChatPanel.tsx";
import { EmotePicker } from "../components/maps/Emotes.tsx";
import { unreadChat } from "../../shared/chat.ts";
import type { HandDie } from "../../shared/handDice.ts";
import { DIE_NAMES } from "../components/player/DiceIcon.tsx";
import { callLinkOf } from "../../shared/callLink.ts";
import { gameStatFormulas } from "../../shared/formulas.ts";
import { useWakeLock } from "../components/player/wakeLock.ts";
import { Check, CircleHelp, Dices, Flag, Footprints, Hammer, Headphones, Monitor, RefreshCw, Scroll, ScrollText, Smartphone, Smile } from "lucide-react";
import { WhyButton } from "../components/WhyButton.tsx";
import { AskGm, newAnswers } from "../components/player/AskGm.tsx";
import { RankUpCard } from "../components/player/RankUpCard.tsx";
import { toast } from "../components/feedback/toastStore.ts";
import { MoveMap } from "../components/player/MoveMap.tsx";
import { MapSounds } from "../components/sound/MapSounds.tsx";
import { NearbyStrip } from "../components/player/NearbyStrip.tsx";
import { phoneLog, phoneTurnOrder } from "../../shared/usability.ts";
import { InlineLoader } from "../components/feedback/Loader.tsx";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { TourStop } from "../tours.tsx";
import { LookSwitcher } from "../components/TokenLooks.tsx";
import { useT } from "../i18n/index.ts";
import { useDesktopLayout } from "../components/player/desktop.ts";
import { END_TURN_CONFIRM_MS, hotkeyOf, keyOfTool, type ToolKey } from "../../shared/desktopPlay.ts";
import { Grid } from "../components/Grid.tsx";
import { MapView } from "../components/maps/MapView.tsx";
import { useStatusVfx } from "../components/vfx/useVfx.ts";
import { cinematicMs, studioOptions, useVfxById } from "../components/vfx/StudioFx.tsx";
import { DEFAULT_VOLUME } from "../../shared/sound.ts";

type Category = "combat" | "ego" | "aux";
/** Statuses that just ask for the next pick; the target popup asks for those itself. */
const PICK_PROMPTS = ["play.problem.pickPage", "play.problem.pickTargets", "play.problem.pickTarget"] as const;
const CATEGORIES: { key: Category; source: PageSource }[] = [
  { key: "combat", source: "hand" },
  { key: "ego", source: "ego" },
  { key: "aux", source: "aux" },
];
const sourceOf = (cat: Category) => CATEGORIES.find((x) => x.key === cat)!.source;

/** The buttons in the Character information popup, in order. */
const INFO_BUTTONS: PanelKey[] = ["I", "S", "W", "A", "AU", "P", "PS"];

type OverlayKey = "cycle" | "info" | "story" | "targets" | "quests" | "tables" | "log" | "move" | "crafting" | "ask" | "emote";

/** A single-target Page about to be slotted, waiting on Clash or Unopposed (and which Speed Die). */
/** How a Page is slotted: on which of the target's Speed Dice, Unopposed, and with which Ammo. */
type SlotHow = { targetDie?: number; unopposed?: boolean; ammo?: string; noAmmo?: boolean; resolveNow?: boolean };

interface PendingSlot {
  category: Category;
  card: Card;
  target: string;
}

/**
 * The player's screen: a persistent top section (who you are, resources and actions) and the
 * Pages you can use below it. Character information, panels and popups sit on top without
 * touching the combat selection underneath.
 */
export function Play() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const t = useT();
  const { snapshot, client } = useClient(id, user?.id, "play");
  const characterDoc = useDoc<Character>(user ? `games/${id}/characters/${user.id}` : null);
  // What the GM lets players change from their phone (game settings).
  const gameDoc = useDoc<GameDoc>(`games/${id}`);
  const prefs = usePrefs();
  // On a computer: the map, chat and log beside the hand (shared/desktopPlay.ts).
  const layout = useDesktopLayout();
  const desktop = layout.desktop;
  // "Players can see the quest log" (Game settings): a Quests button with what the GM shares.
  const questsOn = playersCanSeeQuests(gameDoc.data);
  const tablesOn = playersCanRollTables(gameDoc.data);
  const localSound = useLocalVolume();
  const playerQuests = usePlayerQuests(id, user?.id, questsOn);
  // "Players can open the rules reference" (Game settings): a Rules button, and keyword links on Pages and Effects.
  const rulesOn = playersCanOpenRules(gameDoc.data);

  // UI state lives here, so opening panels and popups never resets it.
  const [panel, setPanel] = useState<PanelKey | null>(null);
  const [overlay, setOverlay] = useState<OverlayKey | null>(null);
  // The newest chat line this player has seen (shared/chat.ts), for the Chat button's count.
  const [chatSeen, setChatSeen] = useState<string | undefined>(undefined);
  const lastChat = snapshot.table?.chat?.at(-1)?.id;
  useEffect(() => {
    if ((overlay === "log" || desktop) && lastChat) setChatSeen(lastChat);
  }, [overlay, lastChat, desktop]);
  const [viewing, setViewing] = useState<{ page: Page; card?: Card; category?: Category } | null>(null);
  const [category, setCategory] = useState<Category>("combat");
  const [selected, setSelected] = useState<Partial<Record<Category, string>>>({});
  const [pending, setPending] = useState<PendingSlot | null>(null);
  // A Ranged Page waiting on which Ammo to fire it with (Game setting "Ranged Pages use Ammo").
  const [loading, setLoading] = useState<{ cat: Category; card: Card; targets?: string[]; how: SlotHow } | null>(null);
  // Full Cover questions this player put off for now (the Page holds fire if it's still unanswered when it resolves).
  const [later, setLater] = useState<string[]>([]);
  const [target, setTarget] = useState<string | undefined>(undefined);
  /** Game setting "Non-lethal blows": slot the next Page as a Non-Lethal Blow. */
  const [nonLethal, setNonLethal] = useState(false);
  /** Throwing a Weapon: slot the next Page as a throw of its Weapon. */
  const [throwing, setThrowing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // GM popups this player just closed, hidden before the host confirms.
  const [closedPopups, setClosedPopups] = useState<string[]>([]);

  // Clash damage shows once its die has played on the board.
  // The computer layout draws the map, so it plays the VFX the board does (the phone has no map to play them on).
  const vfx = useStatusVfx(desktop ? id : "", gameDoc.data);
  const vfxById = useVfxById(vfx);
  const studio = studioOptions(gameDoc.data, prefs, snapshot.table?.sound?.volume.effects ?? DEFAULT_VOLUME.effects);
  const { step: fx, table } = useClashPlayback(snapshot.table, desktop ? { introMs: (f) => cinematicMs(f, snapshot.table, vfxById, !!studio.cinematics) } : undefined);
  const speed = useSpeedRollPlayback(snapshot.table);
  // Players make their own Story Rolls unless the GM turned that off (game settings).
  const canStoryRoll = playersCanStoryRoll(gameDoc.data);
  // Your own Story Rolls play here as they do on the board.
  const story = useStoryRollPlayback(snapshot.table);
  const combat = table?.combat;
  // The screen stays on during a fight, so it doesn't dim between turns.
  useWakeLock(!!combat);
  const mine = table ? Object.values(table.tokens).find((t) => t.ownerId === user?.id) : undefined;
  const library = useCollection<ItemTemplate>(`games/${id}/items`);
  // "What am I missing" (crafting): party members' sheets, read only while the Crafting panel is open.
  const partySheets = useCollection<Character>(overlay === "crafting" && craftingOn(gameDoc.data) ? `games/${id}/characters` : null);
  const effectLibrary = useEffectLibrary(id);
  const c: Character | undefined = characterDoc.data && user ? linkInventory({ ...blankCharacter(user.id, ""), ...characterDoc.data }, library) : undefined;
  const deck = combat && mine ? combat.decks?.[mine.id] : undefined;
  const active = table ? activeToken(table) : undefined;
  const myTurn = !!mine && active?.id === mine.id;
  const canAct = myTurn && combat?.phase === "actions";
  // Your turn starting: a short buzz, if you turned vibration on in Account settings.
  useEffect(() => {
    if (myTurn) buzz([70, 50, 70]);
  }, [myTurn]);
  const myStory = story && story.tokenId === mine?.id ? story : null;
  const myDice = (combat && mine && combat.order?.find((x) => x.tokenId === mine.id)?.dice) || 0;
  const useAmmo = rangedPagesUseAmmo(gameDoc.data);
  // How I'm Panicking, if I am.
  const panic = mine?.status?.panic ? mine.status.panicType : undefined;
  // Ammo already loaded in my slotted Pages is spent when they fire, so it can't be loaded again.
  const ammo = (c?.inventory.items ?? [])
    .filter(isAmmo)
    .map((i) => ({ ...i, free: i.count - (mine ? ammoLoaded(combat, mine.id, i.id) : 0) }))
    .filter((i) => i.free > 0);
  // With "Switch Ammo from the inventory" on, Ranged Pages fire the Ammo I switched to without asking.
  const switchAmmo = ammoSwitchedFromInventory(gameDoc.data);
  const loaded = switchAmmo && c ? loadedAmmo(c.inventory.items, c.loadedAmmo) : undefined;
  const [switching, setSwitching] = useState<InventoryItem | null>(null);
  const [giving, setGiving] = useState<InventoryItem | null>(null);
  // My Ranged Pages whose target the GM says is moving into Full Cover: fire now or hold fire.
  const coverAsk = (combat?.slots ?? []).find((s) => s.ownerId === mine?.id && s.cover === "full" && !later.includes(s.id));
  // "Let them choose": an Effect of mine waits for my pick (the fallback happens when the turn ends).
  const choiceAsk = (combat?.choices ?? []).find((p) => p.tokenId === mine?.id && !later.includes(p.id));

  const cardsIn = (cat: Category): Card[] => (!deck ? [] : cat === "combat" ? (deck.hand ?? []) : cat === "ego" ? (deck.ego ?? []) : (deck.aux ?? []));
  const selectedCard = cardsIn(category).find((x) => x.id === selected[category]);
  const page = selectedCard && combat ? combat.pages?.[selectedCard.pageId] : undefined;
  const source = sourceOf(category);
  const mass = !!page && isMassAttack(page.type);
  // A Ranged Page with no Ammo to fire (Game setting "Ranged Pages use Ammo") reaches only as far as a Melee Page.
  // A thrown Weapon's Page is Ranged and reaches Fortitude + (10 − Rank).
  const throwIt = throwing && canThrow(page) && !mass;
  const reach = page && throwIt ? asThrown(page) : page && useAmmo && page.type === "ranged" && ammo.length === 0 ? asMeleeWithoutAmmo(page) : page;
  const down = combat && mine && page ? weaponDown(combat, mine.id, page) : undefined;
  const myThrown = (combat?.thrown ?? []).filter((w) => w.tokenId === mine?.id);
  const inRange = useMemo(() => new Set(reach && mine && table ? validTargets(table, mine, reach).map((t) => t.id) : []), [reach, mine, table]);
  // The computer layout's map lights the tiles your Movement reaches on your turn.
  const wallsOn = wallsBlockMovementOn(gameDoc.data);
  const reachable = useMemo(() => (desktop && table && mine && combat && canAct ? reachableTiles(table, mine, combat.movementLeft, { walls: wallsOn }) : undefined), [desktop, table, mine, combat, canAct, wallsOn]);
  // Keys on the computer layout: the handler is rebuilt each render (it needs everything below), the listener once.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  const spaceAt = useRef(0);
  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktop]);
  const freeDice = Array.from({ length: myDice }, (_, i) => i).filter((i) => !combat?.slots?.some((s) => s.ownerId === mine?.id && s.die === i));
  // Mass Attack targets live on the host (so the board shows them too); a single target is local.
  const myAim = combat?.aim && combat.aim.tokenId === mine?.id && combat.aim.cardId === selectedCard?.id ? combat.aim : undefined;
  const targets = mass ? (myAim?.targets ?? []) : target ? [target] : [];

  // A Page that left the hand (used, e.g. from the board) is no longer selected.
  const selectedId = selected[category];
  const stillThere = !!selectedCard;
  useEffect(() => {
    if (selectedId && deck && !stillThere) setSelected((s) => ({ ...s, [category]: undefined }));
  }, [selectedId, stillThere, deck, category]);

  // A toast when the GM answers one of this player's questions (shared/questions.ts).
  const questions = snapshot.table?.questions;
  const [seenAnswers] = useState(() => new Set<string>());
  const [answersPrimed, setAnswersPrimed] = useState(false);
  useEffect(() => {
    if (!snapshot.table) return;
    const fresh = newAnswers(questions, seenAnswers);
    for (const q of fresh) {
      seenAnswers.add(q.id);
      // Answers already there when the phone connected were seen before.
      if (answersPrimed) toast(t("ask.answered", { answer: q.answer! }), "info");
    }
    if (!answersPrimed) setAnswersPrimed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions, !!snapshot.table]);

  const act = (action: TableAction) =>
    client
      ? client.act(action).then(
          () => (setError(""), true),
          (e: Error) => (setError(e.message), false),
        )
      : Promise.resolve(false);

  // Roll your own dice (Account settings, shared/handDice.ts): ask what the real dice rolled first.
  // null: the player closed the question, so the action isn't sent.
  const [handAsk, setHandAsk] = useState<{ ask: HandDiceAsk; done: (dice: HandDie[] | null) => void } | null>(null);
  const askDice = (ask: HandDiceAsk): Promise<HandDie[] | null> =>
    !prefs.ownDice || !ask.dice.length ? Promise.resolve([]) : new Promise((done) => setHandAsk({ ask, done }));
  const storyAsk = (): HandDiceAsk => ({ title: t("handDice.storyTitle"), dice: [{ label: t("handDice.storyDie"), sides: STORY_DIE, purpose: "story" }] });
  /** Sends an action that rolls, with the dice rolled by hand first (if the player rolls their own). */
  const actWithDice = async (ask: HandDiceAsk, action: TableAction): Promise<boolean> => {
    const dice = await askDice(ask);
    if (dice === null) return false;
    if (dice.length && mine) client?.sendDice(mine.id, dice);
    return act(action);
  };

  // Plan ahead: a Page (and its target) picked while waiting is ready to use, in one tap, when the
  // turn comes. Nothing is sent before then.
  const [planReady, setPlanReady] = useState(false);
  const wasActing = useRef(canAct);
  useEffect(() => {
    if (canAct && !wasActing.current && selectedCard) setPlanReady(true);
    else if (!canAct || !selectedCard) setPlanReady(false);
    wasActing.current = canAct;
  }, [canAct, selectedCard]);

  // Tell the host which Page is picked, so the board lights up its targets.
  useEffect(() => {
    if (!canAct || !client) return;
    if (selectedCard) client.act({ type: "aim", source, cardId: selectedCard.id }).catch((e: Error) => setError(e.message));
    else if (combat?.aim?.tokenId === mine?.id) client.act({ type: "clearAim" }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAct, selectedCard?.id, source]);

  if (!table || snapshot.status === "closed") return <Waiting snapshot={snapshot} gameId={id} view="phone" onRetry={() => client?.retryNow()} />;
  const sheetUrl = `/games/${id}/characters/${user?.id}`;
  const r = mine?.resources;

  // No character yet: only the way to make one, not a hand, resources and actions with nothing behind them.
  if (!characterDoc.loading && !characterDoc.data && !characterDoc.error) {
    return (
      <main className="player-screen player-welcome">
        <div className="player-nochar panel">
          <h2>{t("play.welcome", { game: gameDoc.data?.name ?? t("play.theTable") })}</h2>
          <p className="muted">{t("play.makeCharacterFirst")}</p>
          <Link className="big-button" to={sheetUrl}>
            {t("play.createCharacter")}
          </Link>
          <Link className="small" to={`/games/${id}`}>
            {t("play.backToGame")}
          </Link>
        </div>
      </main>
    );
  }

  // Why the current selection can't be used yet; "" when it can.
  const problem = (() => {
    if (!combat) return t("play.problem.noCombat");
    if (!mine || !deck) return t("play.problem.notIn");
    if (!canAct) return myTurn ? t("play.problem.waitActions") : t("play.problem.waitingFor", { name: active?.name ?? t("play.problem.theNextTurn") });
    if (!page) return t("play.problem.pickPage");
    if (category === "aux" && panic === 4) return t("play.problem.panicAux");
    if (down) return t("play.problem.weaponDown", { name: down.name });
    if ((r?.light ?? 0) < page.cost) return t("play.problem.needsLight", { n: page.cost });
    if (page.type !== "instant" && freeDice.length === 0) return t("play.problem.noDie");
    if (targets.length === 0) return mass ? t("play.problem.pickTargets") : t("play.problem.pickTarget");
    const far = targets.find((x) => !inRange.has(x));
    if (far) return t("play.problem.outOfRange", { name: table.tokens[far]?.name ?? t("play.problem.target") });
    return "";
  })();

  // Picked while it isn't my turn yet: the plan for my turn.
  const planning = !!combat && !!mine && !canAct && !!page && !!selectedCard;
  const planTarget = !mass && target ? table.tokens[target] : undefined;

  const clearSelection = (cat: Category = category) => {
    setSelected((s) => ({ ...s, [cat]: undefined }));
    setTarget(undefined);
    setNonLethal(false);
    setThrowing(false);
  };

  /** Pay and slot a Page on the first free Speed Die against the chosen target(s). Ranged Pages may ask for Ammo first. */
  const place = async (cat: Category, card: Card, withTargets?: string[], how: SlotHow = {}) => {
    // With Ammo switched from the inventory, only running out asks (the host fires the loaded Ammo).
    if (useAmmo && !throwIt && combat?.pages[card.pageId]?.type === "ranged" && !how.ammo && !how.noAmmo && !loaded) return setLoading({ cat, card, targets: withTargets, how });
    if (!(await act({ type: "aim", source: sourceOf(cat), cardId: card.id }))) return;
    // With no Ammo, the host uses it as a Melee Page on its own: nothing extra to send.
    const { noAmmo: _none, ...send } = how;
    // Rolling my own dice: the Page's dice now, used when it resolves.
    const used = combat?.pages[card.pageId];
    const ask: HandDiceAsk = {
      title: t("handDice.pageTitle", { name: used?.name ?? t("play.problem.pickPage") }),
      dice: (used?.dice ?? []).map((d, i) => ({ label: `${DIE_NAMES[d.kind] ?? "Die"} ${i + 1}`, sides: Math.max(1, d.sides), purpose: "die" as const, key: d.id })),
    };
    if (await actWithDice(ask, { type: "slot", targets: withTargets, ...send, ...(nonLethal && combat?.nonLethalBlows ? { nonLethal: true } : {}), ...(throwIt ? { thrown: true } : {}) })) clearSelection(cat);
  };

  /** Single-target Pages ask first: Clash (on which of the target's Speed Dice) or attack Unopposed. */
  const use = (cat: Category, card: Card, withTargets: string[]) => {
    const p = combat?.pages[card.pageId];
    if (p && !isMassAttack(p.type) && p.type !== "instant" && withTargets.length === 1) setPending({ category: cat, card, target: withTargets[0] });
    else void place(cat, card, withTargets);
  };

  const selectCard = (cat: Category, card: Card) => {
    setCategory(cat);
    setSelected((s) => ({ ...s, [cat]: card.id }));
    setViewing(null);
    setThrowing(false);
    // Picking a Page goes straight to picking its target (on a computer, by clicking them on the map).
    setTarget(undefined);
    if (combat && mine && !desktop) setOverlay("targets");
  };

  const pickTarget = (tokenId: string) => {
    if (mass) {
      if (canAct) void act({ type: "aimTarget", tokenId });
      return;
    }
    setTarget(tokenId);
    setOverlay(null);
    if (page && selectedCard && canAct && inRange.has(tokenId)) use(category, selectedCard, [tokenId]);
  };

  // With a free Speed Die and a Page you can afford, End turn asks for a second tap first.
  const affordable = cardsIn("combat").some((x) => (combat?.pages[x.pageId]?.cost ?? Infinity) <= (r?.light ?? 0));
  const endTurnAsks = freeDice.length > 0 && affordable;
  const endTurn = () => void act({ type: "endTurn" });

  // On parts of the sheet the GM approves (game settings), a change waits in the sheet's pendingEdits instead.
  const needApproval = partsNeedingApproval(gameDoc.data);
  const change = (part: PlayerEditKey, direct: Record<string, unknown>, fn: (draft: Character) => void) => {
    if (!user || !characterDoc.data) return;
    const ref = doc(db, "games", id, "characters", user.id);
    if (!needApproval.includes(part)) return void updateDoc(ref, direct).catch((e) => setError(friendlyError(e)));
    const saved = { ...blankCharacter(user.id, ""), ...characterDoc.data };
    const view = structuredClone(withProposals(saved));
    fn(view);
    updateDoc(ref, { pendingEdits: proposeEdits(view, saved, needApproval).pendingEdits ?? deleteField() })
      .then(() => setNotice(t("play.sentForApproval")))
      .catch((e) => setError(friendlyError(e)));
  };
  const useItem = (itemId: string) => {
    if (!c) return;
    // Automated effects run on the GM's screen, which also counts down the uses.
    const item = c.inventory.items.find((i) => i.id === itemId);
    if (item && usedAtTable(item)) {
      void act({ type: "useItem", itemId }).then((ok) => ok && setNotice(t("play.usedItem", { name: item.name || t("play.theItem") })));
      return;
    }
    // Uses count down against the item's current details from the library.
    change("inventory", { "inventory.items": useItemIn(c.inventory.items, itemId) }, (d) => {
      d.inventory.items = useItemIn(linkInventory(d, library).inventory.items, itemId);
    });
  };
  const raiseStat = (group: "primary" | "secondary", key: string) => {
    if (!c) return;
    const current = (c[group] as Record<string, number>)[key] ?? 0;
    change("stats", { [`${group}.${key}`]: current + 1 }, (d) => {
      const stats = d[group] as Record<string, number>;
      stats[key] = (stats[key] ?? 0) + 1;
    });
  };

  const resources: HudResource[] = [
    { key: "hp", label: t("common.health"), v: r?.hp, max: r?.maxHp },
    { key: "stagger", label: t("common.stagger"), v: r?.stagger, max: r?.maxStagger },
    { key: "sanity", label: t("common.sanity"), v: r?.sanity, max: r?.maxSanity },
    { key: "light", label: t("common.light"), v: r?.light, max: r?.maxLight },
  ];
  const others = Object.values(table.tokens).filter((t) => t.id !== mine?.id && (!t.status?.knockedOut || revivable(table, t)));
  const stats = [
    ...PRIMARY_STATS.map((s) => ({ key: s.key as string, label: s.label, v: c?.primary[s.key] ?? 0 })),
    ...SECONDARY_STATS.map((s) => ({ key: s.key, label: s.label, v: c?.secondary[s.key] ?? 0 })),
  ];
  const cards = cardsIn(category);
  const turnChips = phoneTurnOrder(combat, table.tokens, mine?.id);
  const logLines = overlay === "log" || desktop ? phoneLog(table.log, desktop ? 200 : 60) : [];
  const chatUnread = overlay === "log" || desktop ? 0 : unreadChat(table.chat, chatSeen, user?.id ?? "");
  const gmPopups = (snapshot.popups ?? []).filter((p) => !closedPopups.includes(p.id));
  const closeGmPopup = (popupId: string) => {
    setClosedPopups((x) => [...x, popupId]);
    void act({ type: "closePopup", popupId }).then((ok) => !ok && setClosedPopups((x) => x.filter((y) => y !== popupId)));
  };

  // ---- The computer layout: tools by key, and its key handler ----
  const craftingShown = craftingOn(gameDoc.data) || partyStashOn(gameDoc.data);
  const openTool = (tool: ToolKey) => {
    if (tool === "story") return canStoryRoll && mine && setOverlay("story");
    if (tool === "emote") return mine && setOverlay("emote");
    if (tool === "quests") return questsOn && setOverlay("quests");
    if (tool === "crafting") return craftingShown && setOverlay("crafting");
    if (tool === "targets") return page && combat && mine && setOverlay("targets");
    setOverlay(tool);
  };
  /** A tool's key, shown on its button on the computer layout. */
  const kbd = (tool: ToolKey) => (desktop ? <kbd className="act-key">{keyOfTool(tool)}</kbd> : null);
  keyHandler.current = (e) => {
    const el = e.target as HTMLElement | null;
    const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const popupOpen = !!(overlay || panel || pending || viewing || loading || giving || switching || handAsk || coverAsk || choiceAsk) || !!document.querySelector('[aria-modal="true"]');
    const k = hotkeyOf(e, { typing, popupOpen });
    if (!k) return;
    if (k.kind === "page") {
      const card = cards[k.index];
      if (!card || !combat || !mine) return;
      e.preventDefault();
      if (selected[category] === card.id) clearSelection();
      else selectCard(category, card);
    } else if (k.kind === "endTurn") {
      if (!canAct) return;
      e.preventDefault();
      // With a free Speed Die and Light to spend, End turn asks twice, as its button does.
      if (endTurnAsks && Date.now() - spaceAt.current > END_TURN_CONFIRM_MS) {
        spaceAt.current = Date.now();
        setNotice(t("desk.spaceAgain"));
        return;
      }
      spaceAt.current = 0;
      setNotice("");
      endTurn();
    } else if (k.kind === "clear") {
      if (page || target) clearSelection();
    } else if (k.kind === "chat") {
      const box = document.querySelector<HTMLInputElement>(".pd-side .chat-say input");
      if (!box) return;
      e.preventDefault();
      box.focus();
    } else openTool(k.tool);
  };
  // What clicking the map does right now, under it.
  const mapHint = !mine
    ? ""
    : combat && page && selectedCard
      ? mass ? t("desk.hintTargets") : t("desk.hintTarget", { page: page.name || t("play.thisPage") })
      : combat
        ? canAct ? t("desk.hintMove", { n: combat.movementLeft }) : t("desk.hintWait")
        : t("desk.hintWalk");

  // One row under the portrait and resources (on a computer: a bar over the map in combat, the dock's toolbelt out of it).
  const actions = (
        <div className="pt-actions" data-tour="phone-actions">
          {canStoryRoll && (
            <button type="button" className="act" disabled={!mine} aria-label={t("play.storyRoll")} title={t("play.storyRoll")} onClick={() => setOverlay("story")}>
              <Dices aria-hidden="true" />
              <span className="act-label">{t("play.storyRoll")}</span>
              {kbd("story")}
            </button>
          )}
          <button type="button" className="act" aria-label={t("play.cycleCharacters")} title={t("play.cycleCharacters")} onClick={() => setOverlay("cycle")}>
            <RefreshCw aria-hidden="true" />
            <span className="act-label">{t("play.cycle")}</span>
            {kbd("cycle")}
          </button>
          {tablesOn && (
            <button type="button" className="act" aria-label={t("play.tables")} title={t("play.tables")} onClick={() => setOverlay("tables")}>
              <Scroll aria-hidden="true" />
              <span className="act-label">{t("play.tables")}</span>
            </button>
          )}
          {(craftingOn(gameDoc.data) || partyStashOn(gameDoc.data)) && (
            <button type="button" className="act" aria-label={t("play.crafting")} title={t("play.crafting")} onClick={() => setOverlay("crafting")}>
              <Hammer aria-hidden="true" />
              <span className="act-label">{t("play.crafting")}</span>
              {kbd("crafting")}
            </button>
          )}
          {questsOn && (
            <button type="button" className="act" aria-label={t("play.quests")} title={t("play.quests")} onClick={() => setOverlay("quests")}>
              <Flag aria-hidden="true" />
              <span className="act-label">{t("play.quests")}</span>
              {kbd("quests")}
            </button>
          )}
          <button type="button" className="act" aria-label={t("play.askGm")} title={t("play.askGm")} onClick={() => setOverlay("ask")}>
            <CircleHelp aria-hidden="true" />
            <span className="act-label">{t("play.ask")}</span>
            {kbd("ask")}
          </button>
          <button type="button" className="act messages-button" aria-label={t("play.chatAndLog")} title={t("play.chatAndLog")} onClick={() => setOverlay("log")}>
            <ScrollText aria-hidden="true" />
            <span className="act-label">{t("play.chat")}</span>
            {chatUnread > 0 && (
              <span className="count-badge" aria-label={t("play.unread", { n: chatUnread })}>
                {chatUnread}
              </span>
            )}
          </button>
          {mine && (
            <button type="button" className="act" aria-label={t("play.emote")} title={t("play.emote")} onClick={() => setOverlay("emote")}>
              <Smile aria-hidden="true" />
              <span className="act-label">{t("play.react")}</span>
              {kbd("emote")}
            </button>
          )}
          {user && gameDoc.data && <PhoneMessages gameId={id} game={gameDoc.data} uid={user.id} />}
          {callLinkOf(gameDoc.data) && (
            <a className="act" href={callLinkOf(gameDoc.data)} target="_blank" rel="noopener noreferrer" aria-label={t("play.joinCall")}>
              <Headphones aria-hidden="true" />
              <span className="act-label">{t("play.call")}</span>
            </a>
          )}
          <RulesButton className="act" icon />
          {/* A computer can switch between the two layouts; the pick stays on this device. */}
          {desktop ? (
            <button type="button" className="act layout-switch" aria-label={t("desk.usePhone")} title={t("desk.usePhone")} onClick={() => layout.setChoice("phone")}>
              <Smartphone aria-hidden="true" />
              <span className="act-label">{t("desk.phone")}</span>
            </button>
          ) : (
            layout.fits && (
              <button type="button" className="act layout-switch" aria-label={t("desk.useComputer")} title={t("desk.useComputer")} onClick={() => layout.setChoice("desktop")}>
                <Monitor aria-hidden="true" />
                <span className="act-label">{t("desk.computer")}</span>
              </button>
            )
          )}
        </div>
  );

  return (
    <RulesProvider enabled={rulesOn} effects={effectLibrary} shell="overlay">
    <main className={"player-screen" + (desktop ? " desktop" + (combat ? " in-combat" : " calm") : "")}>
      <RoundCard round={combat?.round} />
      <RoundSummaryCard table={snapshot.table} view="phone" />
      <RulesTip game={gameDoc.data} table={table} />
      {/* ---- Top: who you are, resources, actions ---- */}
      <section className="player-top" data-tour="phone-you">
        <button type="button" className="pt-who" aria-label={t("play.characterInfo")} onClick={() => setOverlay("info")}>
          <Portrait token={mine} size={64} />
          <span className="pt-name">{mine?.name ?? c?.name ?? "…"}</span>
        </button>
        <div className="pt-res">
          {resources.map((x) => (
            <ResourceTile key={x.key} res={x} />
          ))}
        </div>
        {!desktop && actions}
      </section>
      {desktop && actions}
      {/* ---- The computer layout: the map, and turn order, chat and the log beside it ---- */}
      {desktop && (
        <section className="pd-map gm-map-area" aria-label={t("desk.map")} style={{ "--map-ratio": `${table.map.width / table.map.height}` } as React.CSSProperties}>
          <div className="gm-map-frame">
            <MapView key={table.map.id ?? ""} overlay>
              <Grid
                state={table}
                selectedId={mine?.id}
                activeId={active?.id}
                reachable={reachable}
                fog="players"
                fx={fx}
                speed={speed}
                story={story}
                vfx={vfx}
                studio={studio}
                pings={snapshot.pings}
                emotes={snapshot.emotes}
                onPing={(x, y) => client?.ping(x, y)}
                onTokenClick={(tk) => {
                  // With a Page picked, clicking someone aims it at them.
                  if (combat && mine && page && selectedCard && tk.id !== mine.id) pickTarget(tk.id);
                }}
                onCellClick={(x, y) => {
                  if (!mine) return;
                  if (!combat) return void act({ type: "move", tokenId: mine.id, x, y });
                  if (canAct && reachable?.has(`${x},${y}`)) void act({ type: "turnMove", x, y });
                }}
              />
            </MapView>
          </div>
          {mapHint && (
            <p className="pd-map-hint small" role="status">
              {mapHint}
            </p>
          )}
        </section>
      )}
      {desktop && (
        <aside className="pd-side" aria-label={t("play.chatAndLog")}>
          {combat && turnChips.length > 0 && (
            <section className="pd-turns">
              <h3>{t("common.round", { n: combat.round })}</h3>
              <ol aria-label={t("play.turnOrderLabel")}>
                {turnChips.map((x) => (
                  <li key={x.tokenId} className={(x.current ? "current" : "") + (x.mine ? " mine" : "")}>
                    <Portrait token={table.tokens[x.tokenId]} size={24} />
                    <span>{x.name}</span>
                    {x.mine && <span className="chip static">{t("common.you")}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}
          <ChatPanel className="pd-chat" lines={table.chat} me={user?.id} title={t("play.chat")} emptyText={t("play.chatEmpty")} placeholder={t("desk.chatSay")} onSend={(text) => act({ type: "chat", text })} />
          <div className="gm-log pd-log">
            <h3>{t("play.tableLog")}</h3>
            {logLines.length === 0 ? (
              <p className="muted small">{t("play.logEmpty")}</p>
            ) : (
              <ol className="log">
                {logLines.map((l, i) => (
                  <li key={`${table.log.length}-${i}`} className={l.detail ? "detail" : ""}>
                    <RulesText text={l.text} />
                    {l.why && <WhyButton why={l.why} label={t("play.why")} />}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </aside>
      )}
      {/* ---- Middle: everything about this moment. It scrolls on its own, so the hand never leaves the screen. ---- */}
      <div className="player-mid">
      {/* Effects on you: tap an icon for what it does. Always one row tall, so nothing under it moves. */}
      <EffectsBar className="player-effects" effects={mine?.effects ?? []} library={effectLibrary} size={44} empty={t("play.noEffects")} />

      {/* ---- Turn state ---- */}
      <div key={myTurn ? "mine" : "other"} className={"turn-strip" + (myTurn ? " mine" : "")} data-tour="phone-turn">
        {combat ? (
          <span>
            <strong>{myTurn ? t("play.yourTurn") : active ? t("play.theirTurn", { name: active.name }) : t("play.someoneElsesTurn")}</strong> · {t("common.round", { n: combat.round })} · {t(`phase.${combat.phase}`)}
            {canAct && ` · ${t("play.movement", { n: combat.movementLeft })}`}
          </span>
        ) : (
          <span>{t("play.notInCombat")}</span>
        )}
        {mine && (!combat || canAct) && (
          <button type="button" className="chip move-chip" onClick={() => setOverlay("move")}>
            <Footprints aria-hidden="true" /> {t("play.move")}
          </button>
        )}
        <ConnectionBadge status={snapshot.status} />
      </div>
      {combat && turnChips.length > 1 && !desktop && (
        <ol className="phone-turn-order" aria-label={t("play.turnOrderLabel")}>
          {turnChips.map((x) => (
            <li key={x.tokenId} className={(x.current ? "current" : "") + (x.mine ? " mine" : "")} title={x.name}>
              <Portrait token={table.tokens[x.tokenId]} size={30} />
              <span className="pto-name">{x.mine ? t("common.you") : x.name}</span>
            </li>
          ))}
        </ol>
      )}
      <TrackerStrip table={table} offset={snapshot.hostOffset} className="player-trackers" />
      {user && playersUseMapOn(gameDoc.data) && <NearbyStrip table={table} uid={user.id} act={act} />}
      <PhoneSoundControls sound={snapshot.table?.sound} local={localSound} />
      <SoundPlayer sound={snapshot.table?.sound} offset={snapshot.hostOffset} volume={localSound.volume} muted={localSound.muted} />
      <MapSounds map={table.map} listeners={mine ? [mine] : []} volume={localSound.volume} muted={localSound.muted} />
      {speed && combat && <SpeedRollCard step={speed} tokenId={mine?.id} order={combat.order} />}
      {myStory && <StoryRollCard step={myStory} />}
      {mine?.status?.staggered && (
        <div className="player-msg staggered" role="status">
          <strong>{t("play.staggered")}</strong> {t("play.staggeredText", { n: STAGGERED_RESISTANCE })}{" "}
          {combat && (STAGGER_UPKEEPS - (mine.status.staggerUpkeeps ?? 0) <= 1 ? t("play.recoverNext") : t("play.recoverAfter", { n: STAGGER_UPKEEPS - (mine.status.staggerUpkeeps ?? 0) }))}
        </div>
      )}
      {panic && (
        <div className="player-msg panic" role="status">
          <strong>{t("play.panic", { type: PANIC_TYPES[panic].label })}</strong> {t("play.panicText", { effect: PANIC_TYPES[panic].effect[0].toUpperCase() + PANIC_TYPES[panic].effect.slice(1) })}{" "}
          {PANIC_UPKEEPS - (mine?.status?.panicUpkeeps ?? 0) <= 1 ? t("play.recoverNext") : t("play.recoverAfter", { n: PANIC_UPKEEPS - (mine?.status?.panicUpkeeps ?? 0) })}
        </div>
      )}
      {(error || notice) && (
        <button type="button" className={"player-msg" + (error ? " error" : "")} onClick={() => (setError(""), setNotice(""))}>
          {error || notice}
        </button>
      )}


      {/* ---- Middle: your slotted Pages, with a clash preview for each clash (like Cycle characters) ---- */}
      {combat && mine && myDice > 0 && (
        <section className="player-slots" aria-label={t("play.yourSlotted")}>
          <SpeedDiceRows table={table} tokenId={mine.id} onOpenPage={(p) => setViewing({ page: p })} preview odds={playersSeeClashOddsOn(gameDoc.data)} />
        </section>
      )}

      </div>

      {/* ---- Bottom: Pages you can use, and End turn under your thumb ---- */}
      <section className="player-bottom" data-tour="phone-hand">
        {/* Plan ahead: under the thumb, above the hand, when the turn comes. */}
        {planReady && canAct && page && selectedCard && (
          <div className="player-msg plan-ready" role="status">
            <span>
              <strong>{t("play.planReady")}</strong> {page.name}
              {planTarget ? ` → ${planTarget.name}` : ""}
              {problem && !PICK_PROMPTS.some((k) => t(k) === problem) ? ` · ${problem}` : ""}
            </span>
            <span className="plan-ready-actions">
              {!problem ? (
                <button type="button" className="chip go" onClick={() => (setPlanReady(false), use(category, selectedCard, targets))}>
                  {t("play.planUse")}
                </button>
              ) : (
                mass && (
                  <button type="button" className="chip" onClick={() => setOverlay("targets")}>
                    {t("play.chooseTarget")}
                  </button>
                )
              )}
              <button type="button" className="chip" onClick={() => (setPlanReady(false), clearSelection())}>
                {t("play.planChange")}
              </button>
            </span>
          </div>
        )}
        {combat && mine && deck && (
          // Always one row tall, and Clear comes first, so picking a Page never moves End turn or Clear.
          <div className="select-strip">
            {(page || target) && (
              <button type="button" className="chip" onClick={() => clearSelection()}>
                {t("play.clear")}
              </button>
            )}
            {planning && (
              <span className="chip static plan-chip" role="status" title={t("play.plannedHint")}>
                {t("play.planned", { page: page!.name })}
                {planTarget ? ` → ${planTarget.name}` : ""}
              </span>
            )}
            {problem && !planning && !PICK_PROMPTS.some((k) => t(k) === problem) && (
              <span className="chip static warn" role="status">
                {problem}
              </span>
            )}
            {page && selectedCard && combat.nonLethalBlows && page.type !== "instant" && (
              <button type="button" className={"chip" + (nonLethal ? " active" : "")} aria-pressed={nonLethal} title={t("play.nonLethalHint")} onClick={() => setNonLethal((v) => !v)}>
                {t("play.nonLethal")}
              </button>
            )}
            {page && selectedCard && canThrow(page) && !mass && !down && (
              <button
                type="button"
                className={"chip" + (throwing ? " active" : "")}
                aria-pressed={throwing}
                title={t("play.throwHint", { name: page.weaponName ?? t("play.yourWeapon"), n: page.throwRange ?? 0 })}
                onClick={() => {
                  setThrowing((v) => !v);
                  // A target picked for the Page as it was may be out of the throw's reach.
                  setTarget(undefined);
                }}
              >
                {t("play.throw")}
              </button>
            )}
            {!page &&
              myThrown.map((w) => {
                const near = !!mine && Math.max(Math.abs(mine.x - w.x), Math.abs(mine.y - w.y)) <= 1;
                return (
                  <button
                    type="button"
                    key={w.weaponId}
                    className="chip"
                    disabled={!canAct || !near}
                    title={near ? t("play.pickUpHint") : t("play.pickUpFar", { name: w.name })}
                    onClick={() => void act({ type: "pickUpWeapon", weaponId: w.weaponId })}
                  >
                    {t("play.pickUp", { name: w.name })}
                  </button>
                );
              })}
            {page && selectedCard && !problem && !planReady && (
              <button type="button" className="chip go" onClick={() => use(category, selectedCard, targets)}>
                {mass ? t("play.useOn", { n: targets.length }) : t("play.use")}
              </button>
            )}
          </div>
        )}
        <div className="pb-main">
          <div className="hand-row" role="list" aria-label={t("play.handLabel", { category: t(`play.cat.${category}`) })}>
            {category === "ego" && combat && mine && cards.length > 0 && egoLocked(combat, mine.id) && <p className="muted small hand-empty">{t("play.egoLocked")}</p>}
            {combat && deck ? (
              cards.length ? (
                cards.map((card, i) => {
                  const p = combat.pages?.[card.pageId];
                  if (!p) return null;
                  // On a computer a click picks the Page (then click a target on the map); a second click opens it.
                  const open = () => setViewing({ page: p, card, category });
                  const onClick = desktop && mine ? () => (selected[category] === card.id ? open() : selectCard(category, card)) : open;
                  return (
                    <div role="listitem" key={card.id} className={desktop ? "hand-slot" : undefined}>
                      {desktop && i < 9 && <kbd className="hand-key">{i + 1}</kbd>}
                      <PvCard page={p} size="hand" from={weaponOfPage(c, p.id)} selected={selected[category] === card.id} dim={p.cost > (r?.light ?? 0)} onClick={onClick} />
                    </div>
                  );
                })
              ) : (
                <p className="muted small hand-empty">{category === "combat" ? t("play.noPagesInHand") : t("play.noneAvailable")}</p>
              )
            ) : (
              <p className="muted small hand-empty">
                {category === "combat" ? (
                  <>
                    {t("play.handAtStart")} <Link to={`${sheetUrl}?tab=decks`}>{t("play.editDecks")}</Link>
                  </>
                )
                  : category === "ego"
                    ? t("play.egoReady", { n: c?.ego?.length ?? 0 })
                    : t("play.toolsReady")}
              </p>
            )}
          </div>
          <div className="pb-cats">
            {CATEGORIES.map((x) => (
              <button
                type="button"
                key={x.key}
                className={"cat" + (category === x.key ? " active" : "") + (selected[x.key] ? " has-pick" : "")}
                aria-pressed={category === x.key}
                onClick={() => setCategory(x.key)}
              >
                {t(`play.cat.${x.key}`)}
              </button>
            ))}
          </div>
        </div>
        {canAct &&
          (endTurnAsks ? (
            <ConfirmButton className="big-button end-turn" aria-keyshortcuts={desktop ? "Space" : undefined} data-key={desktop ? t("desk.space") : undefined} confirmLabel={t("play.endAnyway")} confirmHint={t("play.endAnywayHint")} ms={3000} onConfirm={endTurn}>
              <Check aria-hidden="true" />
              {t("play.endTurn")}
            </ConfirmButton>
          ) : (
            <button type="button" className="big-button end-turn" aria-keyshortcuts={desktop ? "Space" : undefined} data-key={desktop ? t("desk.space") : undefined} onClick={endTurn}>
              <Check aria-hidden="true" />
              {t("play.endTurn")}
            </button>
          ))}
      </section>

      {/* ---- Popups ---- */}
      {overlay === "cycle" && (
        <CycleCharacters
          table={table}
          meId={mine?.id}
          library={effectLibrary}
          onClose={() => setOverlay(null)}
          onOpenPage={(p) => setViewing({ page: p })}
          recovery={{
            shows: (t) => !!combat && canRecoverFromPanic(table, mine, t),
            blocked: !canAct ? t("play.onYourTurn") : combat?.panicRecoveryUsed ? t("play.panicTried") : "",
            onUse: (t) => void actWithDice(storyAsk(), { type: "panicRecovery", tokenId: t.id }).then((ok) => ok && setOverlay(null)),
          }}
          revive={{
            shows: (t) => !!combat && canRevive(table, mine, t),
            blocked: !canAct ? t("play.onYourTurn") : combat?.koRecoveryUsed ? t("play.reviveTried") : "",
            onUse: (t) => void actWithDice(storyAsk(), { type: "koRecovery", tokenId: t.id }).then((ok) => ok && setOverlay(null)),
          }}
        />
      )}
      {overlay === "move" && mine && (
        <MoveMap table={table} mine={mine} myTurn={canAct} activeId={active?.id} act={act} onClose={() => setOverlay(null)} walls={wallsBlockMovementOn(gameDoc.data)} pings={snapshot.pings} emotes={snapshot.emotes} onPing={(x, y) => client?.ping(x, y)} />
      )}
      {overlay === "log" && (
        <Overlay title={t("play.chatAndLog")} onClose={() => setOverlay(null)}>
          <div className="phone-talk">
            <ChatPanel
              lines={table.chat}
              me={user?.id}
              title={t("play.chat")}
              emptyText={t("play.chatEmpty")}
              placeholder={t("play.chatSay")}
              onSend={(text) => act({ type: "chat", text })}
            />
            <h3 className="phone-log-head">{t("play.tableLog")}</h3>
            {logLines.length === 0 ? (
              <p className="muted">{t("play.logEmpty")}</p>
            ) : (
              <ol className="log phone-log">
                {logLines.map((l, i) => (
                  <li key={`${table.log.length}-${i}`} className={l.detail ? "detail" : ""}>
                    <RulesText text={l.text} />
                    {l.why && <WhyButton why={l.why} label={t("play.why")} />}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Overlay>
      )}
      {overlay === "emote" && mine && (
        <Overlay title={t("play.emoteTitle", { name: mine.name })} onClose={() => setOverlay(null)} className="emote-sheet">
          <p className="muted small">{t("play.emoteHint")}</p>
          <EmotePicker
            onPick={(key) => {
              client?.emote(mine.id, key);
              setOverlay(null);
            }}
          />
        </Overlay>
      )}
      {overlay === "tables" && (
        <Overlay title={t("play.randomTables")} onClose={() => setOverlay(null)}>
          <PlayerTables gameId={id} uid={user?.id} table={table} act={act} />
        </Overlay>
      )}
      {overlay === "crafting" && (
        <Overlay title={t("play.crafting")} onClose={() => setOverlay(null)}>
          {c ? <CraftingPanel
              c={c}
              library={library ?? {}}
              crafts={table?.crafts ?? []}
              online={!!client}
              act={act}
              crafting={craftingOn(gameDoc.data)}
              stash={partyStashOn(gameDoc.data) ? (table?.stash ?? []) : undefined}
              party={Object.entries(partySheets ?? {})
                .filter(([uid]) => uid !== user?.id)
                .map(([uid, s]) => ({ uid, name: s.name || "A player", items: s.inventory?.items ?? [] }))}
            /> : <p className="muted">{t("play.createCharacter")}</p>}
        </Overlay>
      )}
      {user && <RankUpCard gameId={id} uid={user.id} c={c} formulas={gameStatFormulas(gameDoc.data)} enabled={prefs.rankUpCard} sheetUrl={sheetUrl} />}
      {overlay === "ask" && (
        <Overlay title={t("play.askGm")} onClose={() => setOverlay(null)}>
          <AskGm questions={table?.questions ?? []} online={!!client} act={act} />
        </Overlay>
      )}
      {overlay === "quests" && (
        <Overlay title={t("play.quests")} onClose={() => setOverlay(null)}>
          {playerQuests.error ? (
            <p className="error">{playerQuests.error}</p>
          ) : playerQuests.quests ? (
            <QuestLog quests={playerQuests.quests} />
          ) : (
            <InlineLoader />
          )}
        </Overlay>
      )}
      {overlay === "info" && (
        <Overlay title={t("play.characterInfo")} onClose={() => setOverlay(null)}>
          {c ? (
            <>
            <Link className="small" to={sheetUrl}>
              {t("play.openSheet")}
            </Link>
            {mine?.looks && mine.looks.length > 1 && (
              <div className="info-looks">
                <span className="small muted">{t("play.tokenLook")}</span>
                <LookSwitcher looks={mine.looks} current={mine.look} color={mine.color} disabled={!client} onPick={(look) => void act({ type: "setLook", tokenId: mine.id, look })} />
              </div>
            )}
            <div className="info-grid">
              {INFO_BUTTONS.map((key) => (
                <button type="button" key={key} className="info-tile" onClick={() => (setPanel(key), setOverlay(null))}>
                  <span className="car-letter">{key}</span>
                  <span className="car-label">{t(`play.info.${key}`)}</span>
                </button>
              ))}
            </div>
            </>
          ) : (
            <Link className="big-button" to={sheetUrl}>
              {t("play.createCharacter")}
            </Link>
          )}
        </Overlay>
      )}
      {panel && c && (
        <Overlay title={t(`panel.${panel}`)} onClose={() => setPanel(null)}>
          {panel === "PS" ? (
            // Every Passive and Proficiency, by when it fires; "Matters now" with Advanced clash details on.
            <PassivesPanel c={c} library={effectLibrary} gameId={id} moment={momentOf(combat, table?.tokens ?? {}, mine?.id)} clashDetails={prefs.clashDetails} />
          ) : (
            <InfoPanel panel={panel} c={c} sheetUrl={sheetUrl} onOpenPage={(p) => setViewing({ page: p })} onUseItem={useItem} onRaiseStat={raiseStat} onPickAmmo={switchAmmo ? setSwitching : undefined} onGiveItem={client ? setGiving : undefined} />
          )}
          <button type="button" onClick={() => (setPanel(null), setOverlay("info"))}>
            {t("play.backToInfo")}
          </button>
        </Overlay>
      )}
      {pending && combat && combat.pages[pending.card.pageId] && (
        <SlotChoice
          table={table}
          page={combat.pages[pending.card.pageId]}
          meId={mine?.id}
          targetId={pending.target}
          odds={playersSeeClashOddsOn(gameDoc.data)}
          simOdds={(targetDie) => {
            // Only when the GM shows the target's Passives: the odds then use what this player can see.
            const target = table.tokens[pending.target];
            if (!mine || !c || !target || !isShown(target, "gear") || !playersSeeClashOddsOn(gameDoc.data)) return undefined;
            const loadout = characterLoadout(c, effectLibrary, { weaponProperties: weaponPropertiesOn(gameDoc.data), massAttackWeaponRange: massAttackWeaponRangeOn(gameDoc.data), equipmentBreaks: equipmentBreaksOn(gameDoc.data), proficiencyRanks: proficiencyRanksOn(gameDoc.data) });
            const ctx = contextFrom({ loadouts: { [mine.id]: loadout }, effects: effectLibrary, flags: {} });
            return simulatedOdds(table, { uid: user!.id, role: "player", displayName: "" }, mine.id, sourceOf(pending.category), pending.card.id, pending.target, targetDie, ctx, 30);
          }}
          onClose={() => setPending(null)}
          onPick={(how) => {
            setPending(null);
            void place(pending.category, pending.card, [pending.target], how);
          }}
        />
      )}
      {giving && (
        <GiveItem
          item={giving}
          players={Object.entries(gameDoc.data?.members ?? {})
            .filter(([uid, m]) => m.role === "player" && uid !== user?.id)
            .map(([uid, m]) => ({ uid, name: Object.values(table?.tokens ?? {}).find((x) => x.ownerId === uid && x.side === "player")?.name || m.displayName || t("play.aPlayer") }))}
          onGive={(to, count) => act({ type: "giveItem", itemId: giving.id, to, count })}
          onClose={() => setGiving(null)}
        />
      )}
      {switching && (
        <AmmoSwitch
          item={switching}
          current={loaded}
          onSwitch={() => user && void updateDoc(doc(db, "games", id, "characters", user.id), { loadedAmmo: switching.id }).catch((e) => setError(friendlyError(e)))}
          onClose={() => setSwitching(null)}
        />
      )}
      {loading && combat && (
        <Overlay title={ammo.length ? t("play.pickAmmo") : t("play.noAmmo")} onClose={() => setLoading(null)}>
          {ammo.length === 0 ? (
            <>
              <p className="small">{t("play.noAmmoText", { page: combat.pages[loading.card.pageId]?.name || t("play.thisRanged") })}</p>
              <div className="row">
                <button type="button" onClick={() => setLoading(null)}>
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  className="big-button"
                  onClick={() => {
                    const l = loading;
                    setLoading(null);
                    void place(l.cat, l.card, l.targets, { ...l.how, noAmmo: true });
                  }}
                >
                  {t("play.useAsMelee")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="muted small">{t("play.ammoLoaded", { page: combat.pages[loading.card.pageId]?.name || t("play.thisRanged") })}</p>
              <ul className="plain target-list">
                {ammo.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      className="target-pick ammo-pick"
                      onClick={() => {
                        const l = loading;
                        setLoading(null);
                        void place(l.cat, l.card, l.targets, { ...l.how, ammo: i.id });
                      }}
                    >
                      <strong>{i.name || t("play.ammo")}</strong>
                      <span className="muted small">{i.free === i.count ? t("play.ammoLeft", { n: i.count }) : t("play.ammoFree", { free: i.free, n: i.count })}</span>
                      {!!i.effectIds?.length && (
                        <span className="small ammo-effects">{t("play.onEachShot", { effects: i.effectIds.map((x) => effectLibrary[x]?.name).filter(Boolean).join(", ") })}</span>
                      )}
                      {i.description && <span className="muted small ammo-desc">{i.description}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Overlay>
      )}
      {coverAsk && combat && combat.pages[coverAsk.pageId] && (
        <Overlay title={t("play.fullCover")} onClose={() => setLater((x) => [...x, coverAsk.id])}>
          <FullCoverChoice
            slot={coverAsk}
            page={combat.pages[coverAsk.pageId]}
            target={table.tokens[coverAsk.targets[0]?.tokenId]?.name ?? t("play.yourTarget")}
            owner={mine?.name ?? t("common.you")}
            decides
            act={(a) => void act(a)}
          />
          <p className="muted small">{t("play.coverLater")}</p>
        </Overlay>
      )}
      {choiceAsk && !coverAsk && (
        <Overlay title={t("play.choose.title", { name: choiceAsk.name })} onClose={() => setLater((x) => [...x, choiceAsk.id])}>
          <div className="choice-picks">
            {choiceAsk.choices.map((ch, i) => (
              <button key={i} type="button" className={"choice-pick" + (i === choiceAsk.fallback ? " fallback" : "")} onClick={() => void act({ type: "chooseEffect", choiceId: choiceAsk.id, index: i })}>
                <strong>{ch.label}</strong>
                <span className="muted small">{describeChoice(ch, effectLibrary)}</span>
              </button>
            ))}
          </div>
          <p className="muted small">{t("play.choose.later", { label: choiceAsk.choices[choiceAsk.fallback]?.label ?? "" })}</p>
        </Overlay>
      )}
      {overlay === "targets" && (
        <Overlay title={mass ? t("play.problem.pickTargets") : t("play.problem.pickTarget")} onClose={() => setOverlay(null)}>
          {page && <p className="muted small">{t("play.targetsHint", { page: page.name || t("play.thisPage") })}</p>}
          <ul className="plain target-list">
            {others.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  className={"target-pick" + (targets.includes(x.id) ? " active" : "") + (page ? (inRange.has(x.id) ? " near" : " far") : "")}
                  disabled={mass && !canAct}
                  onClick={() => pickTarget(x.id)}
                >
                  <Portrait token={x} size={36} />
                  <span>{x.name}</span>
                  <span className="muted small">
                    {page ? (!inRange.has(x.id) ? t("play.outOfRange") : reach && mine && moveCost(mine, x) > pageRange(reach) ? t("play.guardAlly") : t("play.inRange")) : t(`play.side.${x.side}`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {mass && selectedCard && (
            <button type="button" className="big-button" disabled={!!problem} onClick={() => (setOverlay(null), void place(category, selectedCard, targets))}>
              {t("play.useOnTargets", { n: targets.length })}
            </button>
          )}
        </Overlay>
      )}
      {overlay === "story" && mine && canStoryRoll && (
        <Overlay title={t("play.storyRollTitle")} onClose={() => setOverlay(null)}>
          <p className="muted small">{t("play.storyRollHint", { die: STORY_DIE })}</p>
          <div className="story-grid">
            {stats.map((s) => (
              <button
                type="button"
                key={s.key}
                className="story-stat"
                onClick={() => {
                  setOverlay(null);
                  // The dice show the result here and on the board.
                  void actWithDice(storyAsk(), { type: "storyRoll", tokenId: mine.id, stat: s.key });
                }}
              >
                <span className="story-name">
                  <AnyStatIcon stat={s.key} /> {s.label}
                </span>
                <span className="muted">+{s.v}</span>
              </button>
            ))}
          </div>
        </Overlay>
      )}
      {/* The GM's popups, oldest first, one at a time. */}
      {gmPopups[0] && (
        <GmPopupView
          key={gmPopups[0].id}
          popup={gmPopups[0]}
          more={gmPopups.length - 1}
          stats={Object.fromEntries(stats.map((s) => [s.key, s.v]))}
          canRoll={!!mine}
          onRoll={async (stat) => {
            const popup = gmPopups[0];
            // The dice show the roll on this screen, so the popup closes, unless it has a deal to settle.
            if ((await actWithDice(storyAsk(), { type: "popupRoll", popupId: popup.id, stat })) && !popup.deal) closeGmPopup(popup.id);
          }}
          onBuy={() => void act({ type: "popupBuy", popupId: gmPopups[0].id })}
          onTake={(itemId) => void act({ type: "takeLoot", popupId: gmPopups[0].id, itemId })}
          ahn={characterDoc.data?.ahn ?? 0}
          onClose={() => closeGmPopup(gmPopups[0].id)}
        />
      )}
      {/* Last, so a Page opened from another popup (e.g. Cycle characters) shows on top of it. */}
      {viewing && (
        <PageView
          page={viewing.page}
          from={weaponOfPage(c, viewing.page.id)}
          onClose={() => setViewing(null)}
          action={
            viewing.card && viewing.category
              ? selected[viewing.category] === viewing.card.id
                ? { label: t("play.chooseTarget"), run: () => (setCategory(viewing.category!), setViewing(null), setOverlay("targets")) }
                : { label: t("play.selectPage"), run: () => selectCard(viewing.category!, viewing.card!) }
              : undefined
          }
        />
      )}
      {handAsk && (
        <HandDiceDialog
          ask={handAsk.ask}
          onDone={(dice) => (handAsk.done(dice), setHandAsk(null))}
          onCancel={() => (handAsk.done(null), setHandAsk(null))}
        />
      )}
      <TourStop page="play" />
    </main>
    </RulesProvider>
  );
}
