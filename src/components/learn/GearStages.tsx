// The Learn lessons' gear stages (shared/lessons.ts): the real Weapon, Armor, Page, deck and character
// editors on a draft that lives only in this tab, plus a small enemy builder. "Keep it" saves a
// Weapon, Armor or enemy to one of your games, one write, and only when you press it.
import { collection, doc, getDocs, query, setDoc, where } from "firebase/firestore";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Armor, Character, Page, Weapon } from "../../../shared/character.ts";
import { effectLibrary } from "../../../shared/effects.ts";
import { equipmentToLibrary } from "../../../shared/equipmentLibrary.ts";
import type { EnemyDraft, LessonWorld } from "../../../shared/lessons.ts";
import { clashLab, practiceLog, startPractice, type ClashResult } from "../../../shared/practice.ts";
import { blankArmor, blankNpc, blankPage, blankWeapon, characterChecks, clonePage, RANKS } from "../../../shared/ruleset.ts";
import { SAMPLE_PAGES, tryEnemyScenario } from "../../../shared/scenarios.ts";
import type { GameDoc } from "../../../shared/types.ts";
import { useAuth } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { CharacterCreator, type CreatorStep } from "../creator/CharacterCreator.tsx";
import { DeckTab } from "../DeckTab.tsx";
import { EffectLibraryContext, type LibraryValue } from "../effects/library.tsx";
import { EquipmentStudio, PageEditor } from "../EquipmentEditor.tsx";
import { NumberInput, TextField } from "../Fields.tsx";
import { PlayBack } from "./LabStages.tsx";

export interface GearProps {
  world: LessonWorld;
  setWorld: (patch: Partial<LessonWorld>) => void;
  emit: (event: string) => void;
}

/** Built-in effects only: a practice draft has no game behind it. */
function PracticeLibrary({ children }: { children: ReactNode }) {
  const value = useMemo<LibraryValue>(() => ({ gameId: "", library: effectLibrary(undefined), uid: "", isGm: true, autoApprove: true }), []);
  return <EffectLibraryContext.Provider value={value}>{children}</EffectLibraryContext.Provider>;
}

export const newPracticeWeapon = (): Weapon => blankWeapon();
export const newPracticeArmor = (): Armor => ({ ...blankArmor(), rank: 9 });

/** A Weapon with named Pages, for the Page and deck lessons. */
export function sampleWeapon(): Weapon {
  const w = blankWeapon();
  w.name = "Practice Blade";
  w.property = "small";
  w.style = "offensive";
  w.offensiveType = "slash";
  w.pages = [
    { ...clonePage(SAMPLE_PAGES.strike), kind: "basic" },
    { ...blankPage("special"), name: "My Special Page", dice: [{ id: "my-1", kind: "slash", counter: false, sides: 4, basePower: 2 }] },
  ];
  return w;
}

// ---- Keep it ----

