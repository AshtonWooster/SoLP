// Guided tours (design/onboarding-walkthrough.md): short spotlight walkthroughs of the app. The
// Welcome tour starts once, right after someone makes an account; every tour can be started again
// from Help. A tour is split into chapters, one per page, and each chapter runs when its page opens,
// so a walkthrough can follow the player or GM from their games to a game, a sheet and the table.
//
// Tours are static text shipped with the site, and which tours someone has taken is remembered on
// this device only (localStorage), so tours never read or write the database.

export type TourId = "welcome" | "player" | "gm";

/** The pages a chapter can run on. Each screen says which page it is once its content is on screen. */
export type TourPage = "home" | "game" | "sheet" | "play" | "gm";

/** Whose view of a game page a chapter needs: the GM's buttons or a player's. */
export type TourRole = "gm" | "player";

export interface TourStep {
  /** A CSS selector for what to spotlight, usually [data-tour="..."]. Left out: a card in the middle of the screen. */
  target?: string;
  title: string;
  body: string;
}

export interface TourChapter {
  id: string;
  pages: TourPage[];
  /** For a game page: whose view it needs. A GM's game page doesn't show a player's buttons. */
  role?: TourRole;
  steps: TourStep[];
  /** Shown while the tour waits for this chapter's page: where to go next. */
  goHint: string;
}

export interface Tour {
  id: TourId;
  title: string;
  blurb: string;
  chapters: TourChapter[];
  /** The Help topic to read once the tour is over. */
  helpTopic: string;
  /** Tours to offer on the last card, as buttons. */
  offer?: TourId[];
}

const t = (name: string) => `[data-tour="${name}"]`;
const rail = (label: string) => `.gm-toolbar [aria-label="${label}"]`;

