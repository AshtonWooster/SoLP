import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUSE_RULES, SECONDARY_STATS, SPEED_DICE, STAGGER_UPKEEPS, STAGGERED_RESISTANCE, WEAPON_PROPERTIES, WEAPON_RANGE } from "../shared/ruleset.ts";
import { HOUSE_RULES_TOPIC, topicById } from "../shared/help.ts";

test("house rules: every stand-in is listed in Help with the number the app actually uses", () => {
  const topic = topicById(HOUSE_RULES_TOPIC);
  assert.ok(topic, "Help has a House rules topic");
  assert.equal(new Set(HOUSE_RULES.map((r) => r.id)).size, HOUSE_RULES.length);
  for (const r of HOUSE_RULES) assert.ok(topic.body.includes(r.title), r.title);
  assert.match(topic.body, new RegExp(`Mass Attacks reach ${WEAPON_RANGE.massSummation} tiles`));
  assert.match(topic.body, new RegExp(`Instant Pages ${WEAPON_RANGE.instant}`));
});

test("house rules: only the unnamed Secondary Stats are marked", () => {
  assert.deepEqual(SECONDARY_STATS.filter((s) => s.houseRule).map((s) => s.key), ["other", "placeholder"]);
});

test("ruleset (2 December): numbers that were stand-ins and are now in the rulebook", () => {
  // Act 2: "All characters start with one Speed Dice."
  assert.equal(SPEED_DICE, 1);
  // Act 8, Staggered: resistances 2x (Fatal), recovered after 2 Upkeeps.
  assert.equal(STAGGERED_RESISTANCE, 2);
  assert.equal(STAGGER_UPKEEPS, 2);
  // Act 4: Melee Weapons 1 Range, Low Caliber 6, High Caliber 10.
  assert.equal(WEAPON_RANGE.melee, 1);
  assert.deepEqual([WEAPON_PROPERTIES.small.range, WEAPON_PROPERTIES.lowCaliber.range, WEAPON_PROPERTIES.highCaliber.range], [1, 6, 10]);
  assert.ok(!HOUSE_RULES.some((r) => /speed|stagger/i.test(r.id)), "no longer listed as house rules");
});
