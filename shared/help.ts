// The Help page (/help): tutorials for players and GMs, a walkthrough of how a tabletop RPG works,
// and answers to common problems. It's static text shipped with the site, so reading it costs no
// database reads. Bodies use the Campaign library's Markdown (shared/library.ts), and [[Title]]
// links to another topic by its title. The ruleset itself is the "rules" topic, drawn from the
// rules index (shared/rulesRef.ts) instead of from text here.

import { HOUSE_RULES } from "./ruleset.ts";

export type HelpGroup = "start" | "players" | "gms" | "rules" | "faq";

export const HELP_GROUPS: { id: HelpGroup; title: string; blurb: string }[] = [
  { id: "start", title: "New to tabletop RPGs", blurb: "What this kind of game is and how a session goes." },
  { id: "players", title: "For players", blurb: "Joining a game, making a character and playing from your phone." },
  { id: "gms", title: "For GMs", blurb: "Setting up a game, preparing sessions and running the table." },
  { id: "rules", title: "Rules", blurb: "The full Library of Ruina ruleset, searchable." },
  { id: "faq", title: "Questions and fixes", blurb: "Connections, devices, themes and other common questions." },
];

export interface HelpTopic {
  id: string;
  group: HelpGroup;
  title: string;
  /** One line under the title and in the contents. */
  blurb: string;
  /** Markdown. Empty for the rules topic, which draws the ruleset instead. */
  body: string;
}

/** The topic that shows the ruleset. */
export const RULES_TOPIC = "rules";
/** The stand-ins for numbers the rulebook doesn't give yet (HOUSE_RULES in shared/ruleset.ts). */
export const HOUSE_RULES_TOPIC = "house-rules";

