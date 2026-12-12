import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { collection, deleteDoc, deleteField, doc, getDocs, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import type { InventoryItem, ItemTemplate } from "../../shared/character.ts";
import { blankTemplate, cleanTemplate, ITEM_KINDS } from "../../shared/ruleset.ts";
import { type GameDoc, playersCanCreateEffects, playersCanCreateItems, proficienciesNeedApproval } from "../../shared/types.ts";
import { useAuth, useCollection, useDoc } from "../api.ts";
import { RecipeBook } from "../components/items/RecipeBook.tsx";
import { ItemCard, ItemCardEditor } from "../components/items/ItemCard.tsx";
import { RecipeEditor } from "../components/items/RecipeEditor.tsx";
import { craftingOn, recipeOf } from "../../shared/crafting.ts";
import { EffectLibraryContext, useLibraryValue } from "../components/effects/library.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, PageHeader, gameCrumbs } from "../components/shell/GameShell.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { Download, Package, Plus, Upload } from "lucide-react";
import { db, friendlyError } from "../firebase.ts";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";
import { isHidden, libraryCollection, mayHide, withoutMark } from "../../shared/hiddenLibrary.ts";
import { setLibraryHidden, useLibraryCollection } from "../hiddenLibrary.ts";
import { HideToggle } from "../components/HideToggle.tsx";
import { EmptyState } from "../components/shell/EmptyState.tsx";

const SAVE_DELAY_MS = 500;
/** The file format for sharing an item library between games. */
const EXPORT_FORMAT = "solp-items";

/** Edits one library item, saving shortly after each change. */
function TemplateEditor({
  gameId,
  id,
  template,
  onDeleted,
  needsApproval,
  mayDelete,
  hidden,
  craftLibrary,
}: {
  gameId: string;
  id: string;
  template: ItemTemplate;
  /** Hidden from players: kept in the GM-only collection (shared/hiddenLibrary.ts). */
  hidden: boolean;
  onDeleted: () => void;
  /** A player's change waits for the GM's approval ("Players can create items" is off). */
  needsApproval: boolean;
  mayDelete: boolean;
  /** With the Game setting "Crafting" on, the GM's item library: the GM writes recipes and tags (shared/crafting.ts). */
  craftLibrary?: Record<string, ItemTemplate>;
}) {
  const [t, setT] = useState(template);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);
  // Follow changes from elsewhere unless there are unsaved local edits.
  useEffect(() => {
    if (!dirty.current) setT(template);
  }, [template]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const update = (next: ItemTemplate) => {
    setT(next);
    dirty.current = true;
    setStatus("Saving…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const clean = cleanTemplate(next)!;
        if (needsApproval) clean.pending = true;
        await setDoc(doc(db, "games", gameId, libraryCollection("items", hidden), id), clean);
        dirty.current = false;
        setStatus("Saved");
      } catch (err) {
        setStatus(friendlyError(err));
      }
    }, SAVE_DELAY_MS);
  };

  return (
    <div className="item-editor">
      <span className={"save-state " + (status === "Saved" ? "saved" : "")}>{status}</span>
      <ItemCardEditor
        item={t}
        artFolder={`games/${gameId}/assets/items`}
        onChange={update}
        onRemove={
          mayDelete
            ? async () => {
                clearTimeout(timer.current);
                await deleteDoc(doc(db, "games", gameId, libraryCollection("items", hidden), id));
                onDeleted();
              }
            : undefined
        }
      />
      {craftLibrary && <RecipeEditor gameId={gameId} itemId={id} item={t} library={craftLibrary} onChange={update} />}
    </div>
  );
}

/** Adds items to this game's library in one write. */
async function addAll(gameId: string, items: ItemTemplate[]) {
  for (let i = 0; i < items.length; i += 400) {
    const batch = writeBatch(db);
    for (const t of items.slice(i, i + 400)) batch.set(doc(collection(db, "games", gameId, "items")), t);
    await batch.commit();
  }
}

/**
 * The GM's item library: every item players can put in their inventories. Items are game-specific;
 * export them to a file or copy them from another of your games to reuse them.
 */
