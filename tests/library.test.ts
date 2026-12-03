// The Campaign library: folders, sharing, search, [[links]] and the document Markdown.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ancestors,
  backlinks,
  canPopup,
  childrenOf,
  cleanName,
  cleanSharing,
  entryPopup,
  fileKind,
  fileProblem,
  folderDeleteMoves,
  folderPath,
  type LibraryEntry,
  linkNames,
  markdownToPlain,
  MAX_FOLDER_DEPTH,
  moveProblem,
  newEntry,
  parseInline,
  parseMarkdown,
  resolveLink,
  safeHref,
  searchLibrary,
  sharedWithPlayer,
  sharingLabel,
} from "../shared/library.ts";
import { type GameDoc, playersCanReadLibrary } from "../shared/types.ts";

const at = (n: number) => n;
const folder = (name: string, parent?: string): LibraryEntry => newEntry("folder", { name, parent, now: at(1) });
const docEntry = (name: string, body: string, parent?: string, now = 1): LibraryEntry => newEntry("doc", { name, body, parent, now });

/** Lore/City/Wings, Handouts, and a few documents. */
function library(): Record<string, LibraryEntry> {
  return {
    lore: folder("Lore"),
    city: folder("City", "lore"),
    wings: folder("Wings", "city"),
    handouts: folder("Handouts"),
    lc: docEntry("Lobotomy Corporation", "A **Wing** that fell. See [[The Head]].", "wings"),
    head: docEntry("The Head", "Rules the City from above.", "city"),
    map: { ...newEntry("image", { name: "District 12 map", url: "https://x/map.png", parent: "handouts", now: 1 }) },
    loose: docEntry("Session zero", "Talk about [[the head]] and [[Nobody]]."),
  };
}

test("players can't read the library until the GM turns on the Game setting", () => {
  assert.equal(playersCanReadLibrary(undefined), false);
  assert.equal(playersCanReadLibrary({ settings: {} } as GameDoc), false, "a game from before the setting: off");
  assert.equal(playersCanReadLibrary({ settings: { playersReadLibrary: true } } as GameDoc), true);
});

test("a new entry is the GM's alone, with a name, and a blank name gets one", () => {
  const e = newEntry("doc", { name: "  ", now: 5 });
  assert.equal(e.name, "Untitled document");
  assert.equal(e.visibility, "gm");
  assert.deepEqual(e.sharedWith, []);
  assert.equal(e.body, "");
  assert.equal(e.createdAt, 5);
  assert.equal(newEntry("folder", { now: 1 }).name, "New folder");
  assert.equal(newEntry("folder", { now: 1 }).body, undefined, "folders hold no text");
  assert.equal(cleanName("  The   Backstreets ", "x"), "The Backstreets");
  assert.equal(cleanName("x".repeat(200), "x").length, 80);
});

test("sharing: GM only, everyone, or chosen players; folders never reach players", () => {
  const e = docEntry("Secret", "");
  assert.equal(sharedWithPlayer(e, "p1"), false);
  assert.equal(sharedWithPlayer({ ...e, ...cleanSharing("all", ["p1"]) }, "p2"), true);
  const some = { ...e, ...cleanSharing("some", ["p1", "p1", ""]) };
  assert.deepEqual(some.sharedWith, ["p1"], "no repeats or blanks");
  assert.equal(sharedWithPlayer(some, "p1"), true);
  assert.equal(sharedWithPlayer(some, "p2"), false);
  assert.deepEqual(cleanSharing("some", []), { visibility: "gm", sharedWith: [] }, "nobody picked is GM only");
  assert.deepEqual(cleanSharing("all", ["p1"]), { visibility: "all", sharedWith: [] }, "only a 'some' entry names players");
  assert.equal(sharedWithPlayer({ ...folder("Plot"), visibility: "all" }, "p1"), false);
  assert.equal(sharingLabel(e, {}), "Only you");
  assert.equal(sharingLabel({ visibility: "all", sharedWith: [] }, {}), "Everyone");
  assert.equal(sharingLabel({ visibility: "some", sharedWith: ["a", "b", "c"] }, { a: "Ann", b: "Ben" }), "Ann, Ben and a player who left");
});

