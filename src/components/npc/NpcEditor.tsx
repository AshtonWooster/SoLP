import { X } from "lucide-react";
import { filterPages, type LibraryPage, pageFromLibrary, pageToLibrary } from "../../../shared/pageLibrary.ts";
import { TokenMakerButton } from "../TokenMaker.tsx";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { doc, setDoc } from "firebase/firestore";
import type { Character, ItemTemplate, NpcTemplate, Page, ResistanceSet } from "../../../shared/character.ts";
import { linkLibrary } from "../../../shared/effects.ts";
import { isShown, SHEET_PARTS, showPart } from "../../../shared/secrets.ts";
import type { NpcFolders } from "../../../shared/npcFolders.ts";
import type { StatFormulas } from "../../../shared/formulas.ts";
import { useCollection, useStatFormulas } from "../../api.ts";
import { Link } from "react-router-dom";
import {
  blankPage,
  cloneAugment,
  cloneEquipment,
  clonePage,
  npcPages,
  npcStats,
  PRIMARY_STATS,
  RANKS,
  secondaryStatsFor,
} from "../../../shared/ruleset.ts";
import { db, friendlyError } from "../../firebase.ts";
import { DeckRow, type Peek, PageHoverCard } from "../DeckTab.tsx";
import { AugmentTab } from "../creator/AugmentTab.tsx";
import { ProficienciesTab } from "../creator/ProficienciesTab.tsx";
import { useLibrary } from "../effects/library.tsx";
import { EquipmentStudio, PageEditor } from "../EquipmentEditor.tsx";
import { NumberInput, Stepper } from "../Fields.tsx";
import { ImageUpload } from "../ImageUpload.tsx";
import { ResistanceGrid, SecondaryStatIcon, StatIcon } from "../LorIcons.tsx";
import { InventoryTab } from "../items/InventoryTab.tsx";
import { PEEK_WIDTH } from "../peek.ts";
import { PvCard } from "../player/LorCard.tsx";
import { type GearEntry, GearLibrary } from "./GearLibrary.tsx";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { HouseRule } from "../HouseRule.tsx";
import { LooksEditor } from "../TokenLooks.tsx";
import { BehaviorEditor } from "./BehaviorEditor.tsx";
import { PhasesEditor } from "./PhasesEditor.tsx";

const SAVE_DELAY_MS = 600;
const TABS = [
  ["profile", "Profile"],
  ["augment", "Augment"],
  ["proficiencies", "Proficiencies"],
  ["loadout", "Weapons & Armor"],
  ["deck", "Combat Deck"],
  ["inventory", "Inventory"],
] as const;
type Tab = (typeof TABS)[number][0];
type Update = (fn: (d: NpcTemplate) => void) => void;

const RESOURCES = [
  ["maxHp", "Health", "rb-hp"],
  ["maxStagger", "Stagger Resist", "rb-stagger"],
  ["maxSanity", "Sanity", "rb-sanity"],
  ["maxLight", "Light", "rb-light"],
] as const;