export const HELP_TOPICS: HelpTopic[] = [
  // ---------------------------------------------------------------- New to tabletop RPGs
  {
    id: "what-is-a-ttrpg",
    group: "start",
    title: "What is a tabletop RPG?",
    blurb: "A story you tell together, with dice to decide what happens.",
    body: `A tabletop roleplaying game (a TTRPG, like Dungeons & Dragons) is a story a group tells together. Each **player** plays one character: they decide what that character says and does. One person, the **Game Master (GM)**, plays everyone and everything else: the world, the people in it, and the enemies.

The GM describes a scene. The players say what their characters do. When the outcome is uncertain, the rules and the dice decide whether it works. Then the GM describes what happens next, and the story moves on.

There's no board to win and no script to follow. A good session is one where everyone had fun and the story went somewhere nobody fully planned.

## What makes this game different

Seed of Light plays the **LoR PMTTRPG**, a tabletop game set in the City of Project Moon's *Library of Ruina*. Instead of rolling one die to hit, fights are played with **Pages**: cards from your Combat Deck, each with a few dice. Two Pages aimed at each other **Clash**, die against die, and the higher roll wins.

Characters track four **Resources**: Health, Stagger Resist, Sanity and Light. Light is what you spend to play Pages. See [[Resources and Stats in plain words]] for what each one means.

## What you need

- **Players:** a phone (or any screen) and an account here. That's all; no dice, paper or books.
- **The GM:** a laptop or desktop to run the game from.
- **Optional:** a TV, tablet or second monitor that everyone can see, showing the shared map (the **board**).

## Where to go next

- Playing? Start with [[Join a game]] and [[Make your character]].
- Running a game? Start with [[Create a game and invite players]].
- Want to be shown around? [[Take a guided tour]].
- Want to see how an evening goes? Read [[How a session goes]].`,
  },
  {
    id: "how-a-session-goes",
    group: "start",
    title: "How a session goes",
    blurb: "From sitting down to wrapping up, step by step.",
    body: `A **session** is one sitting of play, usually two to four hours. A **campaign** is many sessions with the same characters, telling one long story.

## Before the session

- The GM prepares: a map or two, the characters the party will meet, and an idea of what might happen. See [[Prepare a session]].
- Players make sure their character is finished. The game page shows how many steps are left.

## At the table

1. **The GM opens the game.** On the game page they press **Run the game**. That tab hosts the table, so it stays open all session.
2. **Someone opens the board** on a screen everyone can see (optional).
3. **Players open their table view** on their phones from the game page.
4. **The GM sets the scene.** Where are you, what do you see, who's here?
5. **Players act.** Talk to people, explore, make plans. When something is uncertain (sneaking past a guard, remembering an old rumour), the GM asks for a **Story Roll**: a d20 plus one of your Stats.
6. **Fights happen in combat.** The GM starts combat, everyone rolls Speed, and you take turns playing Pages from your hand. See [[Your first combat]].
7. **Between fights, the story continues.** Rest, shop, talk, travel.

## Wrapping up

The GM ends the session from the GM screen, which can write a short recap. Characters, inventories and the map are saved, so next time you pick up right where you left off.

## Table manners

- **Share the spotlight.** Give every character a moment.
- **Say what you want, not just what you do.** "I want to get the guard alone" helps the GM more than "I walk over."
- **The GM has the final word** on the rules at the table. Look things up after the session, not in the middle of a tense fight.
- **Talk about limits first.** Agree before the first session on topics your group would rather keep out of the story.`,
  },
  {
    id: "plain-words",
    group: "start",
    title: "Resources and Stats in plain words",
    blurb: "Health, Stagger, Sanity, Light, Rank and Stats without the jargon.",
    body: `The full definitions are in the [[The ruleset]]. Here's the short version.

## The four Resources

- **Health (red):** how much damage you can take. At 0 you're **Knocked Out** and skip your turns.
- **Stagger Resist (yellow):** your footing. Hits wear it down too. At 0 you're **Staggered**: your slotted Pages are lost, you can't act, and you take double damage until you recover.
- **Sanity (blue):** your nerve. Winning Clashes raises it, losing lowers it. At its minimum you **Panic**, which brings a random penalty until you recover.
- **Light (orange):** your energy for Pages. Each Page costs Light, and you get 1 back at the start of each of your turns.

## Rank

**Rank** is how strong a Fixer is, counted down: Rank 10 is a beginner, Rank 1 is a legend. Lower Rank means more Health, more Light and more points to spend. Only the GM changes your Rank.

## Stats

**Primary Stats** (like Fortitude, Prudence, Temperance and Justice) shape your Resources and Story Rolls. For example, Justice sets your Speed in combat and Fortitude adds Health. **Secondary Stats** are narrower skills. You spend points on both when you [[Make your character]].

## Dice and Pages

A **Page** is a card with a Light cost and one or more dice, like *2-7* (rolls from 2 to 7). **Offensive** dice deal damage, **Block** dice reduce it, **Evade** dice dodge it, and **Counter** dice wait to strike back. When two Pages meet, they **Clash** die by die, and the higher roll wins each pair.`,
  },

  // ---------------------------------------------------------------- For players
  {
    id: "join-a-game",
    group: "players",
    title: "Join a game",
    blurb: "Use the invite code or link your GM sends you.",
    body: `Your GM gives you an **invite code** (six letters and numbers) or an **invite link**.

1. Make an account, or log in.
2. **With a link:** open it and you're in.
3. **With a code:** on the front page, press the **New Game** tile under your games, pick **Join a game**, type the code and press **Join**.

The game now shows on your front page every time you log in, on any device. You stay in it until you leave or the GM removes you.

Next: [[Make your character]].`,
  },
  {
    id: "make-your-character",
    group: "players",
    title: "Make your character",
    blurb: "The six steps of the character creator, and what each one asks.",
    body: `Open your game and press **Create my character**. The **Character** tab walks you through the ruleset's steps, with **Back** and **Next** (or tap a step at the top). Each step shows ✓ when it's done, and everything saves as you go.

1. **Fixer License:** tap the photo to upload a portrait, then fill in your name, occupation, age, appearance and the rest. Your Rank shows here; the GM sets it. Under **Token looks**, add other pictures for your token (Bleeding, Angry…); at the table, tap your portrait to switch between them.
2. **Stats:** spend your Primary and Secondary points. Health, Stagger, Sanity, Light and Speed update as you go.
3. **Personality:** who your character is, and who they care about.
4. **Summary:** everything on one page, with a **still to do** list. Each item links to the step that fixes it.

The other tabs finish the build:

- **Augment & Proficiencies:** your Augment (a body modification with Passives) and your Proficiencies.
- **Equipment & Decks:** your Weapons and Armor, and the Pages your Weapons give you (Armor slots Passives and resistances, no Pages). Build your **Combat Deck** here. See [[Build your deck]].
- **Inventory:** your Ahn (money) and items. Items come from your GM's item library.

Your GM can lock parts of the sheet (for example Stats once the campaign starts) and can see and edit everything on it.

**Starting kits.** If your GM made some, **Create your character** offers them: pick one to get its Stats, Weapons, Armor, Combat Deck, Augment and Proficiencies, then fill in your License and change anything you like.

**Share.** On your sheet, **Share** draws your character as a picture to save or paste into Discord (tick boxes leave out your Stats or deck). It also gives a **deck code**: text with your Weapons, their Pages and your Combat Deck that a friend pastes into **Use a deck code** on their own sheet. Nothing is uploaded.

**Rank Up.** When your GM raises your Rank, your phone shows what you gained and the points and Proficiencies left to spend. Turn it off under **Rank Up card** in Account settings.`,
  },
  {
    id: "build-your-deck",
    group: "players",
    title: "Build your deck",
    blurb: "Weapons, Armor, Pages, and the 12-card Combat Deck.",
    body: `Your Pages come from your gear. On **Equipment & Decks**:

- **Add a Weapon or Armor** with the big **+**. Give it a name and Rank, then add Passives (each has a cost, up to the max for its Rank).
- **Add Pages to it** with the small **+** beside its Pages. The Page opens as a card you type on directly: cost, name, type (Melee, Ranged, Mass, Instant), each die's type and range, and effects.
- **Build the Combat Deck:** 12 Pages, with any number of copies of Basic Pages and one of each Special Page. Use **−** and **+** under each Page to set its copies.

Your **Auxiliary Deck** fills itself from the Tools in your Inventory, and **E.G.O. Pages** (made on the Decks tab) can each be used once per combat.

You can change your deck any time outside combat. During combat it's locked.`,
  },
  {
    id: "your-phone",
    group: "players",
    title: "Your phone at the table",
    blurb: "The table view: Resources at the top, your sheet in the middle, your hand at the bottom.",
    body: `On the game page, press **Open my table view**. Everything you need during play is on this one screen.

## Top: you

Your portrait, name, and your four Resources. Buttons for **Speed dice**, **End turn** and **Story roll** sit here, plus **Cycle characters** (see anyone's Speed Dice and slotted Pages) and **Effects** (what's on you right now).

## Middle: your sheet

Swipe or tap **‹ ›** between Inventory and Stats, Weapons and Armor, and Augments and Proficiencies. Tap a panel to open it; **✕** goes back. Use items from your Inventory here.

## Bottom: your hand

Your Pages, split into **Combat**, **E.G.O.** and **Auxiliary**. Tap a Page to see it large, with every die's range and effects, and **Select this Page** to pick it.

## Other things you can open

- **Rules:** look up any keyword (if your GM allows it). Words in the log and on Pages link to the rules too: tap one for a quick look. Status effect names (Burn, Bleed…) always do.
- **Call:** joins your group's voice or video call, when your GM has added its link.
- **Messages:** private messages with your GM.
- **Ask:** send your GM a quick question ("Can I clash the second die?"). Their answer shows there, and pops up when it arrives.
- **Popups** from your GM show on top until you close them. Some ask for a Story Roll.

Tap **Why?** on a log line to see what changed a die's Power or a hit's damage, effect by effect.

**Plan ahead:** while it's someone else's turn, pick your next Page and its target. When your turn comes, your phone shows your plan and **Use it** sends it in one tap.

**Roll your own dice:** turn on *I roll my own dice* in Account settings, and your phone asks what your real dice rolled before a Story Roll and when you use a Page. Speed dice and any extra dice (Advantage, a reroll) are still rolled by the app, and the log marks each roll made by hand.

**Pings:** hold a spot on the map (or Alt-click it) to ping it for everyone for a few seconds.

**Chat:** talk to the whole table. It sits above the log, and the button counts new lines. **React** floats an emote over your character on every screen; anyone who'd rather not see them turns off *Show emotes* in Account settings.

**Character file:** your sheet's More menu downloads your character as a file, pictures and all, and loads one into any game. Your GM still sets your Rank, and parts they approve wait for them.

When one of your effects lets you choose (heal, or mark the enemy…), your phone asks. Pick before the turn ends, or the marked choice happens.

Opening panels never loses what you had selected.`,
  },
  {
    id: "your-first-combat",
    group: "players",
    title: "Your first combat",
    blurb: "Speed, slotting Pages, Clashes and ending your turn.",
    body: `## Turn order

When the GM starts combat, everyone rolls **Speed** (1d6 + Justice). Turns go from highest to lowest. On a tie, players go before enemies.

## On your turn

Your turn runs through phases on its own. You only have to act in the third one.

1. **Resolve Slotted Pages:** the Pages you slotted last turn play out now.
2. **Upkeep:** you draw 1 Page and gain 1 Light.
3. **Combat Actions:** your move (below).
4. **Endstep**, then the next character goes.

In **Combat Actions** you can:

- **Move:** tap your token on the board (or phone), then a lit tile.
- **Play a Page:** pick a Page from your hand. Targets in range light up. Tap one to pay the Light and **slot** the Page on your Speed Die.
- **End turn** when you're done. It asks first if you still have a free die and a Page you can afford.

## Clashes

If someone slots a Page against your Speed Die (or you against theirs), the two Pages **Clash**: dice are compared top to bottom, and the higher roll wins each pair. Winning a Clash gives +1 Sanity; losing costs 1. A Page that would hit someone else is **redirected** into the Clash instead.

The board shows each pair of dice rolling, and the log keeps every number.

## When things go wrong

- **Health 0:** Knocked Out. You skip your turns.
- **Stagger 0:** Staggered. Your slotted Pages are lost and you take double damage, until you recover.
- **Sanity at its minimum:** Panic. A d4 picks a penalty until you recover. An ally can try to calm you on their turn.

If anything about a Page is unclear, tap its keywords to open the rules.`,
  },
  {
    id: "story-rolls",
    group: "players",
    title: "Story Rolls",
    blurb: "Rolling for anything that isn't a fight.",
    body: `Outside combat, uncertain actions are settled with a **Story Roll**: 1d20 + one of your Stats. The GM usually tells you which Stat, and how high you need.

- **Roll from your phone:** press **Story roll** and pick the Stat. The result goes in the table log and the die plays on the board. (Your GM can turn this button off and ask for rolls by popup instead.)
- **Advantage and Disadvantage:** roll twice and keep the higher (or lower) result.
- **Contested rolls:** you and someone else both roll; the higher result wins. Against a stronger Rank you take a penalty equal to the difference in Rank, and against a weaker one you get that as a bonus (a Rank 9 rolling against Rank 7 takes −2). The GM rolls one from a character's popup on the map with **Contest…**: it rolls both sides and applies the Rank difference. A tie is the GM's call.
- **Assist:** a friend helping you adds to your roll.

The [[The ruleset]] has the details under Act 7.`,
  },

  // ---------------------------------------------------------------- For GMs
  {
    id: "create-a-game",
    group: "gms",
    title: "Create a game and invite players",
    blurb: "Make a game, name it, and send out the invite.",
    body: `1. On the front page, press the **New Game** tile under your games and pick **Create a game**. Name it, and add a description and an image if you like.
2. Press **Next: settings** to pick a preset or set each switch, then **Create game**. You're its GM, and everything can change later in **Game settings**.
3. Send your players the **invite code** or link it shows you (both stay in Game settings). Once they join, they show in the **Players** list on the game page, with how far along each character is.

## Settings worth a look before the first session

- **Approve player edits:** players' sheet changes, and the items, effects and Proficiencies they make, wait for your approval.
- **Read the Campaign library:** whether players can read the entries you share.
- **Presets** set many switches at once: GM-led, Standard or Open table for players, and As before or Latest ruleset for combat.

New settings start off, so a game behaves the same until you change it. Next: [[Prepare a session]].`,
  },
  {
    id: "prepare-a-session",
    group: "gms",
    title: "Prepare a session",
    blurb: "Maps, characters, items, effects and notes, before anyone sits down.",
    body: `Everything here is on the game page. Nothing reaches players until you show it to them.

## Maps

**Map editor** builds maps in three layers: a **background** image, **assets** (props you drag, resize and rotate), and **tokens**. Drop **pins** with notes players can read. Anything can be **hidden** from players, and **fog of war** covers areas until the party explores them. A game can have many maps; players stay on the current one until you move them. The **stamp brush** paints copies of your assets (rubble, crates, trees) along a drag. From the Maps menu you can **import a .dd2vtt or .uvtt** map from Dungeondraft and other map makers, or **generate a dungeon** of rooms and corridors in a few clicks. Both bring their walls and doors with them, for Line of sight.

**At the table.** In the Fog menu, **New area** names a box (a room) so you can reveal or hide it in one click later, and **Difficult** and **Hazard** mark terrain: difficult terrain costs 2 Movement a tile in combat, and a hazard deals its damage to a player's character that ends a move in it. Pick a pin or asset and open **Effects** to loop a VFX from your VFX library on it, play a sound near it (louder as characters get closer, on screens that play the game's sound) or give it a light. With **Lighting** on in Game settings, mark a map **Dark** in Map settings: players see only what lights reach and the tiles around their characters; pick a character to give them a light they carry. With **Remember explored areas** on (and Line of sight), what the party has seen stays on their screens, dimmed, without the tokens in it.

**Generating a dungeon.** Pick a **layout**: rooms and corridors, a cave, or a building of rooms side by side. For rooms, mix in round and cross-shaped rooms, make corridors wind and add dead ends. With rooms or a building, click rooms in the preview to **keep** them when you roll again. The preview shows the props, room pins, caches and traps the map will get, and with more than one floor, its arrows step through each floor so you can roll any of them again on its own. Choose where each prop goes (against a wall, in a corner, in the middle). Under **Stock the rooms**, name kinds of room and give each a random table from your library: each room gets a hidden pin with what was rolled, and any loot becomes a hidden cache to search. You can add **secret doors**, **traps** in the corridors, an **entrance** where the party arrives, an **encounter** waiting in the furthest room, a **dungeon key** document, and up to 4 **floors** in a folder with stairs pins between them. For the look, pick stone, wood, cave, marble, dirt or blueprint (or up to 4 floor pictures of your own, mixed), give a kind of room its own floor, raise **Detail** for rubble, stains, moss and cobwebs, smooth a cave's walls, and choose a smaller picture size to save storage. The **starter pack** of free props is in the generator and at the bottom of the asset library. Everything generated remembers how it was made: **Remake this dungeon…** in the map's Map settings opens the generator again and keeps what you added by hand.

**Building maps.** In the walls tools, **Room** draws four walls in two clicks, and **Trace walls from a picture** finds the walls in a map image (tick "The floor is the dark part" for a dark-floored picture). Shift-click assets and pins to pick several: **Align** lines them up or spreads them out, Ctrl+C and Ctrl+V copy them (to another map too) and Delete removes them all. Tick **Paint whole tiles** in the stamp brush to lay one square per tile for floors, roads or water. In Map settings, **Export .uvtt** saves the map with its walls and doors for other virtual tabletops, and **Print** prints it or saves it as a PDF, whole or as players see it. In the dungeon generator, **Presets** saves its settings on this device, **Copy code** shares them, and any generated map in your game (one from the Workshop too) can be loaded as a preset.

**Secrets and things to use.** Draw a **secret door** (players see a wall until it's found), or pick a wall with the walls' **Change** tool to lock a door to a key item, give a secret door an Insight total that notices it, or make any wall breakable. Pick an asset or pin and choose under **Use** what players can do with it: **search** it (a Story Roll finds a note, an item, Ahn, or hidden things and secret doors nearby), **read** a handout, a **trap** that goes off when a player's character steps on it, a **lever** that opens linked doors, or a **portal** to another spot, or an **exit** to another map (it takes the whole party there; the Maps menu's **World map** shows how your maps link). Hidden things can have a notice total too. On the GM screen, **Secrets** lists them all with buttons to set them off, reveal, lock, unlock and damage them, and tells you when a character comes near something they might notice, with a button to roll their Insight. With **Players use things on the map** on in Game settings, players do this themselves from their phone when their character stands beside it.

## Characters

**Starting kits:** open any character sheet and press **Starting kits** to save its build as a kit for new players (up to 12). Players see them only on **Create your character**, and choosing one goes through your edit approvals like any other change.

**Character editor** is where enemies, allies and everyone else in the story live. Each has a portrait, Rank, Stats, Weapons, Armor, a Combat Deck and an Inventory. **Duplicate** makes a variant, and **Reuse gear** copies Weapons and Pages from anyone in the game. On the GM screen, **Characters → Place** drops a copy on the map. **From a template** makes a ready-to-adjust enemy for any Rank (Brute, Duelist, Tank, Marksman or Support), and **Make a token** turns any picture into a round, framed token for its portrait. **Token looks** gives a character other pictures; switch a placed token's look from its popup on the map.

**Boss phases:** in a character's profile, **Boss phases** adds up to four phases. Each starts once, in order, when its condition is met (Health at or below a share, a round, an ally going down, or when you press it) and can swap the Combat Deck, give and take Passives, recover Stagger and Health, give statuses, play a VFX and say a line in the log. Copies you place carry them; players never see them coming. The token's popup shows the phase it's in and **Start now** for the next.

**Equipment library** lists every Weapon and Armor in the game: the library's own and those on your characters and your players'. Pick one to edit it right there (changes to a character's save to their sheet), **Copy to the library** to keep a copy, or **Give a copy to…** a character. **Import…** adds Weapons and Armor from an equipment file or any .solp package (from the Workshop too), and **Export shown** downloads what's listed. Its **Pages** tab keeps Combat Pages to copy onto any character, **Art for every Page** lists every Page still missing art, and **Import from a spreadsheet** adds characters, items or Pages from a CSV or pasted rows.

## Items and effects

- **Item library:** every item players can own: Usable items (Pages for the Auxiliary Deck), plain Items, Ammo and Trinkets. Items and Trinkets can carry automated effects with no dice: a medkit heals whoever uses it, Ammo adds its effect to the shot.
- **Effect library:** Status effects (Burn, Bleed, Poise and others are built in), Passives, Proficiencies and Dice effects. Build automated ones from menus (no code), and **Try it** against a Dummy.
- **Crafting extras:** the **Recipe book** chip on the Item library lists every Schematic, who holds it, and **Give Schematic**. An Item can be a **fragment** of a Schematic ("Torn plans"): a player with enough of them combines them from their phone. A player's Schematic shows which party members carry a missing material, with **Ask** to request it in the log.
- **Party stash** (Game setting, off): one shared inventory on the table. Players put items in and take them out from the Crafting panel on their phone, right away, and the log says who did what.
- **Let them choose:** an action that offers 2 or 3 choices (heal, or give the target Burn…). The character's player picks on their phone, or you pick from **Needs you**. Combat doesn't wait: if nobody picks before the turn ends, the marked choice happens.
- **Set bonuses:** name a set on Weapons, Armor and Trinkets, then give a Passive the check **Pieces of a set I wear**. Worn gear and the Trinket in the Trinket Slot count.
- **Proficiency paths and ranks:** a Proficiency can belong to a path (the tree filters by path) and open at a Rank. One whose highest rank is set past I can go up to Rank II or III, each rank a pick, and its rules count the rank as stacks.
- **VFX editor:** looks for statuses, Pages and Dice effects, built from layers. Two layers play on the map itself: **Travel** flies from the one using a Page or Dice effect to the one it's used on (a bolt, beam, slash wave, lobbed shot or chain lightning, with a burst where it lands), and **Strike** puts a big slash, cross slash, claw marks, impact, shockwave or pillar of light over a character, bigger than the token. Add **Dim the map** to a big move. Ready-made looks include Big slash, Ground slam, Fire bolt, Arrow and Chain lightning.

## Notes and lore

The **Campaign library** keeps documents, images, PDFs and audio in folders. Each entry is yours alone until you share it. Link entries with \`[[Entry name]]\`, and keep **People**, **Factions**, **Random tables** and **Encounters** there too.

## Sharing with other GMs

**Export and import** moves maps, characters, encounters and more between your games, or into a .solp file. The **Workshop** is where GMs share what they've made with everyone.

- **Fork** a listing to publish your own version of it. Add it to your game, change it, then publish from Export and import. Your listing says "Forked from…" and credits the original. Creators can turn forks off on their listing.
- **Collections** bundle up to 30 listings, yours or anyone's, into one page with each creator's credit. Open a listing and use **Add to a collection**; a collection's page has **Add all to a game**.`,
  },
  {
    id: "run-the-table",
    group: "gms",
    title: "Run the table",
    blurb: "The GM screen: hosting, the board, popups, scenes and music.",
    body: `Press **Run the game** on the game page. **Your browser tab is the game server**: every phone and the board connect straight to it. Keep the tab open all session. If it closes, everyone sees *Waiting for the GM* and reconnects when you open it again.

## The screen

The map is in the middle. The toolbar holds everything else:

- **Needs you:** everything waiting on you in one list, oldest first: players' questions, crafting requests, item trades, sheet changes and characters near something hidden. Each has its own buttons.
- **Maps:** switch which map the party is on, or open one in the editor.
- **Characters:** place enemies and allies on the map.
- **Fog of war:** hide and reveal areas by dragging across tiles.
- **Popups for players:** send text, an image or a Story Roll prompt to everyone or to chosen players.
- **Campaign library:** read any entry and **Show to players**.
- **Scenes**, **Music and soundboard**, **Clocks and calendar** and **Quests** set the mood and track the story.
- **Messages:** private messages with each player.
- **Rest** and **End the session** when it's time.

Shift-click tokens on the map to pick several, then deal damage, heal, give a status, hide or remove them all at once. One Undo takes it back.

Hold a spot on the map, or Alt-click it, to ping it on every screen. Players can ping from their phone's map and the board too. When a combat round ends, a card sums it up (damage dealt and taken, who's Staggered or close to it); turn it off in Account settings, *Round summary*.

The session chat sits above the log: everyone at the table reads it, and **Clear** empties it. A token's popup has a lock (no one moves it until you unlock it) and emotes to float over it. In the map editor, tick *Above tokens (roof)* on an asset for roofs, treetops and bridges: it's drawn over the tokens and turns see-through while one stands under it. **Session zero** in Game settings asks players a few questions before you play; only GMs read their answers.

Click any token to edit its Health, Stagger, Sanity, Light and Effects, or open its Pages and deck.

## The board

Anyone in the game can open **the board** on a TV or tablet: the shared map, without anything you've hidden. Log in there as yourself.

## More GM screens and co-GMs

Open the GM screen on a second tab or device and it asks: **Join the table** runs it from there too, with both screens live and one shared **Undo**. **Move hosting here** makes the new screen the server instead. End the session from the hosting screen.

In **Game settings**, **Make co-GM** lets a player run the game with you: they open the GM screen, edit maps, characters and the library, and change settings. Only you, the owner, choose GMs, hand the game over or delete it. A co-GM can **Step down to player** from the game page. **Hand over** makes someone else the owner and you a player; everything GMs made stays with the game.

Next: [[Run combat]].`,
  },
  {
    id: "run-combat",
    group: "gms",
    title: "Run combat",
    blurb: "Start a fight, play the enemies' turns, and end it.",
    body: `1. Press **Start combat**, tick who's in the fight, and **Roll Speed and start**.
2. Turns run in Speed order. Phases pass on their own; players act from their phones on their turns.
3. **Enemy turns are yours.** Their hands show on the GM screen: pick a Page and a target, just like a player would. Press **Next turn** when they're done. When you slot a Page against one, the clash preview shows each die's **chance to win**.
   - **Enemy autopilot** (Game setting, off by default): the turn popup suggests a whole turn, step by step, from the character's **Autopilot behaviour** (on its sheet: Balanced, Aggressive, Guardian and more), its Pages, Light, Passives and effects. Press **Do it**, **Change** the Page, target or how it lands, try the **Next idea**, or **Skip**. Nothing plays without your click, and it never looks at players' hands.
   - Click a player's token in combat to see **their hand**.
4. You can always step in: move any token, change any number, add or remove combatants, re-roll Speed, or swap tied neighbours with **↑** and **↓**.
5. **End combat** when the fight is over. Rewards (Ahn and items) can go straight to the party.

## Things players will ask about

- **Ranged Pages and cover:** tap a Ranged Page's arrow to give its target Partial or Full Cover.
- **Ammo:** with the Game setting on, slotting a Ranged Page asks which Ammo to load; it's spent when the Page fires.
- **Status effects:** give them from a token's panel (**Give an automated effect**) and set the stacks.

**Prepared encounters** in the Campaign library let you set up a fight ahead of time and place it in one click.`,
  },
  {
    id: "between-sessions",
    group: "gms",
    title: "Between sessions",
    blurb: "Scheduling, recaps, rewards and keeping the campaign organised.",
    body: `- **Schedule the next session** from the game page. It shows on everyone's front page, so nobody has to ask when you're playing next.
- **End the session** from the GM screen to write a recap. Recaps go in the Campaign library and can be shared with players.
- **Level characters up** by changing their Rank on their sheet (only the GM can).
- **Check pending changes.** When players edit locked parts of their sheet, the game page shows *Changes to approve*.
- **Tidy the library:** move entries into folders, share handouts, and add new People and Factions the party met.
- **Post to Discord** (Game settings, off until you connect it). In Discord, open the channel's settings, then Integrations, Webhooks, and copy a webhook's URL. Paste it under **Discord** in Game settings and pick what posts: game starting, availability polls, session recaps, combat summaries, and quest and clue reveals. Any GM of the game can connect or disconnect it. Nobody can read the URL back, so a leaked one can be replaced by deleting it in Discord and pasting a new one. Whatever posts can be read by anyone in that channel. Private messages, your notes and hidden things never post, and players can keep their character out.`,
  },

  // ---------------------------------------------------------------- Rules
  {
    id: RULES_TOPIC,
    group: "rules",
    title: "The ruleset",
    blurb: "Every Act of the LoR PMTTRPG rulebook, with search.",
    body: "",
  },
  {
    id: HOUSE_RULES_TOPIC,
    group: "rules",
    title: "House rules",
    blurb: "Numbers the rulebook doesn't give yet, and what SoLP uses until it does.",
    body: `The rulebook is still being written, so a few things SoLP needs aren't in it yet. Until they are, SoLP uses the stand-ins below and marks them **House rule** where they show up. Your GM has the final word at the table.

${HOUSE_RULES.map((r) => `- **${r.title}.** ${r.text}`).join("\n")}`,
  },

  // ---------------------------------------------------------------- Questions and fixes
  {
    id: "waiting-for-gm",
    group: "faq",
    title: "“Waiting for the GM” or “Reconnecting…”",
    blurb: "What it means when a phone or the board can't reach the table.",
    body: `The GM's **Run the game** tab hosts the table. If it's closed, asleep or offline, phones and the board wait for it.

- **GM:** make sure the GM screen is open, and keep the laptop awake and plugged in. Opening the GM screen on another device moves hosting there.
- **Everyone:** reload the page. Phones reconnect on their own when the GM's tab comes back.

## Stuck on Reconnecting forever?

Some networks (many phone carriers, strict school or office Wi-Fi) block direct connections between devices. When the site has a relay set up, SoLP sends those devices through it on its own. If a phone still can't connect, try switching it to Wi-Fi or to a different network, and tell the site's owner.`,
  },
  {
    id: "confirm-email",
    group: "faq",
    title: "“Confirm your email address to upload files”",
    blurb: "Why uploads and Workshop posts need a confirmed email, and how to confirm.",
    body: `Uploading pictures, maps and PDFs, and publishing, commenting or rating in the Workshop, need a confirmed email address. It stops people making throwaway accounts to store files here. Playing, joining games and making characters never need it.

- When you sign up, SoLP emails you a link. Open it, then try the upload again.
- No email? Check your spam folder, or open **Account settings** (the gear) and press **Send the link again**.
- Already opened the link but uploads still say no? Reload the page.`,
  },
  {
    id: "devices",
    group: "faq",
    title: "Which device for what?",
    blurb: "Laptop for the GM, phones for players, any screen for the board.",
    body: `- **GM screen:** a laptop or desktop. It needs room for the map and the toolbar, and it hosts the game.
- **Player table view:** made for phones, in portrait or landscape. A tablet works too.
- **The board:** any screen everyone can see: a TV, a tablet or a second monitor.
- **Character sheets, libraries and editors:** any device, though a bigger screen makes the editors easier.

You can be logged in on several devices at once.`,
  },
  {
    id: "themes-and-settings",
    group: "faq",
    title: "Change how it looks",
    blurb: "Themes, motion and other account settings.",
    body: `Open **Account settings** (the gear at the top right). There you can:

- **Pick a theme**, from Library Hall to Daylight (a light theme). Your theme follows you to every device you log in on.
- **Motion and feedback:** turn down animations if they bother you. These follow you to every device too.
- Change your display name, or delete your account.`,
  },
  {
    id: "guided-tours",
    group: "faq",
    title: "Take a guided tour",
    blurb: "Spotlight walkthroughs of the app, for anyone, for players and for GMs.",
    body: `The **Guided tours** box at the top of Help starts a walkthrough that highlights each part of the screen in turn, with a short note on what it's for.

- **Welcome tour:** a minute-long look around: your games, the top bar, and where Help lives. It starts by itself once, right after you make an account.
- **Player walkthrough:** joining a game, making your character, and your phone at the table.
- **GM walkthrough:** creating a game, inviting players, your prep tools, and the GM screen.

The walkthroughs follow you from page to page. While one is waiting for you to open the next page, a small note in the bottom corner says where to go; press **✕** on it to end the tour. Press **✕** on any card, or Esc, to stop.

Which tours you've taken is remembered on this device only, so a tour never costs your game anything.`,
  },
  {
    id: "is-it-free",
    group: "faq",
    title: "Is it free? Who made it?",
    blurb: "About Seed of Light.",
    body: `Yes. Seed of Light (SoLP) is a free, open-source, fan-made table for the LoR PMTTRPG. It isn't affiliated with or endorsed by Project Moon.

The ruleset is written at [AshtonWooster/LoR_PMTTRPG](https://github.com/AshtonWooster/LoR_PMTTRPG), and the site's code is at [AshtonWooster/SoLP](https://github.com/AshtonWooster/SoLP).`,
  },
];