/** Lists your games where you're the GM, on request (one read per game, once), and saves the draft to one. */
export function KeepIt({ what, save }: { what: string; save: (gameId: string) => Promise<void> }) {
  const { user } = useAuth();
  const [games, setGames] = useState<{ id: string; name: string }[] | null>(null);
  const [gameId, setGameId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (user === null)
    return (
      <p className="muted small learn-keep">
        <Link to="/login">Log in</Link> to keep your {what} in one of your games.
      </p>
    );
  if (!user) return null;
  const load = async () => {
    setBusy(true);
    try {
      const snap = await getDocs(query(collection(db, "games"), where("memberIds", "array-contains", user.id)));
      const mine = snap.docs.filter((d) => (d.data() as GameDoc).members?.[user.id]?.role === "gm").map((d) => ({ id: d.id, name: (d.data() as GameDoc).name }));
      setGames(mine);
      setGameId(mine[0]?.id ?? "");
    } catch (e) {
      setMessage(friendlyError(e));
    }
    setBusy(false);
  };
  return (
    <div className="learn-keep">
      {games === null ? (
        <button type="button" disabled={busy} onClick={load}>
          Keep it…
        </button>
      ) : games.length === 0 ? (
        <p className="muted small">You aren't the GM of any game yet, so there's nowhere to keep it. Your draft stays here until you leave.</p>
      ) : (
        <div className="row wrap">
          <label className="learn-field">
            <span>Save to</span>
            <select value={gameId} onChange={(e) => setGameId(e.target.value)} aria-label="Game to save to">
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="primary"
            disabled={busy || !gameId}
            onClick={async () => {
              setBusy(true);
              try {
                await save(gameId);
                setMessage(`Saved to ${games.find((g) => g.id === gameId)?.name}.`);
              } catch (e) {
                setMessage(friendlyError(e));
              }
              setBusy(false);
            }}
          >
            Keep it
          </button>
        </div>
      )}
      {message && (
        <p className="small" role="status">
          {message}
        </p>
      )}
    </div>
  );
}

const saveEquipment = (e: Weapon | Armor) => async (gameId: string) => {
  const le = equipmentToLibrary(e);
  await setDoc(doc(db, "games", gameId, "equipment", le.id), le);
};

// ---- Stages ----

export function WeaponStage({ world, setWorld }: GearProps) {
  const w = world.weapon!;
  return (
    <PracticeLibrary>
      <div className="learn-gear">
        <EquipmentStudio weapons={[w]} armor={null} characterRank={9} canAddWeapon={false} hideAdd weaponProperties onWeapons={(ws) => setWorld({ weapon: ws[0] ?? newPracticeWeapon() })} onArmor={() => {}} />
        <KeepIt what="Weapon" save={saveEquipment(w)} />
      </div>
    </PracticeLibrary>
  );
}

export function ArmorStage({ world, setWorld }: GearProps) {
  const a = world.armor!;
  return (
    <PracticeLibrary>
      <div className="learn-gear">
        <EquipmentStudio weapons={[]} armor={a} characterRank={9} canAddWeapon={false} hideAdd armorByRank onWeapons={() => {}} onArmor={(x) => setWorld({ armor: x ?? newPracticeArmor() })} />
        <KeepIt what="Armor" save={saveEquipment(a)} />
      </div>
    </PracticeLibrary>
  );
}

export function PageStage({ world, setWorld, emit }: GearProps) {
  const w = world.weapon!;
  const special = w.pages.find((p) => p.kind === "special") ?? w.pages[0];
  const [tried, setTried] = useState<ClashResult | null>(null);
  const [runs, setRuns] = useState(0);
  const setPage = (p: Page) => setWorld({ weapon: { ...w, pages: w.pages.map((x) => (x.id === p.id ? p : x)) } });
  return (
    <PracticeLibrary>
      <div className="learn-gear">
        <PageEditor page={special} context={{ weapon: w, characterRank: 9, chips: ["Practice draft"] }} onChange={setPage} />
        <div className="row wrap">
          <button
            type="button"
            className="primary"
            onClick={() => {
              setTried(clashLab({ page: special }, { page: SAMPLE_PAGES.strike }));
              setRuns((n) => n + 1);
              emit("page:tried");
            }}
          >
            Try it in the Clash Lab
          </button>
          <KeepIt what="Weapon and its Pages" save={saveEquipment(w)} />
        </div>
        {tried && (
          <div className="learn-clash-result" key={runs}>
            <PlayBack before={tried.before} after={tried.table} />
            <ul className="learn-log-lines">
              {tried.log.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </PracticeLibrary>
  );
}

export function DeckStage({ world, setWorld }: GearProps) {
  const c = world.character!;
  const update = (fn: (d: Character) => void) => {
    const next = structuredClone(c);
    fn(next);
    setWorld({ character: next });
  };
  return (
    <PracticeLibrary>
      <div className="learn-gear">
        <DeckTab c={c} update={update} gameId="" uid="" decksLocked={false} weaponProperties />
      </div>
    </PracticeLibrary>
  );
}

export function CharacterStage({ world, setWorld, emit }: GearProps) {
  const c = world.character!;
  const [step, setStep] = useState<CreatorStep>("license");
  const checks = characterChecks(c);
  const update = (fn: (d: Character) => void) => {
    const next = structuredClone(c);
    fn(next);
    setWorld({ character: next });
    if (characterChecks(next).filter((ch) => ch.step === "Stats").every((ch) => ch.ok)) emit("character:stats");
  };
  return (
    <PracticeLibrary>
      <div className="learn-gear learn-creator">
        <CharacterCreator c={c} update={update} isGm={false} canEdit gameId="" uid="practice" checks={checks} step={step} setStep={setStep} goTab={() => setStep("summary")} />
      </div>
    </PracticeLibrary>
  );
}

export const newEnemyDraft = (): EnemyDraft => ({ name: "", rank: 9, hp: 60, stagger: 20, justice: 1, pages: [{ ...clonePage(SAMPLE_PAGES.jab), name: "Jab" }] });

function enemyTemplate(e: EnemyDraft) {
  const t = blankNpc();
  t.name = e.name.trim() || "Practice enemy";
  t.rank = e.rank;
  t.primary = { ...t.primary, justice: e.justice };
  t.pages = e.pages.map(clonePage);
  t.deck = t.pages.map((p) => ({ pageId: p.id, copies: 6 }));
  t.overrides = { maxHp: e.hp, maxStagger: e.stagger };
  return t;
}

export function EnemyStage({ world, setWorld, emit }: GearProps) {
  const e = world.enemy!;
  const set = (patch: Partial<EnemyDraft>) => setWorld({ enemy: { ...e, ...patch } });
  const [log, setLog] = useState<string[] | null>(null);
  const [summary, setSummary] = useState("");
  const tryIt = () => {
    const p = startPractice(
      tryEnemyScenario({ id: "enemy", name: e.name.trim() || "Your enemy", side: "enemy", x: 2, y: 1, color: "#d9534f", hp: e.hp, stagger: e.stagger, justice: e.justice, rank: e.rank, pages: e.pages.filter((pg) => pg.dice.length) }),
    );
    const me = p.table.tokens.enemy;
    const them = p.table.tokens.rookie;
    setLog(practiceLog(p));
    setSummary(
      `After ${Math.min(3, p.table.combat?.round ?? 3)} rounds: ${me.name} has ${me.resources.hp}/${me.resources.maxHp} Health${me.status?.staggered ? " and is Staggered" : ""}${me.status?.knockedOut ? " and is down" : ""}. The Rookie has ${them.resources.hp}/${them.resources.maxHp} Health${them.status?.knockedOut ? " and is Knocked Out" : ""}.`,
    );
    emit("enemy:tried");
  };
  return (
    <PracticeLibrary>
      <div className="learn-gear learn-enemy">
        <div className="learn-lab-row">
          <TextField label="Name" value={e.name} onChange={(name) => set({ name })} />
          <label className="learn-field">
            <span>Rank</span>
            <select value={e.rank} onChange={(ev) => set({ rank: Number(ev.target.value) })} aria-label="Rank">
              {RANKS.map((r) => (
                <option key={r} value={r}>
                  Rank {r}
                </option>
              ))}
            </select>
          </label>
          <NumberInput label="Health" value={e.hp} min={1} max={9999} onChange={(hp) => set({ hp })} />
          <NumberInput label="Stagger Resist" value={e.stagger} min={1} max={999} onChange={(stagger) => set({ stagger })} />
          <NumberInput label="Justice (Speed)" value={e.justice} min={0} max={20} onChange={(justice) => set({ justice })} />
        </div>
        <h3 className="learn-sub">Pages</h3>
        <div className="learn-enemy-pages">
          {e.pages.map((p) => (
            <PageEditor key={p.id} page={p} onChange={(np) => set({ pages: e.pages.map((x) => (x.id === np.id ? np : x)) })} onRemove={e.pages.length > 1 ? () => set({ pages: e.pages.filter((x) => x.id !== p.id) }) : undefined} />
          ))}
        </div>
        <div className="row wrap">
          <button type="button" onClick={() => set({ pages: [...e.pages, { ...blankPage("basic"), name: "New Page" }] })}>
            Add a Page
          </button>
          <button type="button" className="primary" onClick={tryIt}>
            Try it
          </button>
          <KeepIt
            what="enemy"
            save={async (gameId) => {
              await setDoc(doc(collection(db, "games", gameId, "enemies")), { ...enemyTemplate(e), updatedAt: Date.now() });
            }}
          />
        </div>
        {log && (
          <section className="learn-log" aria-label="How it went">
            <p className="learn-callout">{summary}</p>
            <details>
              <summary>Full log</summary>
              <ul className="learn-log-lines">
                {log.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </details>
          </section>
        )}
      </div>
    </PracticeLibrary>
  );
}