export const TOURS: Tour[] = [
  {
    id: "welcome",
    title: "Welcome tour",
    blurb: "A minute-long look around: your games, the top bar, and where Help lives.",
    helpTopic: "what-is-a-ttrpg",
    offer: ["player", "gm"],
    chapters: [
      {
        id: "welcome",
        pages: ["home", "game"],
        goHint: "Go to Your games to start the tour.",
        steps: [
          {
            title: "Welcome to Seed of Light",
            body: "This is a digital table for the LoR PMTTRPG. The GM runs the game from a laptop, players play from their phones, and the map can go on a TV. Here's a quick look around. You can skip it any time with ✕.",
          },
          { target: t("games"), title: "Your games", body: "Every game you run or play in shows here, on every device you log in on. Tap a game to open it." },
          { target: t("new-game"), title: "Start or join a game", body: "Press New Game to create a game you'll run as GM, or to join a friend's game with the invite code they send you." },
          { target: t("nav-library"), title: "Library", body: "Each campaign's lore, handouts, notes, maps and characters, in one place." },
          { target: t("nav-workshop"), title: "Workshop", body: "Characters, items, effects and maps other GMs have shared, ready to bring into your games." },
          {
            target: t("nav-help"),
            title: "Help is always here",
            body: "Lost? Help has tutorials for players and GMs, how a session goes, and the full ruleset. You can replay this tour, or take the player and GM walkthroughs, from the top of Help.",
          },
          { target: t("nav-settings"), title: "Your settings", body: "Change your theme, turn animations down, and set your display name." },
          {
            title: "Want a closer look?",
            body: "The player walkthrough follows a player from joining a game to their phone at the table. The GM walkthrough covers setting up a game and running it. Both are in Help too.",
          },
        ],
      },
    ],
  },
  {
    id: "player",
    title: "Player walkthrough",
    blurb: "Join a game, make your character, and find your way around your phone at the table.",
    helpTopic: "your-first-combat",
    chapters: [
      {
        id: "join",
        pages: ["home"],
        goHint: "Go to Your games to start the walkthrough.",
        steps: [
          {
            target: t("new-game"),
            title: "Joining a game",
            body: "Your GM sends you an invite link or a six-letter code. A link takes you straight in. For a code, press New Game, pick Join a game, and type it.",
          },
          {
            target: t("games"),
            title: "Open your game",
            body: "Once you've joined, the game shows here with a Player badge. Open it to carry on the walkthrough. If you haven't joined one yet, the walkthrough waits here until you do.",
          },
        ],
      },
      {
        id: "game",
        pages: ["game"],
        role: "player",
        goHint: "Open a game you play in to carry on the player walkthrough.",
        steps: [
          { title: "Your game's page", body: "Everything for this game starts here: your character, your table view, and the game's libraries." },
          { target: t("my-character"), title: "Your character", body: "Make your character here. It walks you through each step, saves as you go, and shows how many steps are left." },
          { target: t("table-view"), title: "Your table view", body: "During a session, open this on your phone. It has your Resources, your hand of Pages and everything you do at the table." },
          { target: t("board"), title: "The board", body: "The shared map. Someone opens it on a TV or tablet everyone can see. You can open it on any screen." },
          { target: t("player-tools"), title: "Libraries", body: "Lore and handouts your GM shares, plus the items and effects for this game." },
          { target: t("sessions"), title: "Sessions", body: "When the next session is, and which times work for you if your GM asks." },
          { target: t("my-character"), title: "Next: your character sheet", body: "Open your character to carry on the walkthrough." },
        ],
      },
      {
        id: "sheet",
        pages: ["sheet"],
        goHint: "Open your character from the game page to carry on.",
        steps: [
          {
            target: t("creator-steps"),
            title: "Step by step",
            body: "The Character tab walks you through your Fixer License, Stats and Personality, then a Summary. Each step shows ✓ when it's done, and the Summary lists anything still to do.",
          },
          { target: t("sheet-tabs"), title: "The rest of your sheet", body: "The other tabs finish the build: your Augment, your Proficiencies, your Equipment and Decks, and your Inventory." },
          { target: t("tab-decks"), title: "Equipment & Decks", body: "Add Weapons and Armor, give them Pages, and build your 12-Page Combat Deck here." },
          {
            title: "Next: the table view",
            body: "When your GM is running the game, go back to the game page and press Open my table view, on your phone if you can. The walkthrough carries on there.",
          },
        ],
      },
      {
        id: "play",
        pages: ["play"],
        goHint: "Open your table view from the game page while your GM is running the game.",
        steps: [
          { target: t("phone-you"), title: "You, at a glance", body: "Your portrait and your four Resources: Health, Stagger Resist, Sanity and Light. Tap your portrait for your full character." },
          { target: t("phone-actions"), title: "Things you can open", body: "Story roll, Cycle (everyone's Speed Dice and slotted Pages), the table log, messages to your GM and the rules." },
          { target: t("phone-turn"), title: "Whose turn it is", body: "In combat this shows whose turn it is, the round and phase, and your Movement. Move lets you step your token." },
          { target: t("phone-hand"), title: "Your hand", body: "Your Pages. Tap one to see it large, then select it and tap a target to slot it. End turn sits here too, under your thumb." },
          { title: "You're ready", body: "That's the table view. For how a fight plays out, read Your first combat in Help." },
        ],
      },
    ],
  },
  {
    id: "gm",
    title: "GM walkthrough",
    blurb: "Create a game, invite players, prepare, and run the table from the GM screen.",
    helpTopic: "run-the-table",
    chapters: [
      {
        id: "create",
        pages: ["home"],
        goHint: "Go to Your games to start the walkthrough.",
        steps: [
          { target: t("new-game"), title: "Create a game", body: "Press New Game and pick Create a game. Give it a name; you can change everything later." },
          { target: t("games"), title: "Open your game", body: "Games you run show here with a GM badge. Open one to carry on the walkthrough." },
        ],
      },
      {
        id: "game",
        pages: ["game"],
        role: "gm",
        goHint: "Open a game you run to carry on the GM walkthrough.",
        steps: [
          { title: "Your game's page", body: "This is where you set up and prepare. Players see a simpler version with their own buttons." },
          { target: t("setup"), title: "Your first session, step by step", body: "This card tracks setup for you: invite players, let them make characters, build a map, make enemies and plan a session." },
          { target: t("invite"), title: "Invite players", body: "Copy the invite link and send it to your players. It walks them through making an account and joining." },
          { target: t("gm-tools"), title: "Your prep tools", body: "The Map editor, the Character editor for enemies and allies, the item, effect and VFX libraries, and the Campaign library." },
          { target: t("game-settings"), title: "Game settings", body: "Rename the game, manage players, and choose what players can edit. New features arrive here switched off." },
          { target: t("board"), title: "The board", body: "The shared map for a TV or tablet. Log in there as yourself; players only see what you reveal." },
          { target: t("run-game"), title: "Next: run the game", body: "On game night, press Run the game on your laptop. Press it now to carry on the walkthrough." },
        ],
      },
      {
        id: "gm-screen",
        pages: ["gm"],
        goHint: "Press Run the game on your game's page to carry on.",
        steps: [
          { title: "The GM screen", body: "This tab hosts the table, so keep it open all session. Players' phones and the board connect through it." },
          { target: t("gm-mode"), title: "Game Mode and Edit Mode", body: "Game Mode runs the table. Edit Mode lets you change maps on this screen while the game keeps running." },
          { target: ".gm-toolbar", title: "Your tools", body: "Everything for running the table is on this rail. Hover a tool for its name, or turn on labels in your settings." },
          { target: rail("Maps"), title: "Maps and characters", body: "Switch maps, and place enemies, allies and encounters from the Characters menu below it." },
          { target: rail("Start combat"), title: "Combat", body: "Start combat when a fight breaks out. Everyone rolls Speed and the combat panel appears on the right." },
          { target: rail("Popups for players"), title: "Talk to your players", body: "Send popups (handouts, Story Roll requests, shops), private messages, and quests." },
          { target: t("gm-log"), title: "The log", body: "Every roll, Clash and change, newest first. Words in it link to the rules." },
          { target: rail("End the session"), title: "Ending a session", body: "When you're done for the night, end the session here. It can write a short recap for everyone." },
          { title: "You're ready to run", body: "That's the GM screen. Run the table in Help goes deeper on each tool." },
        ],
      },
    ],
  },
];