/** Loads nothing itself: edits a template held by the caller, saving shortly after each change. */
function useNpcSave(gameId: string, id: string, template: NpcTemplate) {
  const [t, setT] = useState(template);
  const [status, setStatus] = useState("");
  const latest = useRef(template);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Follow changes from elsewhere unless there are unsaved local edits.
  useEffect(() => {
    if (dirty.current) return;
    latest.current = template;
    setT(template);
  }, [template]);
  const write = async () => {
    try {
      await setDoc(doc(db, "games", gameId, "enemies", id), { ...latest.current, updatedAt: Date.now() });
      dirty.current = false;
      setStatus("Saved");
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (dirty.current) void write();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const update: Update = (fn) => {
    const next = structuredClone(latest.current);
    fn(next);
    latest.current = next;
    setT(next);
    dirty.current = true;
    setStatus("Saving…");
    clearTimeout(timer.current);
    timer.current = setTimeout(write, SAVE_DELAY_MS);
  };
  return { t, update, status };
}

/** A resource worked out from Rank and Stats, which the GM can override. */
function ResourceOverride({ label, cls, calculated, override, onChange }: { label: string; cls: string; calculated: number; override?: number; onChange: (v: number | undefined) => void }) {
  return (
    <div className={`rb-box npc-res ${cls}${override !== undefined ? " overridden" : ""}`}>
      <span className="rb-label">{label}</span>
      <NumberInput label={label} value={override ?? calculated} min={1} onChange={(n) => onChange(Math.max(1, Math.round(n)))} />
      {override !== undefined ? (
        <button type="button" className="link small" onClick={() => onChange(undefined)} title={`Back to ${calculated} from Rank and Stats`}>
          Reset to {calculated}
        </button>
      ) : (
        <span className="muted small">from Stats</span>
      )}
    </div>
  );
}

/** Damage and Stagger resistances: the Armor's, unless the GM typed over them. */
function ResistanceOverride({ t, update, formulas }: { t: NpcTemplate; update: Update; formulas: StatFormulas }) {
  const s = npcStats(t, formulas);
  const overridden = !!(t.overrides.resistances || t.overrides.staggerResistances);
  return (
    <div className="npc-resist">
      <div className="row-between">
        <span className="muted small">Resistances</span>
        {overridden ? (
          <button type="button" className="link small" onClick={() => update((d) => void (delete d.overrides.resistances, delete d.overrides.staggerResistances))}>
            Use the Armor's
          </button>
        ) : (
          <span className="muted small">{t.armor ? `from ${t.armor.name || "Armor"}` : "no Armor"}</span>
        )}
      </div>
      <ResistanceGrid
        resistances={s.resistances}
        staggerResistances={s.staggerResistances}
        labelFor={(field, k) => `${field === "resistances" ? "Damage" : "Stagger"} resistances ${k}`}
        onChange={(field, r) => update((d) => void (d.overrides[field] = r))}
      />
    </div>
  );
}

function ProfileTab({ t, update, gameId, folders }: { t: NpcTemplate; update: Update; gameId: string; folders: NpcFolders }) {
  const formulas = useStatFormulas(gameId);
  const s = npcStats(t, formulas);
  return (
    <div className="npc-profile">
      <section className="npc-id panel">
        <div className="npc-id-top">
          <ImageUpload
            folder={`games/${gameId}/assets/enemies`}
            kind="portrait"
            label="Portrait"
            ring={t.color}
            value={t.portrait}
            onChange={(url) => update((d) => void (url ? (d.portrait = url) : delete d.portrait))}
          />
          <div className="npc-id-facts">
            <TokenMakerButton
              folder={`games/${gameId}/assets/enemies`}
              defaultColor={t.color}
              onMade={(url) => update((d) => void (d.portrait = url))}
            />
            <div className="row wrap">
              <select aria-label="Rank" value={t.rank} onChange={(e) => update((d) => void (d.rank = Number(e.target.value)))}>
                {RANKS.map((r) => (
                  <option key={r} value={r}>
                    Rank {r}
                  </option>
                ))}
              </select>
              <label className="inline small" title="Token color: the ring around the portrait">
                <input type="color" aria-label="Token color" value={t.color} onChange={(e) => update((d) => void (d.color = e.target.value))} />
                Token
              </label>
            </div>
            {Object.keys(folders).length > 0 && (
              <label className="inline small npc-folder-pick">
                Folder
                <select aria-label="Folder" value={t.folder && folders[t.folder] ? t.folder : ""} onChange={(e) => update((d) => void (e.target.value ? (d.folder = e.target.value) : delete d.folder))}>
                  <option value="">No folder</option>
                  {Object.entries(folders)
                    .sort((a, b) => a[1].name.localeCompare(b[1].name))
                    .map(([fid, f]) => (
                      <option key={fid} value={fid}>
                        {f.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
        </div>
        <LooksEditor
          folder={`games/${gameId}/assets/enemies`}
          looks={t.looks}
          portrait={t.portrait}
          onChange={(looks) => update((d) => void (looks.length ? (d.looks = looks) : delete d.looks))}
        />
        <label className="field">
          <span>GM notes</span>
          <textarea aria-label="GM notes" value={t.notes} placeholder="Tactics, motives, where they turn up…" onChange={(e) => update((d) => void (d.notes = e.target.value))} />
        </label>
        <fieldset className="secrets-editor npc-secrets">
          <legend>Shown to players</legend>
          <span className="muted small">Players see only what's ticked. Copies you place start with these; change each copy from its token on the GM screen.</span>
          {SHEET_PARTS.map((p) => (
            <label className="secret-row" key={p.key} title={p.hint}>
              <input type="checkbox" checked={isShown(t, p.key)} onChange={(e) => update((d) => void (d.secret = showPart(d.secret, p.key, e.target.checked)))} />
              <span>{p.label}</span>
            </label>
          ))}
        </fieldset>
        <BehaviorEditor t={t} update={update} />
        <PhasesEditor gameId={gameId} t={t} update={update} />
      </section>

      <div className="npc-numbers">
        <section className="stat-panel">
          <header>
            <h3>Stats</h3>
            <span className="muted small">Set freely: no point budget for GM characters</span>
          </header>
          <div className="npc-stat-grid">
            {PRIMARY_STATS.map((st) => (
              <div className="primary-tile" key={st.key}>
                <span className="tile-name">
                  <StatIcon stat={st.key} /> {st.label}
                </span>
                <span className="tile-value">{t.primary[st.key]}</span>
                <span className="muted small">{st.effect}</span>
                <Stepper label={st.label} value={t.primary[st.key]} max={99} onChange={(n) => update((d) => void (d.primary[st.key] = n))} />
              </div>
            ))}
          </div>
          {secondaryStatsFor(t.secondary).map((st) => (
            <div className="stat-row" key={st.key}>
              <div>
                <strong>
                  <SecondaryStatIcon stat={st.key} /> {st.label}
                  {st.houseRule && <HouseRule />}
                </strong>
                <div className="muted small">{st.effect}</div>
              </div>
              <Stepper label={st.label} value={t.secondary[st.key] ?? 0} max={99} onChange={(n) => update((d) => void (d.secondary[st.key] = n))} />
            </div>
          ))}
        </section>
        <section className="stat-panel">
          <header>
            <h3>Resources</h3>
            <span className="muted small">Type a number to override</span>
          </header>
          <div className="npc-res-grid">
            {RESOURCES.map(([key, label, cls]) => (
              <ResourceOverride
                key={key}
                label={label}
                cls={cls}
                calculated={s.calculated[key]}
                override={t.overrides[key]}
                onChange={(v) => update((d) => void (v === undefined ? delete d.overrides[key] : (d.overrides[key] = v)))}
              />
            ))}
            <div className="rb-box rb-speed">
              <span className="rb-label">Speed</span>
              <span className="rb-val">1d6+{t.primary.justice}</span>
            </div>
          </div>
          <ResistanceOverride t={t} update={update} formulas={formulas} />
        </section>
      </div>
    </div>
  );
}

function LoadoutTab({ t, update, gameId, gear }: { t: NpcTemplate; update: Update; gameId: string; gear: GearEntry[] }) {
  const [message, setMessage] = useState("");
  const copies = (pageId: string) => t.deck.find((e) => e.pageId === pageId)?.copies ?? 0;
  const setCopies = (pageId: string, n: number) =>
    update((d) => {
      d.deck = [...d.deck.filter((e) => e.pageId !== pageId), ...(n > 0 ? [{ pageId, copies: n }] : [])];
    });
  const pick = (e: GearEntry) => {
    update((d) => {
      if (e.kind === "augment") d.augment = cloneAugment(e.augment);
      else if (e.kind === "weapon") d.weapons.push(cloneEquipment(e.item));
      else if (e.kind === "armor") d.armor = cloneEquipment(e.item);
    });
    setMessage(e.kind === "weapon" ? `Added ${e.name}.` : `${e.kind === "augment" ? "Augment" : "Armor"} is now ${e.name}.`);
  };
  return (
    <div className="npc-loadout">
      <div className="npc-loadout-main">
        <section className="sheet-section" id="equipment">
          <h2>Weapons and Armor</h2>
          <p className="muted small">Use − and + under a Page to put copies in this character's Combat Deck.</p>
          <EquipmentStudio
            weapons={t.weapons}
            armor={t.armor}
            characterRank={t.rank}
            artFolder={`games/${gameId}/assets/pages`}
            canAddWeapon
            onWeapons={(w) => update((d) => void (d.weapons = w))}
            onArmor={(a) => update((d) => void (d.armor = a))}
            deck={{ copies, max: () => 99, set: setCopies, locked: false }}
            where={`${t.name || "this character"}'s`}
          />
        </section>
      </div>
      <aside className="npc-loadout-side">
        {message && (
          <p className="muted small" role="status">
            {message}
          </p>
        )}
        <GearLibrary
          title="Reuse gear"
          hint="Augments, Weapons and Armor from your characters and your players'. Picking one copies it here, so editing it won't change the original."
          entries={gear}
          kinds={["weapon", "armor"]}
          onPick={pick}
        />
      </aside>
    </div>
  );
}

/** The Augment with its Passives, picked from the game's shared effect library, and Augments to reuse. */
function AugmentNpcTab({ t, update, gear }: { t: NpcTemplate; update: Update; gear: GearEntry[] }) {
  const lib = useLibrary();
  const [message, setMessage] = useState("");
  return (
    <div className="npc-loadout">
      <div className="npc-loadout-main">
        <AugmentTab c={linkLibrary(t, lib?.library)} update={update as (fn: (d: Character) => void) => void} npc />
      </div>
      <aside className="npc-loadout-side">
        {message && (
          <p className="muted small" role="status">
            {message}
          </p>
        )}
        <GearLibrary
          title="Reuse an Augment"
          hint="Augments from your characters and your players'. Picking one copies it here, so editing it won't change the original."
          entries={gear}
          kinds={["augment"]}
          onPick={(e) => {
            if (e.kind !== "augment") return;
            update((d) => void (d.augment = cloneAugment(e.augment)));
            setMessage(`Augment is now ${e.name}.`);
          }}
        />
      </aside>
    </div>
  );
}

/** Puts an edited Page back where it lives: the character's own Pages, or a Weapon or Armor. */
function replacePage(d: NpcTemplate, np: Page) {
  const swap = (pages: Page[]) => pages.map((p) => (p.id === np.id ? np : p));
  d.pages = swap(d.pages);
  d.weapons = d.weapons.map((w) => ({ ...w, pages: swap(w.pages) }));
  if (d.armor) d.armor = { ...d.armor, pages: swap(d.armor.pages) };
}

function DeckTab({ t, update, gameId, gear }: { t: NpcTemplate; update: Update; gameId: string; gear: GearEntry[] }) {
  const [peek, setPeek] = useState<Peek>(null);
  const [open, setOpen] = useState<string | null>(null);
  const sources = npcPages(t);
  const copies = (pageId: string) => t.deck.find((e) => e.pageId === pageId)?.copies ?? 0;
  const setCopies = (pageId: string, n: number) =>
    update((d) => {
      const at = d.deck.findIndex((e) => e.pageId === pageId);
      if (at >= 0) d.deck[at].copies = n;
      else d.deck.push({ pageId, copies: n });
      d.deck = d.deck.filter((e) => e.copies > 0);
    });
  const total = sources.reduce((n, s) => n + copies(s.page.id), 0);
  const openSource = sources.find((x) => x.page.id === open);
  const openPage = openSource?.page;
  const openFrom = openSource?.from;

  return (
    <div className="npc-deck-tab">
      <div className="inv-tab">
        <aside className="inv-list" aria-label="Combat Deck">
          <div className="inv-head">
            <h3>Combat Deck</h3>
            <span className="muted">{total} Pages</span>
          </div>
          <p className="muted small">No size limit. GM characters draw 3 to start and 1 each Upkeep.</p>
          {total === 0 && <div className="inv-row empty">{sources.length ? "Empty: in play it uses one of each Page" : "No Pages yet"}</div>}
          {sources
            .filter(({ page }) => copies(page.id) > 0)
            .map(({ page, from }) => (
              <DeckRow
                key={page.id}
                page={page}
                copies={copies(page.id)}
                note={from ? `on ${from}` : undefined}
                onPeek={setPeek}
                controls={
                  <>
                    <button type="button" className="icon" aria-label={`One less ${page.name || "page"}`} onClick={() => setCopies(page.id, copies(page.id) - 1)}>
                      −
                    </button>
                    <button type="button" className="icon" aria-label={`One more ${page.name || "page"}`} onClick={() => setCopies(page.id, copies(page.id) + 1)}>
                      +
                    </button>
                    <button type="button" className="icon" aria-label={`Take ${page.name || "page"} out of the deck`} onClick={() => setCopies(page.id, 0)}>
                      <X aria-hidden="true" />
                    </button>
                  </>
                }
              />
            ))}
        </aside>
        <div className="npc-pages">
          <section className="sheet-section">
            <h2>Pages</h2>
            <p className="muted small">Tap a Page to edit it on the left. Use − and + under a Page to set its copies in the deck. Own Pages aren't on a Weapon or Armor, like a beast's claws.</p>
            <div className="equip-studio npc-page-studio">
              <div className="equip-editor">
                {openPage ? (
                  <PageEditor
                    key={openPage.id}
                    page={openPage}
                    artFolder={`games/${gameId}/assets/pages`}
                    context={{ chips: [openFrom ? `On ${openFrom}` : "Own Page, not on a Weapon", `${copies(openPage.id)} in its Combat Deck`] }}
                    onDone={() => setOpen(null)}
                    doneLabel="Close"
                    onChange={(np) => update((d) => replacePage(d, np))}
                    onRemove={
                      openFrom
                        ? undefined
                        : () => {
                            update((d) => {
                              d.pages = d.pages.filter((p) => p.id !== openPage.id);
                              d.deck = d.deck.filter((e) => e.pageId !== openPage.id);
                            });
                            setOpen(null);
                          }
                    }
                  />
                ) : (
                  <p className="muted equip-empty">Tap a Page to edit it here, or + to make one.</p>
                )}
                {openFrom && <p className="muted small">On {openFrom}. Remove it on the Weapons &amp; Armor tab.</p>}
              </div>
              <div>
                {sources.some((x) => x.from) && (
                  <>
                    <h4>From equipment</h4>
                    <div className="npc-own-pages">
                      {sources
                        .filter((x) => x.from)
                        .map(({ page, from }) => (
                          <div key={page.id} className={"thumb-wrap" + (copies(page.id) ? " in-deck" : "")}>
                            <PvCard page={page} size="thumb" selected={page.id === open} onClick={() => setOpen(page.id === open ? null : page.id)} />
                            <span className="muted small thumb-from">{from}</span>
                            <Stepper label={`copies of ${page.name || "page"}`} value={copies(page.id)} max={99} onChange={(n) => setCopies(page.id, n)} />
                          </div>
                        ))}
                    </div>
                  </>
                )}
                <h4>Own Pages</h4>
                <div className="npc-own-pages">
                  {t.pages.map((p) => (
                    <div key={p.id} className={"thumb-wrap" + (copies(p.id) ? " in-deck" : "")}>
                      <PvCard page={p} size="thumb" selected={p.id === open} onClick={() => setOpen(p.id === open ? null : p.id)} />
                      <Stepper label={`copies of ${p.name || "page"}`} value={copies(p.id)} max={99} onChange={(n) => setCopies(p.id, n)} />
                    </div>
                  ))}
                  <button
                    type="button"
                    className="equip-add-page"
                    aria-label="New Page"
                    onClick={() => {
                      const page = { ...blankPage("basic"), name: `Attack ${t.pages.length + 1}` };
                      update((d) => {
                        d.pages.push(page);
                        d.deck.push({ pageId: page.id, copies: 1 });
                      });
                      setOpen(page.id);
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </section>
          <PageLibraryPicker
            gameId={gameId}
            openPage={openPage}
            onPick={(page) =>
              update((d) => {
                d.pages.push(page);
                d.deck.push({ pageId: page.id, copies: 1 });
              })
            }
          />
          <GearLibrary
            title="Reuse Pages"
            hint="Tap a Page to copy it into this character's own Pages, with one copy in the deck."
            entries={gear}
            kinds={["page"]}
            onPick={(e) => {
              if (e.kind !== "page") return;
              const page = clonePage(e.page);
              update((d) => {
                d.pages.push(page);
                d.deck.push({ pageId: page.id, copies: 1 });
              });
            }}
          />
        </div>
      </div>
      {peek &&
        createPortal(
          <div className="inv-peek" style={{ top: peek.top, left: peek.left, width: PEEK_WIDTH }} aria-hidden="true">
            <PageHoverCard page={peek.page} />
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Everything about one GM character, in tabs. */
export function NpcEditor({
  gameId,
  id,
  template,
  gear,
  items,
  onExport,
  onDuplicate,
  onDelete,
  folders,
}: {
  folders: NpcFolders;
  gameId: string;
  id: string;
  template: NpcTemplate;
  gear: GearEntry[];
  items: Record<string, ItemTemplate> | undefined;
  onExport: (t: NpcTemplate) => void;
  onDuplicate: (t: NpcTemplate) => void;
  onDelete: () => void;
}) {
  const { t, update, status } = useNpcSave(gameId, id, template);
  const lib = useLibrary();
  const [tab, setTab] = useState<Tab>("profile");
  return (
    <div className="npc-editor">
      <div className="npc-editor-head">
        <div className="npc-editor-title">
          <input className="npc-name-input" aria-label="Name" placeholder="Name this character" size={Math.max(12, t.name.length + 1)} value={t.name} onChange={(e) => update((d) => void (d.name = e.target.value))} />
          <span className={status === "Saved" ? "ok-text small" : "muted small"}>{status}</span>
        </div>
        <div className="row wrap">
          <button type="button" onClick={() => onExport(t)}>
            Export
          </button>
          <button type="button" onClick={() => onDuplicate(t)}>
            Duplicate
          </button>
          <ConfirmButton className="danger" confirmLabel="Delete?" confirmHint="Copies already on the map stay" ms={3000} onConfirm={onDelete}>
            Delete
          </ConfirmButton>
        </div>
      </div>
      <nav className="tabs" role="tablist">
        {TABS.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "tab active" : "tab"} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "profile" && <ProfileTab t={t} update={update} gameId={gameId} folders={folders} />}
      {tab === "augment" && <AugmentNpcTab t={t} update={update} gear={gear} />}
      {tab === "proficiencies" && <ProficienciesTab c={linkLibrary(t, lib?.library)} update={update as (fn: (d: Character) => void) => void} npc />}
      {tab === "loadout" && <LoadoutTab t={linkLibrary(t, lib?.library)} update={update} gameId={gameId} gear={gear} />}
      {tab === "deck" && <DeckTab t={t} update={update} gameId={gameId} gear={gear} />}
      {tab === "inventory" && (
        <section className="npc-inventory" id="inventory">
          <InventoryTab c={t} library={items} gameId={gameId} isGm canEdit update={update} />
        </section>
      )}
    </div>
  );
}

/** Copy Pages from the game's Page library onto this character, or save the open Page there. */
function PageLibraryPicker({ gameId, openPage, onPick }: { gameId: string; openPage?: Page; onPick: (page: Page) => void }) {
  const library = useCollection<LibraryPage>(`games/${gameId}/pages`);
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const list = filterPages(Object.values(library ?? {}) as LibraryPage[], search);
  const save = () => {
    if (!openPage) return;
    const lp = pageToLibrary(openPage);
    setDoc(doc(db, "games", gameId, "pages", lp.id), lp)
      .then(() => setNote(`Saved ${lp.name} to the Equipment library.`))
      .catch((e) => setNote(friendlyError(e)));
  };
  return (
    <section className="sheet-section gear-library">
      <h2>Saved Pages</h2>
      <p className="muted small">
        Tap a Page to copy it into this character's own Pages, with one copy in the deck. <Link to={`/games/${gameId}/equipment?tab=library`}>Open the saved Pages ↗</Link>
      </p>
      <div className="row wrap">
        {Object.keys(library ?? {}).length > 6 && <input type="search" aria-label="Search saved Pages" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />}
        {openPage && (
          <button type="button" onClick={save} title="Keep a copy of the open Page in the Equipment library, to give other characters">
            Save “{openPage.name || "this Page"}” to the Equipment library
          </button>
        )}
        {note && (
          <span className="muted small" role="status">
            {note}
          </span>
        )}
      </div>
      {library && list.length === 0 && <p className="muted small">{Object.keys(library).length ? "No Pages match." : "No saved Pages yet."}</p>}
      <div className="npc-own-pages">
        {list.map((lp) => (
          <PvCard key={lp.id} page={lp} size="thumb" onClick={() => onPick(pageFromLibrary(lp as LibraryPage))} />
        ))}
      </div>
    </section>
  );
}
