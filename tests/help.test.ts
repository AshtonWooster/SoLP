// The Help page's topics (shared/help.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HELP_GROUPS, HELP_TOPICS, neighbours, RULES_TOPIC, searchHelp, topicByTitle, topicById, topicsIn } from "../shared/help.ts";
import { linkNames, parseMarkdown } from "../shared/library.ts";

test("every topic has a unique id, a title, a blurb and a known group", () => {
  const ids = HELP_TOPICS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  const titles = HELP_TOPICS.map((t) => t.title.toLowerCase());
  assert.equal(new Set(titles).size, titles.length, "titles are unique, so [[links]] are unambiguous");
  const groups = new Set(HELP_GROUPS.map((g) => g.id));
  for (const t of HELP_TOPICS) {
    assert.match(t.id, /^[a-z0-9-]+$/, `${t.id} works in a URL`);
    assert.ok(t.title && t.blurb, t.id);
    assert.ok(groups.has(t.group), t.id);
  }
});

test("every group has topics, and the topics are listed in group order", () => {
  for (const g of HELP_GROUPS) assert.ok(topicsIn(g.id).length > 0, g.id);
  const order = HELP_GROUPS.map((g) => g.id);
  const seen = HELP_TOPICS.map((t) => order.indexOf(t.group));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b), "Previous and Next read through the groups in order");
});

test("players, GMs, newcomers and the rules each have their own section", () => {
  for (const g of ["start", "players", "gms", "rules"] as const) assert.ok(HELP_GROUPS.some((x) => x.id === g), g);
  assert.equal(topicById(RULES_TOPIC)?.group, "rules");
  assert.equal(topicById(RULES_TOPIC)?.body, "", "the ruleset is drawn from the rules index, not copied here");
});

test("every [[link]] in a topic names another topic", () => {
  for (const t of HELP_TOPICS) {
    for (const name of linkNames(t.body.replace(/`[^`]*`/g, ""))) assert.ok(topicByTitle(name), `${t.id} links to "${name}", which isn't a topic`);
  }
});

test("every topic's text parses into blocks", () => {
  for (const t of HELP_TOPICS.filter((x) => x.id !== RULES_TOPIC)) assert.ok(parseMarkdown(t.body).length > 0, t.id);
});

test("Previous and Next walk the topics in order", () => {
  const first = HELP_TOPICS[0];
  const last = HELP_TOPICS[HELP_TOPICS.length - 1];
  assert.equal(neighbours(first.id).prev, undefined);
  assert.equal(neighbours(first.id).next, HELP_TOPICS[1]);
  assert.equal(neighbours(last.id).next, undefined);
  assert.deepEqual(neighbours("nope"), {});
});

test("search finds topics by any words in them, title matches first", () => {
  assert.deepEqual(searchHelp("   "), []);
  const combat = searchHelp("combat");
  assert.ok(combat.length > 1);
  assert.match(combat[0].title, /combat/i);
  assert.ok(searchHelp("invite code").some((t) => t.id === "join-a-game"));
  assert.deepEqual(searchHelp("zzzqqq"), []);
});
