import { ImageOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { deleteDoc, doc, setDoc } from "firebase/firestore";
import type { NpcTemplate, Page } from "../../shared/character.ts";
import { isGameGm } from "../../shared/gms.ts";
import { cleanLibraryPage, filterPages, type LibraryPage } from "../../shared/pageLibrary.ts";
import { normalizeNpc, npcPages } from "../../shared/ruleset.ts";
import type { GameDoc } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { CsvImport } from "../components/CsvImport.tsx";
import { EffectLibraryContext, useLibraryValue } from "../components/effects/library.tsx";
import { EquipmentTab } from "../components/equipment/EquipmentTab.tsx";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { ArtPicker, PageCardEditor, PvCard, TypeIcon } from "../components/player/LorCard.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, PageHeader, gameCrumbs } from "../components/shell/GameShell.tsx";
import { NewButton } from "../components/shell/NewButton.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { db, friendlyError } from "../firebase.ts";

const SAVE_DELAY_MS = 500;
type Tab = "equipment" | "library" | "art" | "import";
const TABS: Tab[] = ["equipment", "library", "art", "import"];

/** Edits one library Page, saving shortly after each change. */
function LibraryPageEditor({ gameId, page, onDeleted, onDone }: { gameId: string; page: LibraryPage; onDeleted: () => void; onDone: () => void }) {
  const [p, setP] = useState(page);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) setP(page);
  }, [page]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const update = (edited: Page) => {
    // The editor hands back the whole Page; a field it took off (a Mass Attack's limit, an Instant range) stays off.
    const next: LibraryPage = { ...p, ...edited };
    for (const k of ["maxTargets", "instantRange"] as const) if (!(k in edited)) delete next[k];
    setP(next);
    dirty.current = true;
    setStatus("Saving…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await setDoc(doc(db, "games", gameId, "pages", page.id), cleanLibraryPage({ ...next, id: page.id }));
        dirty.current = false;
        setStatus("Saved");
      } catch (err) {
        setStatus(friendlyError(err));
      }
    }, SAVE_DELAY_MS);
  };
  return (
    <div className="item-editor">
      <PageCardEditor
        page={p}
        artFolder={`games/${gameId}/assets/pages`}
        context={{ chips: ["Game Page library", "Copy it onto any character from the Character editor"] }}
        status={status}
        onDone={onDone}
        doneLabel="Back to all Pages"
        onChange={update}
        onRemove={async () => {
          clearTimeout(timer.current);
          await deleteDoc(doc(db, "games", gameId, "pages", page.id));
          onDeleted();
        }}
      />
      {p.credit && <p className="muted small">{p.credit}</p>}
    </div>
  );
}

/**
 * The Equipment library: every Weapon and Armor in the game, the library's own and those on
 * characters, edited in place, imported from a file or exported (shared/equipmentLibrary.ts). It took
 * the Page library's place, which lives on in its Pages tab: Combat Pages the GM keeps to copy onto
 * characters from the Character editor, their art in bulk, and spreadsheet imports.
 */
