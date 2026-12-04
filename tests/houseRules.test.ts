import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUSE_RULES, SECONDARY_STATS, SPEED_DICE, STAGGERED_RESISTANCE, WEAPON_RANGE } from "../shared/ruleset.ts";
import { HOUSE_RULES_TOPIC, topicById } from "../shared/help.ts";

test("house rules: every stand-in is listed in Help with the number the app actually uses", () => {
  const topic = topicById(HOUSE_RULES_TOPIC);
  assert.ok(topic, "Help has a House rules topic");
  assert.equal(new Set(HOUSE_RULES.map((r) => r.id)).size, HOUSE_RULES.length);
  for (const r of HOUSE_RULES) assert.ok(topic.body.includes(r.title), r.title);
  assert.match(topic.body, new RegExp(`${SPEED_DICE} Speed Die`));
  assert.match(topic.body, new RegExp(`Ranged Pages ${WEAPON_RANGE.ranged}`));
  assert.match(topic.body, new RegExp(`${STAGGERED_RESISTANCE}x`));
});

test("house rules: only the unnamed Secondary Stats are marked", () => {
  assert.deepEqual(SECONDARY_STATS.filter((s) => s.houseRule).map((s) => s.key), ["other", "placeholder"]);
});
