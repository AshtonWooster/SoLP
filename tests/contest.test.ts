// Contested Rolls (Act 7): both sides roll 1d20 + a Stat with the Rank modifier, and the higher total
// wins. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { contestRankModifier, tokenRank } from "../shared/combat.ts";
import {
  applyAction,
  type Actor,
  type EngineContext,
} from "../shared/engine.ts";
import { revealLog } from "../shared/secrets.ts";
import type { TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };
const resources = {
  hp: 10,
  maxHp: 10,
  stagger: 5,
  maxStagger: 5,
  light: 3,
  maxLight: 3,
  sanity: 0,
  maxSanity: 15,
};
const token = (
  id: string,
  side: Token["side"],
  extra: Partial<Token> = {},
): Token => ({
  id,
  name: id,
  side,
  x: 0,
  y: 0,
  color: "#fff",
  resources,
  ...extra,
});
const ctx: EngineContext = {
  loadout: () => ({
    pages: {},
    deck: [],
    aux: [],
    stats: { insight: 3 },
    rank: 9,
  }),
};

function table(): TableState {
  return {
    map: { id: "lib", name: "m", width: 8, height: 4 },
    tokens: {
      annie: token("annie", "player", { ownerId: "ann" }),
      rat: token("rat", "enemy", { justice: 2, rank: 7 }),
      old: token("old", "enemy"),
    },
    log: [],
  };
}

/** Every d20 lands on these faces, in order. */
function dice(...faces: number[]) {
  let i = 0;
  return mock.method(crypto, "getRandomValues", (buf: Uint32Array) => {
    buf[0] = faces[i++ % faces.length] - 1;
    return buf;
  });
}

test("the Rank modifier: −1 per Rank against a stronger Rank, +1 per Rank against a weaker one", () => {
  assert.equal(contestRankModifier(9, 7), -2); // the rulebook's example
  assert.equal(contestRankModifier(7, 9), 2);
  assert.equal(contestRankModifier(5, 5), 0);
  assert.equal(contestRankModifier(undefined, 3), 0);
  assert.equal(contestRankModifier(3, undefined), 0);
});

test("Ranks come from the player's sheet and from a GM character's template", () => {
  const t = table();
  assert.equal(tokenRank(t.tokens.annie, ctx), 9);
  assert.equal(tokenRank(t.tokens.rat, ctx), 7);
  assert.equal(tokenRank(t.tokens.old, ctx), undefined); // placed before Contests: no Rank
  assert.equal(tokenRank(token("x", "enemy", { rank: 12 }), ctx), undefined);
});

test("a Contest rolls both sides with the Rank modifier and logs the winner", () => {
  const m = dice(10, 10);
  try {
    const t = table();
    applyAction(
      t,
      {
        type: "contest",
        tokenId: "annie",
        stat: "insight",
        targetId: "rat",
        targetStat: "justice",
      },
      gm,
      ctx,
    );
    // Annie: 10 + 3 − 2 = 11. Rat: 10 + 2 + 2 = 14.
    const line = revealLog(t.log.at(-1)!);
    assert.match(
      line,
      /^Contest: annie \(Insight\) 10 \+3 −2 Rank = 11 against rat \(Justice\) 10 \+2 \+2 Rank = 14\. rat wins\.$/,
    );
    assert.equal(t.storyRoll, undefined); // a Contest doesn't play the single Story Roll animation
  } finally {
    m.mock.restore();
  }
});

test("a tie is the GM's call, and the GM can give a Rank the app doesn't know", () => {
  const m = dice(10, 12);
  try {
    const t = table();
    // Annie is Rank 9 (her sheet) and the GM sets old to Rank 9: no modifier. 10 + 3 = 13 against 12 + 0 = 12.
    applyAction(
      t,
      {
        type: "contest",
        tokenId: "annie",
        stat: "insight",
        targetId: "old",
        targetStat: "justice",
        targetRank: 9,
      },
      gm,
      ctx,
    );
    assert.match(t.log.at(-1)!, /annie wins\.$/);
    applyAction(
      t,
      {
        type: "contest",
        tokenId: "old",
        stat: "justice",
        targetId: "rat",
        targetStat: "justice",
        rank: 7,
      },
      gm,
      ctx,
    );
    // The GM sets old to Rank 7, the same as rat: 10 + 0 = 10 against 12 + 2 = 14.
    assert.match(t.log.at(-1)!, /rat wins\.$/);
    m.mock.restore();
    const n = dice(10, 9);
    try {
      applyAction(
        t,
        {
          type: "contest",
          tokenId: "rat",
          stat: "justice",
          targetId: "annie",
          targetStat: "insight",
          rank: 9,
        },
        gm,
        ctx,
      );
      // rat 10 + 2 = 12, annie 9 + 3 = 12.
      assert.match(t.log.at(-1)!, /A tie: the GM decides\.$/);
    } finally {
      n.mock.restore();
    }
  } finally {
    m.mock.restore();
  }
});

test("without a Rank on one side the log says there's no Rank modifier", () => {
  const t = table();
  applyAction(
    t,
    {
      type: "contest",
      tokenId: "annie",
      stat: "insight",
      targetId: "old",
      targetStat: "justice",
    },
    gm,
    ctx,
  );
  assert.match(t.log.at(-1)!, /a Rank isn't known, so no Rank modifier/);
});

test("only the GM calls a Contest, between two different characters", () => {
  const t = table();
  assert.throws(() =>
    applyAction(
      t,
      {
        type: "contest",
        tokenId: "annie",
        stat: "insight",
        targetId: "rat",
        targetStat: "justice",
      },
      ann,
      ctx,
    ),
  );
  assert.throws(
    () =>
      applyAction(
        t,
        {
          type: "contest",
          tokenId: "rat",
          stat: "justice",
          targetId: "rat",
          targetStat: "justice",
        },
        gm,
        ctx,
      ),
    /two different/,
  );
});

test("a placed copy keeps its template's Rank; old spawn data without one still places", () => {
  const t = table();
  const base = {
    name: "Wolf",
    color: "#a00",
    side: "enemy",
    maxHp: 10,
    maxStagger: 5,
    maxLight: 3,
    maxSanity: 15,
    justice: 1,
    resistances: { slash: 1, pierce: 1, blunt: 1 },
    staggerResistances: { slash: 1, pierce: 1, blunt: 1 },
    pages: [],
    deck: [],
  } as const;
  applyAction(
    t,
    {
      type: "spawnEnemy",
      templateId: "w",
      template: { ...base, rank: 6 },
      x: 1,
      y: 1,
    },
    gm,
  );
  applyAction(
    t,
    { type: "spawnEnemy", templateId: "w2", template: { ...base }, x: 2, y: 1 },
    gm,
  );
  const [a, b] = Object.values(t.tokens).filter((x) => x.templateId);
  assert.equal(a.rank, 6);
  assert.equal(b.rank, undefined);
});