export function topicById(id: string | undefined): HelpTopic | undefined {
  return id ? HELP_TOPICS.find((t) => t.id === id) : undefined;
}

export function topicsIn(group: HelpGroup): HelpTopic[] {
  return HELP_TOPICS.filter((t) => t.group === group);
}

/** The topic a [[Title]] link names (case doesn't matter), for links between topics. */
export function topicByTitle(title: string): HelpTopic | undefined {
  const want = title.trim().toLowerCase();
  return HELP_TOPICS.find((t) => t.title.toLowerCase() === want);
}

/** The topics before and after this one, in reading order, for Previous and Next. */
export function neighbours(id: string): { prev?: HelpTopic; next?: HelpTopic } {
  const at = HELP_TOPICS.findIndex((t) => t.id === id);
  if (at < 0) return {};
  return { prev: HELP_TOPICS[at - 1], next: HELP_TOPICS[at + 1] };
}

/** Topics whose title, blurb or text has every word of the query, best (title) matches first. */
export function searchHelp(query: string): HelpTopic[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (t: HelpTopic) => {
    const title = t.title.toLowerCase();
    const all = `${title} ${t.blurb} ${t.body}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return 0;
    return words.filter((w) => title.includes(w)).length * 10 + 1;
  };
  return HELP_TOPICS.map((t) => [t, score(t)] as const)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);
}