test("folders nest, show their path, and list folders first then names in order", () => {
  const lib = library();
  assert.deepEqual(ancestors(lib, "wings"), ["city", "lore"]);
  assert.deepEqual(
    folderPath(lib, "wings").map((f) => f.name),
    ["Lore", "City", "Wings"],
  );
  assert.deepEqual(
    childrenOf(lib, "").map(([, e]) => e.name),
    ["Handouts", "Lore", "Session zero"],
  );
  assert.deepEqual(
    childrenOf(lib, "city").map(([, e]) => e.name),
    ["Wings", "The Head"],
  );
  // An entry whose folder is gone shows at the top level rather than vanishing.
  lib.orphan = docEntry("Orphan", "", "deleted-folder");
  assert.ok(childrenOf(lib, "").some(([id]) => id === "orphan"));
});

test("a folder can't move into itself or anything inside it, or too deep", () => {
  const lib = library();
  assert.equal(moveProblem(lib, "lore", "wings"), "A folder can't go inside itself.");
  assert.equal(moveProblem(lib, "lore", "lore"), "A folder can't go inside itself.");
  assert.equal(moveProblem(lib, "wings", "handouts"), "");
  assert.equal(moveProblem(lib, "lc", "handouts"), "", "documents go anywhere");
  assert.equal(moveProblem(lib, "lc", ""), "", "the top level");
  assert.equal(moveProblem(lib, "lc", "head"), "That folder is gone.", "a document isn't a folder");
  assert.equal(moveProblem(lib, "missing", ""), "That entry is gone.");

  const deep: Record<string, LibraryEntry> = {};
  for (let i = 0; i < MAX_FOLDER_DEPTH; i++) deep[`f${i}`] = folder(`F${i}`, i ? `f${i - 1}` : undefined);
  deep.extra = folder("Extra");
  assert.match(moveProblem(deep, "extra", `f${MAX_FOLDER_DEPTH - 1}`), /deep/);
  assert.equal(moveProblem(deep, "extra", `f${MAX_FOLDER_DEPTH - 2}`), "");
});

test("a loop saved by two GM tabs at once can't hang the tree", () => {
  const lib: Record<string, LibraryEntry> = { a: folder("A", "b"), b: folder("B", "a") };
  assert.deepEqual(ancestors(lib, "a"), ["b"]);
  assert.equal(folderPath(lib, "a").length, 2);
});

test("deleting a folder moves what's in it up a level and deletes nothing else", () => {
  const lib = library();
  assert.deepEqual(folderDeleteMoves(lib, "city"), { wings: "lore", head: "lore" });
  assert.deepEqual(folderDeleteMoves(lib, "lore"), { city: "" });
  assert.deepEqual(folderDeleteMoves(lib, "handouts"), { map: "" });
});

test("search finds every word in the name or text, names first; folders aren't results", () => {
  const lib = library();
  assert.deepEqual(
    searchLibrary(lib, "head").map(([id]) => id),
    ["head", "lc", "loose"],
  );
  assert.deepEqual(
    searchLibrary(lib, "wing fell").map(([id]) => id),
    ["lc"],
  );
  assert.deepEqual(
    searchLibrary(lib, "map", "image").map(([id]) => id),
    ["map"],
  );
  assert.deepEqual(searchLibrary(lib, "lore"), [], "a folder's name isn't a hit");
});

test("[[links]] find entries by name, ignoring case; links to a missing entry stay unresolved", () => {
  const lib = library();
  assert.equal(resolveLink(lib, "the head"), "head");
  assert.equal(resolveLink(lib, "Nobody"), undefined);
  assert.equal(resolveLink(lib, "Lore"), undefined, "folders can't be linked");
  assert.deepEqual(linkNames(lib.loose.body!), ["the head", "Nobody"]);
  assert.deepEqual(
    backlinks(lib, "head").map(([id]) => id),
    ["lc", "loose"],
  );
  delete lib.head;
  assert.deepEqual(backlinks(lib, "head"), [], "a deleted entry has nothing pointing at it");
});

test("Markdown: headings, paragraphs, lists, quotes, rules and images", () => {
  const blocks = parseMarkdown(
    ["# The Backstreets", "", "Dangerous at", "night.", "", "- Rats", "- Fixers", "", "1. Run", "2) Hide", "", "> Don't trust", "> the Thumb.", "", "---", "![Alley](https://x/alley.png)"].join("\n"),
  );
  assert.deepEqual(
    blocks.map((b) => b.t),
    ["heading", "paragraph", "list", "list", "quote", "rule", "image"],
  );
  assert.deepEqual(blocks[1], { t: "paragraph", children: [{ t: "text", text: "Dangerous at night." }] }, "lines join into one paragraph");
  assert.equal((blocks[2] as { ordered: boolean }).ordered, false);
  assert.equal((blocks[3] as { items: unknown[] }).items.length, 2);
  assert.deepEqual(blocks[6], { t: "image", alt: "Alley", src: "https://x/alley.png" });
});