export function tourById(id: string | undefined): Tour | undefined {
  return TOURS.find((x) => x.id === id);
}

/** Which tours this device has finished or skipped, and the one in progress, if any. */
export interface TourState {
  seen: TourId[];
  active?: { tour: TourId; chapter: number };
}

export const EMPTY_TOURS: TourState = { seen: [] };

/** Any stored value, made safe: unknown tours and broken chapters are dropped. */
export function tourStateOf(value: unknown): TourState {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const seen = Array.isArray(v.seen) ? (v.seen.filter((x, i, all) => tourById(x as string) && all.indexOf(x) === i) as TourId[]) : [];
  const a = v.active as { tour?: unknown; chapter?: unknown } | undefined;
  const tour = a && tourById(a.tour as string);
  const chapter = a && typeof a.chapter === "number" && Number.isInteger(a.chapter) ? a.chapter : -1;
  return tour && chapter >= 0 && chapter < tour.chapters.length ? { seen, active: { tour: tour.id, chapter } } : { seen };
}

/** Starts a tour from its first chapter, replacing any tour in progress. */
export function startTour(s: TourState, id: TourId): TourState {
  return { seen: s.seen, active: { tour: id, chapter: 0 } };
}

/** Ends the tour in progress, finished or skipped. Either way it counts as seen and won't start by itself again. */
export function endTour(s: TourState): TourState {
  if (!s.active) return s;
  return { seen: s.seen.includes(s.active.tour) ? s.seen : [...s.seen, s.active.tour] };
}

/** The tour in progress, and the chapter it's waiting on. */
export function currentChapter(s: TourState): { tour: Tour; chapter: TourChapter; index: number } | undefined {
  const tour = s.active && tourById(s.active.tour);
  const chapter = tour?.chapters[s.active!.chapter];
  return tour && chapter ? { tour, chapter, index: s.active!.chapter } : undefined;
}

/**
 * The chapter to run on this page: the first one from the tour's current chapter on that fits the
 * page (and, on a game page, your role). Later chapters count, so someone who goes straight to their
 * game skips the chapter on how to join one.
 */
export function chapterHere(s: TourState, page: TourPage, role?: TourRole): { tour: Tour; chapter: TourChapter; index: number } | undefined {
  const tour = s.active && tourById(s.active.tour);
  if (!tour) return undefined;
  for (let i = s.active!.chapter; i < tour.chapters.length; i++) {
    const c = tour.chapters[i];
    if (c.pages.includes(page) && (!c.role || c.role === role)) return { tour, chapter: c, index: i };
  }
  return undefined;
}

/** After the chapter at `index` finishes: on to the next chapter, or the tour is done. */
export function finishChapter(s: TourState, index: number): TourState {
  const tour = s.active && tourById(s.active.tour);
  if (!tour) return s;
  const next = index + 1;
  return next < tour.chapters.length ? { seen: s.seen, active: { tour: tour.id, chapter: next } } : endTour(s);
}

/** Every [data-tour="..."] name the tours point at, so tests can check each one is in the app. */
export function tourTargets(): string[] {
  const names = new Set<string>();
  for (const tour of TOURS)
    for (const c of tour.chapters)
      for (const step of c.steps) for (const m of (step.target ?? "").matchAll(/\[data-tour="([^"]+)"\]/g)) names.add(m[1]);
  return [...names];
}
