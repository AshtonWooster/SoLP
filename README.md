<img src="docs/brand/logo.svg" alt="SoLP" width="88" align="left" />

## SoLP: a digital table for the LoR PMTTRPG

**Open beta (0.8.0-beta).** SoLP is free, open source, and still changing. Every update opens games saved by earlier ones. [What's new](CHANGELOG.md) · [Report a problem](https://github.com/AshtonWooster/SoLP/issues/new/choose) · [Contributing](CONTRIBUTING.md) · [Run your own copy](docs/self-hosting.md)

Ruleset: https://github.com/AshtonWooster/LoR_PMTTRPG

Run the board on a big screen, the game from your laptop, and play from your phone. SoLP covers character sheets and decks, combat with clashes and automated effects, maps with fog of war, a campaign library, scenes and music, sessions and recaps, and a Workshop for sharing what you make. Add it to a phone's home screen and it opens full screen like an app.

Everyone has one kind of account. Creating a game makes you its GM; joining one with an invite code adds you to it as a player permanently, and it shows up on your front page whenever you log in.

| Screen | Who | Device | URL |
|---|---|---|---|
| Front page | Everyone | Any | `/` |
| Game page | Members | Any | `/games/:id` |
| GM controls | GM | Laptop | `/games/:id/gm` |
| Board | Anyone in the game | iPad / TV / any screen | `/games/:id/board` |
| Player view | Players | Phone | `/games/:id/play` |

The GM can override any token's Health, Stagger Resist, Light and Sanity, move any token, add or remove enemies, and keep notes only the GM sees.

**Popups for players:** from the GM screen's **Popups** menu, the GM sends a popup to every player or to the ones they pick. It can hold a title, text, an image and a Story Roll prompt (a set Stat, or the player picks), in any mix. It shows on each player's phone until they close it; a Story Roll made from it goes in the table log, and the GM's list shows who rolled what and who still has it open. **Take down** removes it from every screen. Nothing about a popup goes in the shared log or to the board, so one sent to a single player stays between them and the GM (`shared/popups.ts`).

### How it's built

**During play, the GM's browser is the game server.** When the GM opens "Run the game", that tab holds the live table. The board and every player's phone connect straight to it over WebRTC (the peer-to-peer tech video calls use), which works across the internet, not just on the same Wi-Fi. Moving tokens, changing health and adding enemies go device-to-device, with no Cloud Function call and no database write per action.

Firebase handles everything around that:

| Piece | Firebase product | Where |
|---|---|---|
| Website | Hosting | `src/` (React + Vite) |
| Accounts | Authentication (email/password) | `src/screens/Auth.tsx` |
| Games list, saved tables | Firestore | `shared/types.ts` lists the layout |
| Helping devices find the GM | Firestore (a few writes per connection) | `src/net/` |
| Creating, joining and deleting games; deleting accounts | Cloud Functions (never during play) | `functions/src/index.ts` |
| Game rules | Run in the GM's browser | `shared/engine.ts` |
| Who can read what | Security rules | `firestore.rules`, `storage.rules` |
| Uploaded maps and art | Cloud Storage | `storage.rules` |
| Connection relay for strict networks | Cloudflare Realtime TURN (optional) | `functions/src/turn.ts` |

The GM tab saves the table to Firestore a few seconds after changes and when it closes, so the next session picks up where you left off. Players can't change anything themselves: their actions go to the GM's tab, which checks them against the rules first.

Keep the GM screen open during play. If it closes, phones and the board show "Waiting for the GM" and reconnect automatically when it's opened again. Opening the GM screen on another device moves hosting there.

### Characters

Each player makes one character per game from the game page ("Create my character"), covering the steps in Act 5 of the ruleset. The **Character** tab is a stepped creator: a short intro on making a character, then pages you can move between with **Back**/**Next** or the step bar (each step shows ✓ once it's done):

1. **Fixer License**: an ID card where you tap the photo to upload a portrait and fill in name, occupation, age, height, birthplace, residence and appearance. It shows your Rank (Grade), which only the GM can change.
2. **Stats**: spend Primary and Secondary points, with live Health, Stagger, Sanity, Light and Speed.
3. **Personality**: personality and relationships.
4. **Summary**: everything on one page, plus a "still to do" list where each item links to the step or tab that fixes it.

A new character opens on the intro; coming back later opens the Summary. **Augment & Proficiencies**, **Equipment & Decks** and **Inventory** each have their own tab. Edits save automatically. Party members can view each other's sheets; only the owner and the GM can edit, only the GM can change Rank, and the GM can lock parts of every sheet in Game settings. At the table, a player's token takes its name and max Health, Stagger Resist, Sanity and Light from their character, and follows edits live.

The ruleset's tables aren't written yet, so the numbers they'd provide (points per Rank, base Resources, max Passive Costs, base Movement) are **placeholders in `shared/ruleset.ts`**. Fill them in there and the whole app follows. Stand-ins for what the rulebook doesn't say yet (the unnamed Secondary Stats, Mass Attack and Instant range) show a **House rule** chip or are listed in Help (`HOUSE_RULES`).

### Inventory and decks

**Weapons and Armor** are on the **Equipment & Decks** tab, laid out like the Inventory: the Combat Deck as a slim list on the left (copies, name, dice and cost; hover a row for its card), with the Auxiliary Deck and Trinket below it. On the right is the equipment editor, where − and + under each Page set its copies in the deck. The editor works like a card editor: the selected Page sits on the left as a Library of Ruina-style card you type on directly (cost, name, type, each die's type, range and effect, the Page effect); tap its art to upload an image. On the right, each weapon and armor shows its Passives and its Pages as small cards: tap one to edit it, or **+** to add a Page. The big **+** at the bottom adds a blank weapon or armor, which opens on the left as its own card: name, its own **Rank** (which sets its max Passive Cost; the Max Costs table is a placeholder in `shared/ruleset.ts` until the ruleset fills it in), hands or resistances, description, and Passives added one at a time (name, cost, description). Negative Passives can add up to the same max. Tap a weapon or armor on the right to edit it again. To reuse a Page, drag it onto another weapon or armor (or, on a phone, open it and pick **Copy this Page to**); the copy is independent of the original. Armor resistances show like Library of Ruina's: a red shield per damage type for damage and a yellow one for Stagger, each with its multiplier and its word (Fatal, Weak, Normal, Endured, Ineffective, Immune). A die's range (e.g. 2-7) sets its size and Base Power (1d6+1). E.G.O. Pages, Tools and enemy Pages use the same card editor.

The character sheet has **Inventory** and **Decks** tabs (Acts 6 and 7):

- **Inventory:** the character's **Ahn** (money) at the top, then 9 Slots (the GM can change the count). Each holds one item, or a stack of one stacking item up to its max. The **Trinket Slot** holds one Trinket, which is always active while equipped. Players fill it from the GM's item library on the Inventory tab: their items as a slim list on the left (hover one for its full card) and the GM's items on the right (click to add).
- **Combat Deck:** 12 Pages built from your Equipment: any number of copies of Basic Pages, one of each Special Page.
- **Auxiliary Deck:** built automatically from your Inventory's Tools (one copy per item in a stack). The equipped Trinket isn't a card; it's always on.

Players can edit decks any time outside combat; during combat they're locked (also enforced in the security rules). The GM can see and edit every player's inventory and decks, from the game page or the token panel on the GM screen. The phone links to the deck editor while you're out of combat.

### Combat

From the GM screen, **Start combat**, tick who's in the fight, and **Roll Speed and start**. Everyone rolls 1d6 + Justice and acts from highest to lowest (Act 8). On a tie, players go before enemies; the GM can swap neighbours with ↑/↓ to settle any other tie.

At the start of each turn the active character gets Movement Points (3 + Justice; the base is a placeholder in `shared/ruleset.ts`) and Upkeep restores 1 Light. On a player's turn their token glows on the board: they tap it, reachable tiles light up, and they tap one to move. They end their turn from the board or their phone. Players can only move on their own turn during combat. Outside combat, anyone can tap their own token on the board and then a tile to move it.

The GM can move and edit anything at any time, press **Next turn** (e.g. after an enemy's turn), add or remove combatants, re-roll Speed, and **End combat**. Enemies' Justice is set in the GM's token panel; players' comes from their character sheet.

**Turn phases** follow Act 8 exactly and pass on their own when nothing is needed from the player: **Resolve Slotted Pages** → **Upkeep** (draw 1 Page, +1 Light; Counter Dice expire) → **Combat Actions** (waits for the player) → **Endstep** → next character. The phase logic is in `shared/combat.ts` (`runPhases`), ready for Effects and Passives to hook into later.

**Pages in combat** (Act 3):
- Players start combat with 3 Pages from their shuffled Combat Deck and draw 1 each Upkeep; an empty deck reshuffles the discard pile. The Auxiliary Deck is available from the start; a used Auxiliary Page is gone until combat ends. Hands are visible to the party; draw piles are hidden.
- On your turn, pick a Page on your phone; valid targets (within Weapon Range) light up on the board. Tap one on the board or phone to pay its Light and slot it on a Speed Die. It resolves at the start of your next turn.
- **E.G.O. Pages** are made on the character sheet (Decks tab). They aren't in the Combat Deck: each one can be used once per combat from the phone's E.G.O. category.
- Slotting against a Speed Die that already holds a Page starts a **Clash**, shown as one orange arrow with a head at each end. If that Page was aimed at someone else, it's **redirected** to whoever clashed with it. Dice clash top to bottom: higher Final Power wins, ties are Draws, Clash Win/Lose give ±1 Sanity. Block and Evade, Recycling, Melee vs Ranged, leftover dice, and Counter Dice all work as written. **Mass Attacks** (Summation and Individual) and **Instant** Pages are in too.
- Offensive dice deal damage × the target's Type Resistance, and the same amount × their Stagger Resistance as Stagger damage. Armor has both sets; the GM sets enemies'. Health 0 = Knocked Out (turns skipped), Sanity at its minimum = Panic. Panicking rolls a d4: 1, every die rolls its Min (Story Rolls too); 2, no drawing Pages; 3, no gaining Light; 4, no Auxiliary Pages. Sanity stays at its minimum until they recover after their third Upkeep, back at 0 Sanity. An ally can also use **Panic recovery** on their turn (from Cycle characters on their phone): a Prudence Story Roll, and on 10 or more the Panicking character recovers right away. Once a turn; each failed attempt on that character adds +1 to the next one, until they recover. Stagger 0 = **Staggered**: the character's slotted Pages and Counter Dice are discarded, they can't act, and all their Resistances (damage and Stagger) are 2x. They recover at the second Upkeep they pass while Staggered, with full Stagger Resist, and act that turn. Staggered during their own Resolve step, that turn's Upkeep counts as the first. (Not in the ruleset yet: the 2 Upkeeps and 2x are in `shared/ruleset.ts`.) A character targeted by an enemy's non-Mass Page can't move.
- Enemies have decks too: they draw 3 to start and 1 each Upkeep, and the GM plays their hand from the GM screen. Enemy hands are hidden from players.
- **Ranged Pages:** each Weapon has a **Melee range** and a **Ranged range** (set on its card in the equipment editor), since a ranged weapon can carry Melee Pages too; each Page reaches the range for its type. A winning Melee die against a Ranged Page is recycled to the bottom of its Page, and if the Ranged user is outside the Melee Page's range when the Ranged Page runs out, the Melee Page's leftover dice become Counter Dice instead of hitting. The GM taps a Ranged Page's arrow to mark its target in **Partial Cover** (its dice get Final Power -2, never below 1) or **Full Cover** (its owner fires it right away, or holds fire: the Page is Negated, its Defensive Dice become Counter Dice and its Counter Dice stay; unanswered, it holds fire when it would resolve). With the Game setting **Ranged Pages use Ammo** on, slotting a player's Ranged Page asks which Ammo from their inventory to load (the GM marks Items as Ammo in the item library). One is spent when the Page resolves, so a Page that never fires (held fire, its owner Staggered) spends none, and Ammo already loaded can't be loaded into a second Page. Ammo with automated effects adds them to each Offensive die of the shot. On the board, players pick a Ranged Page's target on their phone, where the Ammo prompt is. With no Ammo, the Page is used as a Melee Page (reaching its weapon's Melee range) and every die rolls with disadvantage.
- Placeholders (not in the ruleset yet) are in `shared/ruleset.ts`: 1 Speed Die each, default Weapon Range (Melee 1, Ranged 6, Mass 3).

Anyone in the game can open the board, not just the GM.

When Pages resolve, the board and the GM's map animate it above the characters: the Page names appear, each pair of dice rolls, shows its Final Power, and the winner grows while the loser shatters (Draws grey out), then the next pair. One-Sided hits show the die and an impact on the target. The full detail stays in the log. Health, Stagger and Sanity change on the board, GM map and phones when each die's result plays, not before (the log shows results straight away). Tokens slide to their new tile when they move.

### The player screen

The phone shows one screen with three parts, so players never have to leave it during combat:

- **Top:** portrait, name, and Health (red), Stagger (yellow), Sanity (blue) and Light (orange). Buttons for **Speed dice** (pick which die the next Page goes on), **End turn** (asks first if a die is still free and a Page is affordable), and **Story roll**. **Cycle characters** shows anyone else's Speed Dice, the Page on each, its targets and the Page answering it. **Effects** lists your Effects: count, name, description and duration.
- **Middle:** a carousel (‹ ›) of Inventory · Stats, Weapons · Armor, Augments · Proficiencies. Tapping one opens it in place; ✕ goes back. Stats have **+** buttons while points are left. Items can be used from Inventory.
- **Bottom:** the Pages in your hand, switched between **Combat**, **E.G.O.** and **Auxiliary** (each keeps its own selection). Tapping a Page enlarges it, Library of Ruina style: the card (cost, type, name, art, dice) on the left and each die's Power range and effects on the right. **Select this Page** picks it. A strip shows the die, Page, target and whether that's valid. Once a die, a target and a Page are chosen, the Page is placed. Mass Attacks take several targets, then **Use**.

Opening panels and popups never clears the selection, ends the turn or changes the category.

**Story Rolls** roll 1d20 + a Stat and post the result to the table log (the d20 is a placeholder in `shared/ruleset.ts`; enemies roll with Justice). Every Story Roll plays its die above the character on the board, the GM's map and the roller's phone. The GM can turn off **Players can make Story Rolls** in Game settings: then the Story roll button is gone and players roll only when a GM popup asks.

**Dice effects:** each die on a Page can have its own effect text (e.g. "On Hit: Inflict 1 Fragile next Scene"), shown next to it when the Page is enlarged. Effects are text for now; they don't trigger automatically.

**Portraits and Page art:** players upload a portrait on their sheet (the photo on the Fixer License) and 4:3 landscape art on each Page. The GM uploads enemy portraits and Page art in the templates. Images are under 5 MB and stored in Firebase Storage. Portraits show on tokens.

**Effects** are set by the GM in the token panel on the GM screen (name, count, description, duration) for now; they're shown to players but don't trigger anything automatically yet.

### Maps

The GM screen has two tabs: **Table** (running the game) and **Map editor**. The game page's **Map editor** button opens the second one directly. Maps are like Roll20 pages or Foundry scenes, and each is built in three layers:

1. **Background** (bottom): one image stretched over the whole map.
2. **Assets** (middle): any number of images (furniture, rubble, props). Drag to move, drag a corner to resize (Shift keeps the shape), and rotate, lock, duplicate or reorder them (to front, forward, backward, to back) from the panel on the right.
3. **Tokens** (top): every player character and every other character. Drag to move; they always land on a tile.

**Pins and notes** sit above the tokens: drop one with the 📍 tool, give it a label, a note and a color. Players read a pin's note by tapping it on the board.

The map's size is set in tiles (width × height, 4–60 each way). **Snap to grid** puts assets on whole tiles; turn it off (or hold Alt while dragging) to place and size them freely. Grid lines can be turned off per map. Other editor tools: undo and redo (Ctrl+Z, Ctrl+Shift+Z), zoom (Ctrl+scroll), arrow keys to nudge, Delete, Ctrl+D to duplicate, per-layer show and lock while editing, **View as players**, and **Images in this game** to reuse an image with one click.

**Hidden from players:** the background, any asset, pin or non-player token can be hidden. The GM sees hidden things faded; players' phones and the board never receive them (the board hides them even when it's logged in as the GM, since it's a shared screen). A hidden token is revealed when it joins combat, and characters in the turn order can't be hidden. Players' own characters are always shown.

**Fog of war:** **Hide area** and **Reveal area** appear above the map on the Table tab and in the Map editor. Drag across tiles to hide or reveal them; later boxes draw over earlier ones. **Hide all** covers the whole map (then reveal rooms as the party explores) and **Reveal all** clears it. Each map keeps its own fog and starts fully revealed. The GM sees fogged tiles hatched and tinted; the board and phones get a solid cover, and never receive the tokens, pins or assets under it (an asset partly in the open is sent and covered; the background picture is one image, so hide it if it gives too much away). Players' own characters and anyone in the turn order always show. The rules are in `shared/fog.ts`.

**Zoom and pan:** on the board and the GM's Table tab, scroll on the map to zoom in where the pointer is, and hold the middle mouse button to drag it around. The buttons above the map zoom in and out, turn on **Pan** (drag with the left button or one finger, handy on a trackpad; Esc turns it off) and **Reset view** to show the whole map again. On a touch screen, pinch to zoom, and once zoomed in drag with one finger. Each screen keeps its own view; zooming doesn't change anyone else's. The math is in `src/components/zoom.ts`.

**Getting a map ready while the game runs:** the players stay on the map that's on the table until the GM moves them. In the Map editor the GM can open any map, edit it with the same tools, place characters on it (shown or hidden), and drag the faded player tokens to where the party will arrive. Nothing about that map reaches players, and none of it goes in the shared log. Clicking a map in either tab opens a **preview** (with "the way players will see it") and **Move players here**, **Open in map editor**, **Duplicate** (copies the look, not the tokens) and **Delete**.

Player characters come along when the map changes, keeping their Health, Light, Effects and everything else. Each map remembers where they stood, so switching back puts them where they were (the first visit lines them up at the top-left, unless the GM placed them). Enemies and other tokens stay on the map they were placed on, with their own Health and decks, until the GM switches back. Maps can't be switched during combat. Players only receive the current map; the others (and the enemies waiting on them) stay with the GM. Boards saved before the editor existed open as they were, as the game's first map.

### Character editor

On the game page, **Character editor** (GM only) is where the GM builds enemies, allies and anyone else in the story. On the left, each character shows as a card with its portrait, name, side (Enemy, Ally or Neutral), Rank and Health; click one to open its editor, which has these tabs:

- **Profile:** portrait, name, side, token color, Rank and GM notes; Primary and Secondary Stats set freely (no point budget); and Health, Stagger Resist, Sanity and Light, worked out from Rank and Stats like a player's. Type over any of them to override it (**Reset** goes back to the calculated number). Damage and Stagger resistances come from the Armor unless overridden.
- **Augment & Proficiencies:** the same Augment editor players use, the character's Proficiencies (picked from the effect library, with no count limit), and a **Reuse gear** library of every Augment already built in the game.
- **Weapons & Armor:** the same equipment editor players use, plus a **Reuse gear** library of every Weapon and Armor already built in the game, on the GM's characters or the players'. Picking one copies it onto the character (so editing the copy leaves the original alone).
- **Combat Deck:** a list of the Pages in it (no size limit), and every Page the character has (from its Weapons and Armor, and its own) with − and + under it to set copies, the character's own Pages (tap to edit, **+** for a new one), and a **Reuse Pages** library of every Page in the game.
- **Inventory:** the character's Ahn and Inventory, filled from the item library.

**Export** saves one character to a JSON file and **Export all** saves every one; **Import** adds the characters in such a file (gear, decks and inventory included), and the GM can copy all characters from another game they run. **Duplicate** makes a copy to tweak.

On the GM screen, **Characters → Place** puts a copy on the map: enemies start on the right, allies and neutral characters on the left. Each copy is its own token ("Thug", "Thug 2", ...) with its own Health, deck and so on; removing the token removes only that copy. Editing a placed copy (token panel → Pages and deck) doesn't change the character. The GM runs every non-player token's turn from the GM screen. Allies count as the party's side (an ally targeting a player doesn't pin them in place); neutral characters oppose everyone. Enemy templates made before the editor existed open with their old Health and resistances kept as overrides.

### Item library

On the game page, **Item library** (GM only) is where the GM makes every item in the game; players can't create their own. Items are cards, edited in place like Pages:

- **Usable:** a Page with a Light cost, type and dice. It goes in the Auxiliary Deck in combat, and can be **Consumable** with a number of uses (players can also tap **Use** outside combat).
- **Item:** a Material, Ammo or story piece, with a description. Tick **Usable** (and optionally **Consumable**) for something players use from their inventory, like a medkit. Up to 3 **automated effects** (Dice effects from the effect library, no dice needed on the item): when a player uses the item from their phone, the effects' "When this die's Page is used" rules run on their character (a medkit's "Recover 10 Health (I)" heals them); on **Ammo**, they ride on each Offensive die of the Ranged Page it's fired with (Burn on hit, extra damage...). In combat, items are used during your own Combat Actions.
- **Trinket:** a description and up to 3 automated Passives; active only in the Trinket Slot.

Every item has one description box. A Usable item saved with a separate Page effect shows that text in its description, and it moves there for good the next time the item is edited (no migration).

Any of them can be **Stacking**, up to a max per Slot. Inventories link to the library, so the GM's edits reach every inventory holding the item. Libraries are per game: **Export items** saves them to a file, **Import items** loads one, and **Copy items from another game** copies the library of another game you GM. The GM can also edit any player's inventory from their sheet.

### Effect library

On the game page, **Effect library** holds everything the game shares, on four tabs: **Status effects**, **Passives**, **Proficiencies** and **Dice effects**. Everyone in the game can read it. Passives (with their Passive Cost) and Proficiencies can be words only, for the GM to handle, or automated. Each automated entry is built from menus, never code: one or more rules that read as a sentence, **When** something happens (end of my turn, when I'm hit, when I hit someone, when I roll a die, when I win or lose a Clash...), **if** any checks pass (a die roll against my stacks, the kind of die, my Health), **do** these things (take or deal damage, add Power, deal extra damage, give someone an Effect, gain Light, draw...), with **how much** picked from a list (a number, per stack, half the stacks, a die roll, another roll of this die, a Stat). Status effects also pick how their stacks go away (lose half at the end of my turn, lose all after it triggers...). The card text is written from the picks, warnings point out rules that won't do anything, and **Try it** plays a few rounds against a Dummy and shows the log.

- **Built in:** Burn, Rupture, Poise, Bleed, Strength, Feeble and Endurance. **Make a variant** copies one to change it.
- **Status effects** go on characters from the GM screen (**Give an automated effect**, then set the stacks), or are given by other effects. Effects without a library effect are notes the GM tracks by hand, as before.
- **Passives** on an Augment, Weapon or Armor are picked from a menu of the library's Passives (**+ Slot a Passive**), and a character's **Proficiencies** from its Proficiencies. A sheet keeps a copy of the name, cost and words, and follows the library when the GM changes them. Automated ones run for that character, players' and the GM's characters alike. Passives typed on a sheet before the library existed stay as they were, with an **Add it to the library** button.
- **Dice effects** are slotted on a single die in the Page editor (**+ Slot a Dice effect**, up to 3 per die) and show on the Page's card. They run only for that die: when it's rolled, when it hits, or when it wins or loses a Clash.

The rules live in `shared/effects.ts` and run on the host from `shared/combat.ts`.

### Campaign library

On the game page, **Campaign library** (GM only) is where the GM keeps the campaign's lore, places, handouts and notes, in folders inside folders (up to 8 deep). **+ Document** makes a document, **+ Folder** a folder, and **Upload** adds images, PDFs (under 20 MB) and audio (under 25 MB). New things go in the folder that's open. A new library offers starter folders: Lore, Locations, Handouts and Session notes.

- **Documents** use simple formatting, with buttons for each: `# Heading`, `**bold**`, `*italics*`, `- lists`, `1. lists`, `> quotes`, web links, pictures (**Picture** uploads one), and `[[Entry name]]` to link another entry. **Write** and **Read** switch between the text and how it looks. Edits save as you type. An entry shows which documents link to it.
- **Folders:** drag an entry onto a folder (or onto "Drop here for the top level") to move it, or pick its folder from the list. Deleting a folder moves what's in it up a level; nothing inside is deleted.
- **Search** looks through names and document text, and the chips filter by Documents, Images, PDFs or Audio.
- **Who can read it:** each entry is **Only me** until the GM shares it with **Every player** or with **Some players** (ticked by name). Folders are never shared.
- **While running the game:** the GM screen's **Library** menu finds and reads any entry, and **Show to players** sends a document or picture to everyone or to the players picked, as a GM popup (plain text, with the document's first picture). PDFs and audio are shared from the library instead.
- **Players** get a **Library** on the game page, with what's shared with everyone or with them, only while **Players can read shared library entries** is on in Game settings (off by default). A `[[link]]` to something not shared with them shows as plain text.

Documents are drawn from their text as page elements, never as HTML, so a document can't carry a script; links only go to web or mail addresses. The rules are in `shared/library.ts`; `firestore.rules` and `storage.rules` enforce who reads what.

### Game settings

On the game page, **Game settings** (GM only) has:

- **Players:** each player's character at a glance (portrait, name, Rank, Health, how much is left to finish), **Open sheet**, and **Kick** (click twice to confirm). A kicked player is removed from the game, disconnected from the table straight away, and the game leaves their list. Their character is kept, so it comes back if they rejoin with the invite code.
- **What players can edit:** a switch each for **Stats**, **Inventory & Ahn**, **Augment & Proficiencies**, and **Weapons, Armor & Decks**. Turning one off locks that part on every player's sheet and phone (the security rules enforce it too); the GM can still edit it on any sheet. Decks also lock on their own during combat.
- **Campaign library:** **Players can read shared library entries** (off by default) gives players a **Library** on the game page with the entries the GM shares with everyone or with them. Off, the library is the GM's alone; **Show to players** still reaches them as a popup.
- **Item library:** **Players can create items** (off by default) gives players an **Item library** button on the game page and a **Make an item** link on their Inventory tab. They can add items for everyone and edit or delete the ones they made; the GM can edit all of them.
- **Effect library:** players can always add Passives and Proficiencies in words, and edit or delete the ones they made. **Players can create effects** (off by default) also lets them automate entries and make Status effects and Dice effects. A player's automated entry does nothing at the table until the GM approves it, and again after each change they make.

### Players who can't connect

Most networks allow direct connections. Some (many phone carriers, strict school or office Wi-Fi) block them; those players get stuck on "Reconnecting…". They need a **TURN relay**, which forwards their traffic. SoLP uses **Cloudflare Realtime TURN** (the first 1,000 GB a month is free; table updates are tiny). The `turnServers` Cloud Function gets each device short-lived credentials (six hours), so no lasting secret is in the website's code (`shared/turn.ts`, `functions/src/turn.ts`, `src/net/rtc.ts`).

To turn it on:

1. In the Cloudflare dashboard, open **Realtime → TURN Server** and create a TURN key. Copy its **Key ID** and **API token**.
2. Store them as Cloud Functions secrets (Secret Manager's free tier covers them):
   ```sh
   npx firebase functions:secrets:set CLOUDFLARE_TURN_KEY_ID
   npx firebase functions:secrets:set CLOUDFLARE_TURN_KEY_TOKEN
   ```
3. Deploy the functions: `npm run deploy` (or `npx firebase deploy --only functions`).

The function needs both secrets to exist before it deploys. To deploy without a relay for now, set both to `none`; devices then connect directly as before. Each account can ask for credentials 40 times a day, and each device keeps them for the visit, so it asks about once a session.

Prefer to run your own relay? [coturn](https://github.com/coturn/coturn) (open source) on a small always-on VM works too: put its details in a `.env` file (see `.env.example`) and redeploy the site. Those fixed credentials end up in the website's code, so use ones you're fine rotating; they take the place of Cloudflare's.

With the relay on, SoLP also helps by itself on VPNs and strict networks:

- **Waits for the relay's address** (up to 10 seconds instead of 4) before sending the handshake, so a slow VPN doesn't leave it out (`shared/turn.ts` `gatherDone`).
- **Every second try goes through the relay only**, for networks where a direct path half-works and then drops (`shared/reconnect.ts` `relayOnlyTry`).
- **WebRTC turned off** (VPN extensions, privacy add-ons, "WebRTC leak protection"): the device says so and what to do, instead of trying forever; a GM screen that can't host says so too.
- **Test my connection** says when only ordinary web traffic reaches the relay (common on VPNs and office Wi-Fi) and suggests turning the VPN off or letting SoLP bypass it.
- **The GM hears who can't connect:** after two failed tries in a row by the same player, the GM screen names them (`shared/connectionTrouble.ts`). Nothing is saved.

### Run locally

Needs Node 22 and Java 21+ (for the Firebase emulators).

```sh
npm install          # also installs the Cloud Functions' packages
npm run dev
```

This starts the Firebase emulators (a local copy of Auth, Firestore, Functions and Storage) and the site at http://localhost:5173. Open the GM screen in one tab and the board or a player in another (use a private window for a second account). The emulator dashboard at http://localhost:4000 shows accounts and data. Emulator data is wiped when you stop it.

Uploads need a confirmed email, in the emulators too: after signing up, open the link the Auth emulator prints in the terminal (or the one in the emulator dashboard's Authentication tab), then reload.

Phones and iPads on the same Wi-Fi can open `http://<laptop-ip>:5173`. This doubles as the **offline fallback** at the venue: it needs no internet once installed, but accounts there are separate from the hosted site.

Tests (CI runs all of them on every pull request; see [CONTRIBUTING.md](CONTRIBUTING.md)):

```sh
npm run typecheck    # the site and the Cloud Functions
npm run test:engine  # rules, combat, helpers, and a saved game from every release
npm run test:rules   # Firestore and Storage security rules, in the emulators
npm run test:e2e     # a GM, a phone and the board connect, in Chromium on the emulators
```

### Deploy to Firebase

The full walkthrough, with costs, backups and updating, is in [docs/self-hosting.md](docs/self-hosting.md). Each later release follows [docs/deploying.md](docs/deploying.md): checks, deploying one part at a time, and rolling back. In short, one-time setup in the [Firebase console](https://console.firebase.google.com):

1. Create a project and switch it to the **Blaze** plan (needed for Cloud Functions; your Google credits cover usage).
2. **Authentication → Sign-in method:** enable **Email/Password**.
3. **Firestore Database:** create a database (production mode).
4. **Storage:** create the default bucket.
5. **Project settings → Your apps:** add a **Web app** (no need to copy the config; Hosting serves it to the site automatically).

Then from this folder:

```sh
npx firebase login
npx firebase use --add        # pick your project
npm run deploy
```

On the first deploy the CLI asks to let Storage rules read Firestore (used to check who's in a game); answer yes. The site is then live at `https://<project-id>.web.app`. A custom domain can be added under **Hosting** in the console.

### License

SoLP is free software under the [GNU Affero General Public License v3.0 or later](LICENSE). You may run, study, change and share it. If you run a changed copy as a website, the AGPL asks you to offer your changes' source to its users; the site's footer links to this repository for that. Content published in the Workshop is under its own license (CC BY-NC 4.0), shown on each listing. Library of Ruina, Lobotomy Corporation, Limbus Company and related names belong to Project Moon; SoLP is an unofficial fan project.
