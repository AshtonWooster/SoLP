// Co-GMs (shared/gms.ts): who counts as a GM, and who can change whose role.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coGms, isGameGm, isGameOwner, withRole } from "../shared/gms.ts";

const game = {
  gmId: "owner",
  members: {
    owner: { displayName: "Olive", role: "gm" as const },
    co: { displayName: "Cass", role: "gm" as const },
    p1: { displayName: "Ann", role: "player" as const },
  },
};

test("the owner and co-GMs are GMs; players and strangers aren't", () => {
  assert.equal(isGameGm(game, "owner"), true);
  assert.equal(isGameGm(game, "co"), true);
  assert.equal(isGameGm(game, "p1"), false);
  assert.equal(isGameGm(game, "stranger"), false);
  assert.equal(isGameGm(game, undefined), false);
  assert.equal(isGameGm(undefined, "owner"), false);
  assert.equal(isGameOwner(game, "owner"), true);
  assert.equal(isGameOwner(game, "co"), false);
  assert.deepEqual(coGms(game), [["co", "Cass"]]);
});

test("a saved game from before co-GMs has only its owner as GM", () => {
  const old = { gmId: "gm", members: { gm: { displayName: "G", role: "gm" as const }, p: { displayName: "P", role: "player" as const } } };
  assert.equal(isGameGm(old, "gm"), true);
  assert.equal(isGameGm(old, "p"), false);
  assert.deepEqual(coGms(old), []);
});

test("only the owner appoints or removes co-GMs; a co-GM can step down", () => {
  const up = withRole(game, "owner", "p1", "gm");
  assert.ok("members" in up && up.members.p1.role === "gm" && up.members.p1.displayName === "Ann");
  const down = withRole(game, "owner", "co", "player");
  assert.ok("members" in down && down.members.co.role === "player");
  const stepDown = withRole(game, "co", "co", "player");
  assert.ok("members" in stepDown && stepDown.members.co.role === "player");
  assert.ok("error" in withRole(game, "co", "p1", "gm"));
  assert.ok("error" in withRole(game, "p1", "p1", "gm"));
  assert.ok("error" in withRole(game, "co", "owner", "player"));
  assert.ok("error" in withRole(game, "owner", "owner", "player"));
  assert.ok("error" in withRole(game, "owner", "stranger", "gm"));
  assert.ok("error" in withRole(game, "owner", "p1", "admin" as "gm"));
});
