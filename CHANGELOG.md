# Changelog

What changed in each release of SoLP. Every release opens games saved by the ones before it.

## 0.8.0-beta

VFX Studio, boss phases and enemy autopilot, starting kits, crafting extras and a lot more for GMs and players. New Game settings start off, so your games play the same until you turn them on.

### VFX
- **VFX Studio:** the VFX page is now a studio. Your VFX sit on a shelf by kind (attacks, E.G.O., items, status, map), and the one you open plays on a stage with scenes (a token, an attack, a clash, an E.G.O. activation, an area, a phone), with play, loop, scrub and slow motion. Layers are tracks on a timeline you drag to time them; an inspector holds each layer's look, colors, size, timing and curves. Undo and redo, keyboard shortcuts, copy and paste layers, and a weight-on-phones meter.
- **Attack sets:** a Page's or Weapon's VFX can play on each die as it lands, with its own look per die kind and for clash won, critical, Staggered and knocked out. Bigger hits play bigger. Set the game's look for each clash outcome once.
- **New VFX layers:** words on the map ("CRITICAL!"), filled areas, rain of arrows, afterimages, sounds from a link, lingering marks and weather over a whole map. **Hit-stop** freezes the map for a moment before a big hit.
- **VFX on Weapons, Usable items and maps** (a map's weather), **Passives** that play a VFX when they go off, a **recolor** for a Page's VFX, and **share codes** for VFX.
- **Curves on every VFX layer:** strikes, shots, words, areas, marks, afterimages and weather can fade, grow, spin, move and brighten over time like token layers; Rain plays its curves on each drop, like particles.
- **VFX on each die:** a Page's die can play its own VFX as it lands, picked next to its Dice effects in the Page editor. An Attack set plays its look for the die's kind; any other VFX plays whole. Dice without one play the Page's set as before.
- **Board VFX:** two new layers play on the map, not just on a token. **Travel** flies from the attacker to the target (bolts, beams, slash waves, lobbed shots, chain lightning) with a burst where it lands; **Strike** puts big slashes, claw marks, impacts, shockwaves and pillars of light over a character. The VFX editor previews them on a little map.
- **Dim the map** for a moment, beside screen shake and flash, for a boss's big move.
- New ready-made looks: Big slash, Cross slash, Ground slam, Fire bolt, Arrow, Thrown weapon, Chain lightning and Pillar of light.
- **VFX editor upgrades:** color over life, emitters, layer timing, spark trails, screen shake and flash, and curve copy, paste and presets.
- New Game settings, off to start: **E.G.O. cinematics** (a cut-in before an E.G.O. Page resolves) and **Marks on the map**.

### Running fights
- **Needs you:** one tray on the GM screen for everything waiting on you (questions, crafting requests, item trades, sheet changes, characters near something hidden), oldest first, with a count on the rail.
- **Ask the GM:** players send a quick question from their phone, and the answer pops up when it arrives.
- **“Why?” on the log:** when effects change a die's Power or a hit's damage, a Why? button lists each change by name (Strength +2, Feeble −1…). Hidden enemy Passives stay hidden.
- **Rules links in more places:** status names in the phone's log and in Passive and item descriptions open the rules.
- **Act on several tokens at once:** shift-click tokens, then deal damage, heal, give a status, hide or remove them together. One Undo takes it back.
- **Boss phases:** give a GM character up to four phases that start at a Health share, a round, an ally going down, or when you press it. Each can swap its Combat Deck, change Passives, recover, gain statuses, play a VFX and say a line. A character without phases plays as before.
- **Let them choose:** an effect can offer 2 or 3 choices. The player picks on their phone (or you, from Needs you); if nobody picks before the turn ends, the default happens, so combat never waits.
- **Set bonuses:** Weapons, Armor and Trinkets can belong to a named set, and a Passive can turn on with 2 or 3 pieces worn.
- **Enemy autopilot:** enemies can suggest or take their own turns, using items, sight and tactics, with round plans, **clash odds** and a dry run of the encounter.
- **Throw a Weapon:** throw a Weapon's Page at Fortitude + (10 − Rank), then pick it up to use it again.

### Making and sharing characters
- **Starting kits:** the GM saves a few ready builds from any character sheet; new players pick one and start playing, then change anything.
- **Share a character as a picture** for Discord, with your Stats and deck, or without them. Made on your device, nothing uploaded.
- **Deck codes:** copy your Weapons, Pages and Combat Deck as text, and paste a friend's into your own sheet.
- **Rank Up card:** when the GM raises your Rank, your phone shows what you gained and what's left to spend (can be turned off in Account settings).
- **Proficiency paths:** group Proficiencies into paths and filter the tree by them, and make one open only at a Rank.
- **Proficiency ranks** (Game setting, off): a Proficiency you allow can be taken to Rank II or III, each rank a pick, and its rules grow with the rank.
- **Token looks:** a character can switch their token between pictures.

### Crafting
- **Recipes on Schematics** that the GM approves, and Equipment that can **break**.
- **Recipe book:** every Schematic on one list in the Item library, who holds each one, and **Give Schematic**.
- **What am I missing:** a Schematic on the phone shows which party members carry a missing material, with **Ask** to request it, and how many are in the party stash.
- **Schematic fragments:** "Torn plans" items that combine into a Schematic once a player has enough.
- **Party stash** (Game setting, off): one shared inventory for the whole party, saved with the table. Taking from it waits for the GM when "Approve item trades" is on.

### Building your game
- **New automated effect options:** Page dice Power, for every X stacks, OR checks, near, Max rolls, unpanic and reach; ignore changes on the clashing die or both dice; less Stagger damage taken; skip a turn, several turns or the current one; a hard limit on a status's own stacks; On Use Min and Max, and On Use runs when the Page begins its Clash.
- **Page designer** rebuilt: full width when open, a context strip, a Page ribbon, Page Points and one-row dice.
- **Campaign library redesign:** Shelves and Card catalog layouts, Quick find, tags and pins.
- **One game shell:** the same rail and page header on every game page, and a bottom bar on phones.
- **Workshop:** a drawn preview of each listing, publishing from the Workshop page, Weapons and Armor, effects by kind, and fixed image uploads.
- New games start without the built-in statuses; older games keep theirs.
- **Finding Passives for a build:** slotting a Passive opens a large picker with filters read from each effect's rules (status effect and its role: gives, pays off or guards; when it fires; what it does; resource; cost), pins, and dimmed Passives that cost more than you have left. The Effects page gets the same filters, Group by and a compact view.
- **Status lens:** tap a status anywhere to see everything that gives, pays off or guards it, with ticks on what you have. Passives the GM keeps hidden show only as "Hidden by GM".
- **Build tags and status tags:** GMs can tag effects with builds (Pyromancer) and pick the statuses a words-only effect is about. Workshop listings show the builds and statuses inside, and search finds them.
- **Passives panel** on the phone, and with the new **Advanced clash details** preference, the Passives that matter in this Clash rise to the top.

### Learning and getting around
- **A new logo:** SoLP's mark is now a reading-room lantern whose flame is a seed of light. It appears in browser tabs, on your home screen, in the top bar and on the front page, and it takes on your theme's colours.
- **Learn:** 18 hands-on rules, gear and GM lessons, plus **Rules tips during play**.
- Rules brought up to the **5 December rulebook**.
- **Drag and drop on touchscreens**, into folders and onto maps.
- The GM screen's tool rail turns into **two columns** when one won't fit the window.
- Fixed a crash loading games with Armor saved without resistances.

## 0.7.0-beta

The biggest update yet: redesigned editors, Pages that do things when they're used, finer VFX, and an Equipment library. New Game settings start off, so your games play the same until you turn them on.

### Building your game
- **Redesigned editors** for Pages, effects, Passives and equipment, easier to find your way around and on theme.
- **One description per Page**, at the bottom, instead of one on every die.
- **On Use effects:** a Page can have effects that happen when it's used, without slotting them on a die.
- **VFX for Pages and Dice effects:** a Page keeps a list of VFX that play when it's used, and a Dice effect can play a VFX each time it goes off.
- **Keyframe curves in the VFX editor.** Turn on **Advanced** to give each layer curves over time for opacity, size, rotation, movement and brightness, each point with its own easing. On particle layers the curves play on **each particle over its own life**, and a **Variation ±** per point makes every particle a little different.
- **Equipment library:** every Weapon and Armor in one tab, edited in place, imported and exported, with your Saved Pages beside them.
- Armor no longer holds Pages, and each Passive says if it's for an Augment, a Weapon or Armor.
- **Token maker** with a frame for every theme, **enemy templates** by Rank, and **Workshop forks and collections**.

### At the table
- **Rulers** on every screen, plus burst, line and cone **area templates**.
- **Combat replay** and a **spectator link** with a stream overlay.
- **Larger text** and **colourblind-friendly bars** in Account settings, and the app can now be **translated**.
- A **Help page** for the whole app.

## 0.6.0-beta (open beta)

SoLP opens to everyone. This release gets it ready for people the GM doesn't know, and brings everything made since 0.5.

### Hosting a game
- **Standby GM screen** (Game setting, off by default). A second GM screen that joined the table takes over hosting 15 seconds after the hosting screen drops, with the latest table, and phones reconnect to it on their own.
- **GM remote** for your phone: Next turn, Health and Stagger, playlists, the soundboard and quick popups, while your laptop hosts.
- **Availability poll.** Offer up to 10 times. The GM sees who can make each one in a grid, with the best time marked and a "Pick the best" button.
- **Add to calendar** downloads a picked session as an .ics file.
- **Post to Discord** (Game settings, off by default). Paste a Discord webhook and pick what posts to your channel: game starting (with an optional @here), availability polls, session recaps, combat summaries with an MVP, and quest and clue reveals. The webhook stays on the server, players see what posts, and each can keep their character out.
- **Smarter difficulty guide.** It weighs Health, both sides' dice and Passive Costs as well as Rank, and says why ("Likely hard: 2 Rank 5 enemies against 3 Rank 8 characters; they have more Health for their Rank").

### Ready for the open beta
- **Open source** under the AGPL-3.0. The footer links to the code.
- **Confirm your email** to upload files or post in the Workshop. Playing and joining games never need it.
- **A relay for strict networks.** Phones on carriers or school Wi-Fi that block direct connections now get through, using Cloudflare's TURN relay when the site has it set up.
- **Test my connection** on the game page tells you whether your network can reach the table, and what to try if it can't.
- **Report a problem** in the footer opens a bug report filled in with the version, the page and the last few errors. Nothing is sent until you submit it yourself.
- **Hide library entries from players.** GMs can keep any item or effect to themselves.
- **Keep a copy of your campaign.** The game page reminds GMs to export everything every month or so. **Export everything** ticks it all for you.
- **House rule** chips mark the numbers the rulebook doesn't give yet, and Help lists them all.
- **Install it.** Add SoLP to your home screen and it opens full screen like an app.
- **Limits** on how much one game can store (500 MB) and on the size of what players write, so one game can't run up the bill for everyone.

### The GM screen
- **Game Mode and Edit Mode**, a standalone **Map editor**, and an icon rail that never scrolls.
- **Co-GMs and more than one GM screen**, plus handing a game to someone else without losing its assets.
- **Clash or Unopposed** is the GM's call, and attackers must be clashed when they can be.
- GMs can use an enemy's **Auxiliary Deck and items**, with a player-style turn view.
- **Rewards:** quest and encounter rewards, loot piles, objective rewards and item trades.
- **Secrets on the map:** secret doors, locked doors and keys, breakable walls, and things to search, read, pull or step through, plus traps and an Insight prompt when someone walks near something hidden. **Players use things on the map** (Game setting, off by default) lets players do it from their phone.
- **A bigger dungeon generator:** caves and buildings as well as rooms and corridors, round and cross-shaped rooms, winding corridors and dead ends, and rooms you click to keep when you roll again. Props go where they belong (against a wall, in a corner, in the middle). Name kinds of room with a random table each to stock them, with loot as hidden caches to search. Add secret doors and corridor traps, an entrance where the party arrives, an encounter in the furthest room, a dungeon key in your library, and up to 4 floors joined by stairs. A generated map remembers how it was made, so **Remake this dungeon** in its Map settings rolls it again and keeps what you added by hand.
- **Better-looking generated maps:** walls drawn as stone with hatched rock around them, doors painted in (secret doors stay plain wall), and a Detail slider for rubble, stains, moss and cobwebs. Marble and dirt looks join stone, wood, cave and blueprint, and each kind of room can have its own floor. Mix up to 4 of your own floor pictures, smooth a cave's walls into slanted outlines, and pick a smaller picture size to save storage. A free **starter pack** of 12 props (crates, barrels, chests, tables, a well and more) comes with the site, in the generator and the asset library.
- **The map at the table:** name parts of a map as **areas** and reveal or hide each in one click (generated dungeons get one per room). Mark **difficult terrain** (2 Movement a tile in combat) and **hazards** that hurt a character who ends a move in them. Loop a **VFX** from your VFX library on a pin or asset, and give one a **sound** heard nearby, louder closer. **Lighting** (Game setting, off by default): on a map you mark dark, players see only what torches, braziers and carried lights reach. **Remember explored areas** (Game setting, off by default, with Line of sight): what the party has seen stays on their screens, dimmed.
- **Building and sharing maps:** draw a **room** of walls in two clicks, or **trace walls** from a map picture. **Export .uvtt** to use a map in other virtual tabletops, and **print** a map or save it as a PDF (all of it, or only what players see). Shift-click to pick several assets and pins, then **align**, **spread**, **copy and paste** them (to another map too) or delete them together. The stamp brush can **paint whole tiles** for floors and roads. Save the dungeon generator's settings as **presets** and share them as a code; any generated map in your game, from the Workshop too, works as one.
- **Dungeon generator preview:** see the props, room pins, caches and traps before you create the map, step through each floor with arrows and roll any floor again on its own, and keep rooms in buildings too. Clicking a room to keep it no longer rolls the map, and the Width and Height boxes take any number you type.

### Items and rules
- **Item effects** such as medkits and Ammo. Ammo is spent when the shot fires.
- **Trinkets** never stack and can carry automated effects.

### Getting around
- **New Game** walks you through a description, image and settings before you invite players.
- **Guided tours** for new players and GMs, and a **Help** page with tutorials and the full ruleset.
- A **Library of Ruina front page**, the Library in the top bar, and a back button that goes where you expect.
- **Game settings** in one tab with presets, and **Account settings** in one column.
- **Project Moon menus** for every theme, self-hosted fonts, loaders, toasts and smoother motion.
- **A new phone screen** with a fixed layout, a landscape mode, resource tiles and icon actions.

### Fixes and costs
- Password reset, phone Move, Log and turn order fixes, GM undo, dice, hand over and the print sheet.
- Cheaper to host: reconnects back off, muted phones don't load music, and audio plays from links.
- Closed gaps found in a security audit: hidden files, session logs and Workshop abuse.

## 0.5.0-alpha (2 December 2026)

Everything between sessions, and the Workshop.
- **Sessions and recaps:** offer times and players answer Yes, No or Maybe. **End session** saves the log and a recap draft to the library.
- **Private messages** between the GM and one player or a group, with images or handouts.
- **Export and import** as one .solp file, with images and audio inside. Clashes on import ask Keep both, Replace or Skip.
- **The Workshop:** browse, rate and comment on what other GMs share, and **Add to game**. Shared under CC BY-NC 4.0.
- New settings, off by default: **Players can add Workshop characters** and **Players can publish their character**.

## 0.4.0-alpha (2 December 2026)

Running the table.
- **Scenes** switch the map, fog, music, handouts, encounters and clocks in one click, with a preview and Undo.
- **Music, ambience and a soundboard**, from the library or a YouTube or SoundCloud link.
- **Prepared encounters** with reinforcements, spoils and a difficulty guide.
- **Random tables** that chain and hand out items and Ahn.
- **Progress clocks, countdown timers** and an **in-world calendar**.
- Fixed: the game now saves after a Story Roll.

## 0.3.0-alpha (1 December 2026)

A home for the campaign.
- **Campaign library** with nested folders, linked documents, images, PDFs and audio, and **Show to players**.
- **Characters** sort into color-coded folders, and the GM ticks what players can see.
- Dice effects on Usable items, a stronger VFX editor and a **Daylight** theme.

## 0.2.0-alpha (15 October 2026)

- **GM popups** with text, images, Story Rolls and shops.
- **Status effect icons** and a **VFX editor**.
- **Proficiency tree**, **Ranged Pages** with range and cover, **Mass Attacks**, Story Roll dice and **Panic**.

## 0.1.1-alpha (13 October 2026)

- **Map folders**, an **asset library** in the map editor, and editing maps mid-game.

## 0.1.0-alpha (12 October 2026)

The first alpha.
- Themes, a **character creator**, **Equipment & Decks**, the **clash preview** and **automated effects**.
- A layered **map editor** with **fog of war**, a cleaner GM table and Page previews on the board.
- Player permissions, stat formulas, account deletion and the legal pages.