export function EquipmentLibrary({ initialTab }: { initialTab?: Tab }) {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  // Weapons & Armor (/equipment) and Pages (/pages) are two places on the game rail; the Pages side
  // has three tabs of its own (?tab=art, ?tab=import). The address decides, so the rail and the tabs agree.
  const loc = useLocation();
  const navigate = useNavigate();
  const asked = new URLSearchParams(loc.search).get("tab") as Tab;
  const onPagesPath = loc.pathname.endsWith("/pages");
  const tab: Tab = TABS.includes(asked) && (asked !== "equipment" || !onPagesPath) ? (onPagesPath && asked === "equipment" ? "library" : asked) : onPagesPath ? "library" : (initialTab ?? "equipment");
  const setTab = (k: Tab) => navigate(k === "equipment" ? `/games/${id}/equipment` : k === "library" ? `/games/${id}/pages` : `/games/${id}/pages?tab=${k}`, { replace: true });
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  // Pages are read only on the tabs that show them.
  const pages = useCollection<LibraryPage>(isGm && tab !== "equipment" ? `games/${id}/pages` : null);
  // Dice effects and On Use effects are slotted from the effect library on both tabs that edit Pages.
  const effects = useLibraryValue(isGm && (tab === "equipment" || tab === "library") ? id : "", user?.id, isGm);
  // ?open=<id> (from the Campaign library) opens that Page straight away.
  const [selected, setSelected] = useState<string | null>(() => (tab === "library" ? new URLSearchParams(location.search).get("open") : null));
  const [search, setSearch] = useState("");
  const [missingArt, setMissingArt] = useState(false);
  const [message, setMessage] = useState("");

  if (game.loading) return <PageLoader />;
  if (!isGm) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only the GM can see the Equipment library.</p>
          <Link to={`/games/${id}`}>Back to the game</Link>
        </main>
      </>
    );
  }
  const list = filterPages(Object.values(pages ?? {}), search, missingArt);
  const current = selected ? pages?.[selected] : undefined;
  const create = async () => {
    const p = cleanLibraryPage({ name: "New Page", dice: [{ kind: "slash", sides: 4, basePower: 2 }] });
    try {
      await setDoc(doc(db, "games", id, "pages", p.id), p);
      setSelected(p.id);
      setMissingArt(false);
    } catch (e) {
      setMessage(friendlyError(e));
    }
  };

  return (
    <>
      <GameShell gameId={id}>
      <main className="items-page page-library">
        <PageHeader
          crumbs={gameCrumbs(id, game.data!.name, "Prep")}
          title={tab === "equipment" ? PLACE_NAMES.equipment : PLACE_NAMES.pages}
          description={
            tab === "equipment"
              ? "Every Weapon and Armor in this game, in the library and on characters. Edit any of them here, import them from a file, or give the library's to a character."
              : "Combat Pages you keep for this game. Add copies to any character from the Character editor, give every Page its art, or import a spreadsheet."
          }
          actions={tab === "equipment" ? <span className="page-head-slot" ref={setActionsSlot} /> : <NewButton label="New Page" choices={[{ label: "Page", onPick: () => void (setTab("library"), create()) }]} />}
        >
          {message && (
            <p className="muted" role="status">
              {message}
            </p>
          )}
        </PageHeader>
        {tab !== "equipment" && (
          <nav className="tabs" role="tablist" aria-label="Pages">
            {(
              [
                ["library", "All Pages"],
                ["art", "Art for every Page"],
                ["import", "Spreadsheet import"],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={"tab" + (tab === k ? " active" : "")} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </nav>
        )}

        {tab === "equipment" && (
          <EffectLibraryContext.Provider value={effects}>
            <EquipmentTab gameId={id} game={game.data!} actionsSlot={actionsSlot} />
          </EffectLibraryContext.Provider>
        )}
        {tab === "library" &&
          (current ? (
            // An open Page takes the whole tab, so its form has the room; "Back to all Pages" returns to the grid.
            <EffectLibraryContext.Provider value={effects}>
              <LibraryPageEditor key={current.id} gameId={id} page={current} onDeleted={() => setSelected(null)} onDone={() => setSelected(null)} />
            </EffectLibraryContext.Provider>
          ) : (
            <div className="library-pages">
              <div className="row wrap library-filters">
                <input type="search" aria-label="Search Pages" placeholder="Search names and effects" value={search} onChange={(e) => setSearch(e.target.value)} />
                <label className="me-check">
                  <input type="checkbox" checked={missingArt} onChange={(e) => setMissingArt(e.target.checked)} /> Only Pages without art
                </label>
              </div>
              <div className="library-grid">
                {list.map((p) => (
                  <PvCard key={p.id} page={p} size="hand" selected={p.id === selected} onClick={() => setSelected(p.id)} />
                ))}
              </div>
              {pages && Object.keys(pages).length === 0 && <p className="muted small">No Pages yet. Make one, import a spreadsheet, or save a character's Page here from the Character editor.</p>}
            </div>
          ))}
        {tab === "art" && <ArtForEveryPage gameId={id} pages={pages} />}
        {tab === "import" && <CsvImport gameId={id} pages={pages} />}
      </main>
      </GameShell>
    </>
  );
}

/**
 * "Make art for all my Pages": every Page in the library and on the GM's characters that has no art
 * yet, each with its art slot. Art is framed to the card's 4:3 shape before it's uploaded, exactly
 * as the card shows it.
 */
function ArtForEveryPage({ gameId, pages }: { gameId: string; pages: Record<string, LibraryPage> | undefined }) {
  const npcs = useCollection<NpcTemplate>(`games/${gameId}/enemies`);
  const [all, setAll] = useState(false);
  const [error, setError] = useState("");
  const folder = `games/${gameId}/assets/pages`;
  const libraryPages = filterPages(Object.values(pages ?? {}), "", !all);
  const characterPages = Object.entries(npcs ?? {})
    .map(([nid, raw]) => [nid, normalizeNpc(raw)] as const)
    .flatMap(([nid, t]) => npcPages(t).filter((s) => all || !s.page.image).map((s) => ({ nid, t, page: s.page, from: s.from })));

  const setLibraryArt = (p: LibraryPage, image: string | undefined) =>
    setDoc(doc(db, "games", gameId, "pages", p.id), cleanLibraryPage({ ...p, image })).catch((e) => setError(friendlyError(e)));
  const setCharacterArt = (nid: string, t: NpcTemplate, pageId: string, image: string | undefined) => {
    const art = (p: Page) => (p.id === pageId ? (image ? { ...p, image } : (({ image: _i, ...rest }) => rest)(p)) : p);
    const next: NpcTemplate = {
      ...t,
      pages: t.pages.map(art),
      weapons: t.weapons.map((w) => ({ ...w, pages: w.pages.map(art) })),
      armor: t.armor ? { ...t.armor, pages: t.armor.pages.map(art) } : null,
      updatedAt: Date.now(),
    };
    return setDoc(doc(db, "games", gameId, "enemies", nid), next).catch((e) => setError(friendlyError(e)));
  };

  const card = (key: string, page: Page, where: string, onArt: (image: string | undefined) => void) => (
    <li key={key} className="art-batch-card">
      <ArtPicker folder={folder} image={page.image} fallback={<TypeIcon type={page.type} />} onChange={onArt} />
      <strong>{page.name || "Unnamed Page"}</strong>
      <span className="muted small">{where}</span>
    </li>
  );

  return (
    <section className="art-batch">
      <div className="row wrap">
        <label className="me-check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show Pages that already have art
        </label>
        {error && <span className="error small">{error}</span>}
      </div>
      <p className="muted small">Tap a card's art to pick a picture. You frame it to the card's shape before it uploads, so what you see is what the card shows.</p>
      <h2>Saved Pages</h2>
      {pages && libraryPages.length === 0 && (
        <p className="muted small">
          <ImageOff aria-hidden="true" className="inline-icon" /> {all ? "No saved Pages yet." : "Every saved Page has art."}
        </p>
      )}
      <ul className="plain art-batch-grid">{libraryPages.map((p) => card(p.id, p, "Saved Page", (image) => setLibraryArt(p, image)))}</ul>
      <h2>Your characters' Pages</h2>
      {npcs && characterPages.length === 0 && <p className="muted small">{all ? "Your characters have no Pages yet." : "Every character's Page has art."}</p>}
      <ul className="plain art-batch-grid">
        {characterPages.map(({ nid, t, page, from }) => card(`${nid}-${page.id}`, page, `${t.name || "Unnamed"}${from ? ` · ${from}` : ""}`, (image) => setCharacterArt(nid, t, page.id, image)))}
      </ul>
    </section>
  );
}