export function Items() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  // Players make items too: straight into use when the GM lets them (game settings), otherwise for the GM to approve.
  const canOpen = isGm || (!!user && !!game.data?.members[user.id]);
  const needsApproval = !isGm && !playersCanCreateItems(game.data);
  // The GM's list includes the items hidden from players (shared/hiddenLibrary.ts).
  const items = useLibraryCollection<ItemTemplate>(canOpen ? id : null, "items", isGm);
  // The effect library, so a Usable item's dice can slot Dice effects like any Combat Page's.
  const effects = useLibraryValue(canOpen ? id : "", user?.id, isGm, playersCanCreateEffects(game.data), proficienciesNeedApproval(game.data));
  // ?open=<id> (from the Campaign library) opens that one straight away.
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("open"));
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<InventoryItem["kind"] | "all">("all");
  // The GM's recipe book (crafting on): every Schematic on one list, instead of the cards.
  const [book, setBook] = useState(false);
  const [message, setMessage] = useState("");
  const [otherGames, setOtherGames] = useState<{ id: string; name: string }[]>([]);

  // Other games you GM, to copy items from.
  useEffect(() => {
    if (!user) return;
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", user.id)))
      .then((snap) => setOtherGames(snap.docs.filter((d) => d.id !== id && isGameGm(d.data() as GameDoc, user.id)).map((d) => ({ id: d.id, name: (d.data() as GameDoc).name }))))
      .catch(() => setOtherGames([]));
  }, [user, id]);

  const list = useMemo(
    () =>
      Object.entries(items ?? {})
        .filter(([, t]) => (kind === "all" || t.kind === kind) && t.name.toLowerCase().includes(search.trim().toLowerCase()))
        .sort((a, b) => a[1].name.localeCompare(b[1].name)),
    [items, kind, search],
  );

  if (game.loading) return <PageLoader />;
  if (!canOpen) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only people in this game can see its item library.</p>
          <Link to={`/games/${id}`}>Back to the game</Link>
        </main>
      </>
    );
  }
  const current = selected && items?.[selected] ? selected : null;
  // The GM edits every item; a player only the ones they made.
  const mayEdit = (t: ItemTemplate) => isGm || t.createdBy === user!.id;
  const maker = (t: ItemTemplate) => (t.createdBy ? (game.data!.members[t.createdBy]?.displayName ?? "a former player") : "the GM");

  const create = async () => {
    const ref = doc(collection(db, "games", id, "items"));
    await setDoc(ref, { ...blankTemplate("item"), name: "New item", ...(isGm ? {} : { createdBy: user!.id }), ...(needsApproval ? { pending: true } : {}) }).catch((e) =>
      setMessage(friendlyError(e)),
    );
    setSelected(ref.id);
  };

  const approve = (tid: string) => updateDoc(doc(db, "games", id, "items", tid), { pending: deleteField() }).catch((e) => setMessage(friendlyError(e)));

  const exportItems = () => {
    const data = { format: EXPORT_FORMAT, version: 1, game: game.data!.name, items: Object.values(items ?? {}).map((t) => withoutMark(t)) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${game.data!.name.replace(/[^\w-]+/g, "_") || "items"}-items.json` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      const raw: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
      const clean = raw.map(cleanTemplate).filter((t): t is ItemTemplate => !!t && !!t.name.trim()).map(({ createdBy: _by, ...t }) => t);
      if (!clean.length) return setMessage("No items found in that file.");
      await addAll(id, clean);
      setMessage(`Imported ${clean.length} item${clean.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setMessage(err instanceof SyntaxError ? "That file isn't an item export." : friendlyError(err));
    }
  };

  const copyFrom = async (gameId: string) => {
    if (!gameId) return;
    try {
      const snap = await getDocs(collection(db, "games", gameId, "items"));
      const clean = snap.docs.map((d) => cleanTemplate(d.data())).filter((t): t is ItemTemplate => !!t).map(({ createdBy: _by, ...t }) => t);
      if (!clean.length) return setMessage("That game has no items.");
      await addAll(id, clean);
      setMessage(`Copied ${clean.length} item${clean.length === 1 ? "" : "s"} from ${otherGames.find((g) => g.id === gameId)?.name ?? "the other game"}.`);
    } catch (err) {
      setMessage(friendlyError(err));
    }
  };

  return (
    <EffectLibraryContext.Provider value={effects}>
      <GameShell gameId={id}>
      <main className="items-page">
        <PageHeader
          crumbs={gameCrumbs(id, game.data!.name, "Prep")}
          title={PLACE_NAMES.items}
          description={
            isGm
              ? "Things players carry in their inventories. Edits reach every inventory holding the item."
              : needsApproval
                ? "Make new items here. Your GM approves each new item or change before it reaches inventories. You can edit the items you made."
                : "Your GM lets players make items. Make new ones here, then add them from your Inventory. You can edit or delete the items you made."
          }
          actions={
            <>
              {isGm && otherGames.length > 0 && (
                <select aria-label="Copy items from another game" value="" onChange={(e) => copyFrom(e.target.value)}>
                  <option value="">Copy from another game…</option>
                  {otherGames.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}
              {isGm && (
                <label className="button-like quiet">
                  <Upload aria-hidden="true" />
                  Import
                  <input type="file" accept="application/json,.json" hidden aria-label="Import items file" onChange={(e) => (e.target.files?.[0] && importFile(e.target.files[0]), (e.target.value = ""))} />
                </label>
              )}
              {isGm && (
                <button type="button" className="quiet" onClick={exportItems} disabled={!items || Object.keys(items).length === 0}>
                  <Download aria-hidden="true" />
                  Export
                </button>
              )}
              <button type="button" className="go" onClick={create}>
                <Plus aria-hidden="true" />
                New item
              </button>
            </>
          }
        >
          {message && (
            <p className="muted" role="status">
              {message}
            </p>
          )}
        </PageHeader>

        <div className="equip-studio items-studio">
          <div className="equip-list">
            <div className="row wrap library-filters chip-row">
              <input aria-label="Search items" placeholder="Search items" value={search} onChange={(e) => setSearch(e.target.value)} />
              {(["all", ...ITEM_KINDS.map((k) => k.value)] as const).map((k) => (
                <button key={k} type="button" className={"chip" + (kind === k && !book ? " active" : "")} onClick={() => (setKind(k), setBook(false))}>
                  {k === "all" ? "All" : ITEM_KINDS.find((x) => x.value === k)!.label}
                </button>
              ))}
              {isGm && craftingOn(game.data) && (
                <button type="button" className={"chip" + (book ? " active" : "")} aria-pressed={book} onClick={() => setBook(!book)}>
                  Recipe book
                </button>
              )}
            </div>
            {book && items ? (
              <RecipeBook gameId={id} items={items} onOpen={setSelected} />
            ) : (
              <div className="library-grid">
                {list.map(([tid, t]) => (
                  <ItemCard key={tid} item={t} size="thumb" selected={tid === current} note={t.pending ? "Waiting for approval" : isHidden(t) ? "Hidden from players" : recipeOf(t) && craftingOn(game.data) ? "Schematic" : undefined} onClick={() => setSelected(tid)} />
                ))}
              </div>
            )}
            {!book && items && list.length === 0 && Object.keys(items).length > 0 && <p className="muted">No items match.</p>}
            {items && Object.keys(items).length === 0 && (
              <EmptyState icon={<Package aria-hidden="true" />} title="No items yet" line="Make one, or add some from the Workshop.">
                <button type="button" className="go" onClick={create}>
                  <Plus aria-hidden="true" />
                  New item
                </button>
              </EmptyState>
            )}
          </div>
          <div className="equip-editor">
            {current && mayEdit(items![current]) ? (
              <>
                {isGm && mayHide(items![current]) && (
                  <HideToggle hidden={isHidden(items![current])} what="item" onChange={(hide) => setLibraryHidden(id, "items", current, items![current], hide).catch((e) => setMessage(friendlyError(e)))} />
                )}
                <TemplateEditor
                  // A new editor after hiding or showing, so a save still waiting can't land in the old place.
                  key={current + (isHidden(items![current]) ? ":hidden" : "")}
                  hidden={isHidden(items![current])}
                  gameId={id}
                  id={current}
                  template={{ ...blankTemplate(), ...items![current] }}
                  onDeleted={() => setSelected(null)}
                  needsApproval={needsApproval}
                  mayDelete={!needsApproval || items![current].pending === true}
                  craftLibrary={isGm && craftingOn(game.data) ? items! : undefined}
                />
                {items![current].pending && (
                  <div className="row wrap approval-row">
                    <span className="chip static warn">Waiting for approval</span>
                    {isGm ? (
                      <button type="button" className="chip go" onClick={() => approve(current)}>
                        Approve {maker(items![current])}'s item
                      </button>
                    ) : (
                      <span className="muted small">It reaches inventories once your GM approves it.</span>
                    )}
                  </div>
                )}
              </>
            ) : current ? (
              <div className="item-editor">
                <ItemCard item={items![current]} />
                <p className="muted small">Made by {maker(items![current])}. Only they and the GM can change it.</p>
              </div>
            ) : (
              <p className="muted equip-empty">Pick an item to edit it, or make a new one.</p>
            )}
          </div>
        </div>
      </main>
      </GameShell>
    </EffectLibraryContext.Provider>
  );
}