test("Markdown inline: bold, italics, code, links and [[entry]] links", () => {
  assert.deepEqual(parseInline("**Bold** and *it* and _it_ `code`"), [
    { t: "bold", children: [{ t: "text", text: "Bold" }] },
    { t: "text", text: " and " },
    { t: "italic", children: [{ t: "text", text: "it" }] },
    { t: "text", text: " and " },
    { t: "italic", children: [{ t: "text", text: "it" }] },
    { t: "text", text: " " },
    { t: "code", text: "code" },
  ]);
  assert.deepEqual(parseInline("snake_case_name"), [{ t: "text", text: "snake_case_name" }], "underscores inside words aren't italics");
  assert.deepEqual(parseInline("2 * 3 * 4"), [{ t: "text", text: "2 * 3 * 4" }], "lone stars stay");
  assert.deepEqual(parseInline("[[The Head]]"), [{ t: "entry", name: "The Head" }]);
  assert.deepEqual(parseInline("[wiki](https://example.com/a)"), [{ t: "link", href: "https://example.com/a", children: [{ t: "text", text: "wiki" }] }]);
});

test("Markdown never makes a script link or a non-web image", () => {
  assert.equal(safeHref("javascript:alert(1)"), undefined);
  assert.equal(safeHref("data:text/html,hi"), undefined);
  assert.equal(safeHref(" https://ok.example/x "), "https://ok.example/x");
  assert.equal(safeHref("mailto:gm@example.com"), "mailto:gm@example.com");
  assert.deepEqual(parseInline("[x](javascript:alert(1))"), [{ t: "text", text: "[x](javascript:alert(1))" }], "left as plain text");
  assert.deepEqual(
    parseMarkdown("![x](javascript:alert(1))").map((b) => b.t),
    ["paragraph"],
  );
  assert.deepEqual(
    parseMarkdown("![x](data:image/png;base64,AAAA)").map((b) => b.t),
    ["paragraph"],
    "only web images",
  );
});

test("a document as a popup: plain text, cut to fit, with its first picture", () => {
  const e = docEntry("Briefing", "# Job\n\nFind the **cat**.\n\n- Pay: 50 Ahn\n\n![Cat](https://x/cat.png)\n\nSee [[The Head]].");
  assert.equal(markdownToPlain(e.body!), "Job\n\nFind the cat.\n\n• Pay: 50 Ahn\n\nSee The Head.", "the picture goes in the popup's own image");
  assert.equal(markdownToPlain("# Briefing\n\nGo.", "briefing"), "Go.", "a first heading that repeats the title is dropped");
  assert.equal(markdownToPlain("# Job\n\nGo.", "Briefing"), "Job\n\nGo.");
  const p = entryPopup(e, 4000);
  assert.equal(p.title, "Briefing");
  assert.equal(p.image, "https://x/cat.png");
  const short = entryPopup(e, 12);
  assert.equal(short.text.length, 12);
  assert.ok(short.text.endsWith("…"));
  const img = entryPopup(newEntry("image", { name: "Map", url: "https://x/m.png", now: 1 }), 4000);
  assert.deepEqual(img, { title: "Map", text: "", image: "https://x/m.png" });
  assert.equal(canPopup({ kind: "doc" }), true);
  assert.equal(canPopup({ kind: "pdf" }), false);
  assert.equal(canPopup({ kind: "folder" }), false);
});

test("uploads: images and PDFs within their limits; audio is added by link; anything else is turned away", () => {
  assert.equal(fileKind("image/png"), "image");
  assert.equal(fileKind("image/svg+xml"), undefined, "SVG can carry scripts");
  assert.equal(fileKind("application/pdf"), "pdf");
  assert.equal(fileKind("audio/mpeg"), "audio");
  assert.equal(fileKind("text/html"), undefined);
  assert.equal(fileProblem("application/pdf", 1000), "");
  assert.match(fileProblem("application/pdf", 21 * 1024 * 1024), /20 MB/);
  assert.match(fileProblem("audio/ogg", 1000), /link/, "even a small audio file goes in by link");
  assert.match(fileProblem("audio/x-something", 10), /link/);
  assert.match(fileProblem("application/zip", 10), /holds/);
});
