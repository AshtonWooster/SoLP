// Export and import packages (.solp files, shared/packages.ts): the GM ticks what to take from this
// game, or opens a package and picks what to do about each clash. Reads the game's libraries once
// when the page opens; nothing here listens live.
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { collection, doc, getDoc, getDocs, orderBy, query, setDoc, where, writeBatch } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";
import { uploadFile } from "../verify.ts";
import { noteFullExport } from "../exportReminder.ts";
import { coversEverything, everyPick } from "../../shared/exportReminder.ts";
import { newId } from "../../shared/id.ts";
import { builtInEffectsOn, EFFECT_KINDS } from "../../shared/effects.ts";
import {
  assetName,
  buildPackage,
  countsLine,
  matchPackage,
  FILE_REF,
  importPath,
  PACKAGE_KINDS,
  packageFiles,
  packageSummary,
  planImport,
  swapStrings,
  typeOfFile,
  type ClashChoice,
  type GameAssets,
  type PackageKind,
  type Pick,
  type SolpPackage,
} from "../../shared/packages.ts";
import { packZip, unpackZip, type PackedFile } from "../../shared/packageZip.ts";
import type { GameDoc, SavedMap, TableState } from "../../shared/types.ts";
import { useAuth, useDoc } from "../api.ts";
import { IMAGE_CACHE_CONTROL } from "../components/ImageUpload.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { GameShell, PageHeader, gameCrumbs } from "../components/shell/GameShell.tsx";
import { PLACE_NAMES } from "../../shared/gameNav.ts";
import { fetchPackageFiles, PublishForm } from "../components/workshop/PublishForm.tsx";
import { ClashList, ReusedLine } from "../components/workshop/ClashList.tsx";
import { cleanLedger, hashBytes, type Ledger } from "../../shared/dedupe.ts";
import type { Listing } from "../../shared/workshop.ts";
import { db, friendlyError, storage } from "../firebase.ts";
import { PageLoader } from "../components/feedback/Loader.tsx";
import { isGameGm } from "../../shared/gms.ts";

/** Where each kind lives in the game (maps, scenes and playlists are in the table). */
const COLLECTION: Partial<Record<PackageKind | "libraryGm", string>> = { npcs: "enemies", items: "items", equipment: "equipment", effects: "effects", vfx: "vfx", library: "library", libraryGm: "libraryGm" };

/** Everything in a game that can go in a package: one read of each library and the table. */
async function loadAssets(gameId: string): Promise<GameAssets> {
  const col = async <T,>(name: string) => Object.fromEntries((await getDocs(collection(db, "games", gameId, name))).docs.map((d) => [d.id, d.data() as T]));
  // Items and effects the GM hid from players (shared/hiddenLibrary.ts) are packed too; they arrive shown.
  const [npcs, items, equipment, effects, vfx, library, libraryGm, tableSnap] = await Promise.all([
    col("enemies"),
    Promise.all([col("items"), col("itemsGm")]).then(([open, hidden]) => ({ ...open, ...hidden })),
    col("equipment"),
    Promise.all([col("effects"), col("effectsGm")]).then(([open, hidden]) => ({ ...open, ...hidden })),
    col("vfx"),
    col("library"),
    col("libraryGm"),
    getDoc(doc(db, "games", gameId, "table", "state")),
  ]);
  const table = tableSnap.data() as TableState | undefined;
  const maps: Record<string, SavedMap> = { ...(table?.maps ?? {}) };
  if (table?.map) {
    const id = table.map.id ?? "main";
    maps[id] = { ...table.map, id, tokens: {}, positions: {} };
  }
  return {
    npcs,
    // Players' items and effects waiting for approval stay behind.
    items: Object.fromEntries(Object.entries(items).filter(([, i]) => !(i as { pending?: boolean }).pending)),
    effects: Object.fromEntries(Object.entries(effects).filter(([, e]) => (e as { approved?: boolean; createdBy?: string }).approved !== false || !(e as { createdBy?: string }).createdBy)),
    equipment,
    vfx,
    library,
    libraryGm,
    maps,
    scenes: Object.fromEntries((table?.scenes ?? []).map((s) => [s.id, s])),
    playlists: Object.fromEntries((table?.sound?.playlists ?? []).map((p) => [p.id, p])),
  } as GameAssets;
}

function download(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${name.replace(/[^\w-]+/g, "_") || "package"}.solp` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Packages() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const game = useDoc<GameDoc>(`games/${id}`);
  const isGm = isGameGm(game.data, user?.id);
  const [assets, setAssets] = useState<GameAssets | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"export" | "import">("export");
  const reload = () => loadAssets(id).then(setAssets, (err) => setError(friendlyError(err)));
  useEffect(() => {
    if (isGm) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGm, id]);

  if (game.loading) return <PageLoader />;
  if (!isGm) {
    return (
      <>
        <TopBar />
        <main className="center">
          <p className="error">Only the GM can export or import packages.</p>
          <Link to={`/games/${id}`}>Back to the game</Link>
        </main>
      </>
    );
  }
  return (
    <>
      <GameShell gameId={id} width="reading">
      <main className="packages-page">
        <PageHeader
          crumbs={gameCrumbs(id, game.data!.name, "Game")}
          title={PLACE_NAMES.packages}
          description="Move maps, characters, encounters and more between your games, or share them as a .solp file. Players' characters, invite codes and the table log never go in a package."
        />
        <p className="muted small">
          Moving from a spreadsheet or another tool? <Link to={`/games/${id}/pages?tab=import`}>Import characters, items or Pages from a spreadsheet</Link>.
        </p>
        <nav className="tabs" role="tablist" aria-label="Export or import">
          <button type="button" role="tab" aria-selected={tab === "export"} className={"tab" + (tab === "export" ? " active" : "")} onClick={() => setTab("export")}>
            Export
          </button>
          <button type="button" role="tab" aria-selected={tab === "import"} className={"tab" + (tab === "import" ? " active" : "")} onClick={() => setTab("import")}>
            Import
          </button>
        </nav>
        {error && <p className="error">{error}</p>}
        {!assets && !error && <p className="muted">Loading your game…</p>}
        {assets && tab === "export" && <ExportPanel gameId={id} uid={user!.id} game={game.data!} assets={assets} />}
        {assets && tab === "import" && <ImportPanel gameId={id} uid={user!.id} assets={assets} builtIns={builtInEffectsOn(game.data)} onDone={reload} />}
      </main>
      </GameShell>
    </>
  );
}

function ExportPanel({ gameId, uid, game, assets }: { gameId: string; uid: string; game: GameDoc; assets: GameAssets }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // "?pick=equipment:id&publish=1" comes from the Equipment library's Publish to Workshop.
  const [publishing, setPublishing] = useState<string | null>(() => (params.get("publish") && params.getAll("pick").length ? "" : null));
  const [mine, setMine] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    // Your listings, to publish a new version of one.
    getDocs(query(collection(db, "workshop"), where("creatorUid", "==", uid), orderBy("updatedAt", "desc"))).then(
      (s) => setMine(s.docs.map((d) => ({ id: d.id, title: (d.data() as Listing).title }))),
      () => setMine([]),
    );
  }, [uid]);
  const [publishAs, setPublishAs] = useState(params.get("update") ?? "");
  // "?forkOf=" comes from a Workshop listing's Fork panel: publish a new listing that credits it.
  const forkId = params.get("forkOf") ?? "";
  const [forkSource, setForkSource] = useState<{ title: string; creatorName: string } | null>(null);
  useEffect(() => {
    if (!forkId) return;
    getDoc(doc(db, "workshop", forkId)).then(
      (s) => {
        const l = s.data() as Listing | undefined;
        if (l) setForkSource({ title: l.title, creatorName: l.creatorName });
      },
      () => {},
    );
  }, [forkId]);
  const forking = !!forkSource && !mine.some((m) => m.id === publishAs);
  // "?all=1" comes from the game page's backup reminder: start with everything ticked.
  const [picked, setPicked] = useState<Set<string>>(() => new Set(params.get("all") ? everyPick(assets).map((p) => `${p.kind}:${p.id}`) : params.getAll("pick").filter((k) => PACKAGE_KINDS.some((x) => k.startsWith(`${x.key}:`)))));
  const [open, setOpen] = useState<Set<PackageKind>>(new Set(["maps", "npcs"]));
  const [fxKind, setFxKind] = useState("");
  const [name, setName] = useState(game.name);
  const [withFiles, setWithFiles] = useState(true);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const picks: Pick[] = useMemo(() => [...picked].map((k) => ({ kind: k.split(":")[0] as PackageKind, id: k.slice(k.indexOf(":") + 1) })), [picked]);
  const { pkg, added } = useMemo(() => buildPackage(assets, picks, { name, now: Date.now(), game: game.name }), [assets, picks, name, game.name]);
  const files = useMemo(() => (withFiles ? packageFiles(pkg) : []), [pkg, withFiles]);
  const toggle = (k: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(k);
    else next.delete(k);
    setPicked(next);
  };
  const exportNow = async () => {
    setNote("");
    try {
      const { got, missing } = await fetchPackageFiles(files, (i, n) => setBusy(`Packing files (${i} of ${n})…`));
      setBusy("Zipping…");
      download(pkg.name, packZip(pkg, got));
      if (coversEverything(assets, picks)) noteFullExport(gameId);
      setNote(`Exported ${packageSummary(pkg)}${missing ? `. ${missing} file${missing === 1 ? "" : "s"} couldn't be read and stay as links` : ""}.`);
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy("");
  };
  if (publishing !== null) {
    return (
      <PublishForm
        pkg={pkg}
        gameId={gameId}
        listingId={publishing || undefined}
        forkOf={!publishing && forking ? forkId : undefined}
        onCancel={() => setPublishing(null)}
        onDone={(listingId) => navigate(`/workshop/${listingId}`)}
      />
    );
  }
  return (
    <section className="panel stack packages-panel">
      <label>
        Package name
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="package-tree">
        {PACKAGE_KINDS.map(({ key, label: groupLabel }) => {
          const every = Object.entries((assets[key] ?? {}) as Record<string, unknown>)
            .filter(([, d]) => !(key === "library" && (d as { kind?: string }).kind === "folder"))
            .sort(([, a], [, b]) => assetName(key, a).localeCompare(assetName(key, b)));
          if (!every.length) return null;
          // Effects can be narrowed to one kind (only Passives, say), so publishing one kind is quick.
          const kindOf = (d: unknown) => (d as { kind?: string }).kind ?? "status";
          const fxKinds = key === "effects" ? EFFECT_KINDS.filter((k) => every.some(([, d]) => kindOf(d) === k.value)) : [];
          const list = key === "effects" && fxKind ? every.filter(([, d]) => kindOf(d) === fxKind) : every;
          const label = key === "effects" && fxKind ? (EFFECT_KINDS.find((k) => k.value === fxKind)?.plural ?? groupLabel) : groupLabel;
          const all = list.every(([i]) => picked.has(`${key}:${i}`));
          const some = list.filter(([i]) => picked.has(`${key}:${i}`) || pkg.contents[key]?.[i]).length;
          return (
            <div key={key} className="package-group">
              <div className="row package-group-head">
                <input type="checkbox" aria-label={`All ${label.toLowerCase()}`} checked={all} onChange={(e) => {
                    // Only what's showing: with Passives showing, the other effects stay as they are.
                    const shownKeys = new Set(list.map(([i]) => `${key}:${i}`));
                    setPicked(new Set([...[...picked].filter((k) => !shownKeys.has(k)), ...(e.target.checked ? shownKeys : [])]));
                  }} />
                <button type="button" className="link" aria-expanded={open.has(key)} onClick={() => setOpen(new Set(open.has(key) ? [...open].filter((k) => k !== key) : [...open, key]))}>
                  {open.has(key) ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />} {groupLabel}
                </button>
                <span className="muted small">
                  {some ? `${some} of ${list.length}` : list.length}
                </span>
              </div>
              {open.has(key) && fxKinds.length > 1 && (
                <div className="row wrap package-kind-filter" role="group" aria-label="Show effects of one kind">
                  {[{ value: "", plural: "All" }, ...fxKinds].map((k) => (
                    <button key={k.value} type="button" className={"chip" + (fxKind === k.value ? " active" : "")} aria-pressed={fxKind === k.value} onClick={() => setFxKind(k.value)}>
                      {k.plural}
                    </button>
                  ))}
                </div>
              )}
              {open.has(key) && (
                <ul className="plain package-items">
                  {list.map(([i, d]) => {
                    const k = `${key}:${i}`;
                    const auto = !picked.has(k) && !!pkg.contents[key]?.[i];
                    return (
                      <li key={i}>
                        <label className="row">
                          <input type="checkbox" checked={picked.has(k) || auto} onChange={(e) => toggle(k, e.target.checked)} />
                          <span>{assetName(key, d)}</span>
                          {auto && <span className="chip static">Needed</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {added.length > 0 && <p className="muted small">Also included because something you picked uses it: {added.map((p) => assetName(p.kind, assets[p.kind]?.[p.id])).join(", ")}.</p>}
      <label className="row">
        <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />
        Put images and PDFs in the file ({files.length}), so it works on its own
      </label>
      <div className="row wrap">
        <span className="muted">{picks.length ? packageSummary(pkg) : "Tick what to export."}</span>
        <span className="grow" />
        <button type="button" className="go" disabled={!picks.length || !!busy} onClick={exportNow}>
          {busy || "Export .solp"}
        </button>
      </div>
      {forkSource && (
        <p className="fork-banner small" role="note">
          Forking <Link to={`/workshop/${forkId}`}>{forkSource.title}</Link> by {forkSource.creatorName}. Tick what goes in your version, change it in your game, then publish it as a new listing. It credits them as the original.
        </p>
      )}
      <div className="row wrap workshop-publish-row">
        <span className="muted small">Or share it with everyone on the Workshop.</span>
        <span className="grow" />
        {mine.length > 0 && (
          <select value={mine.some((m) => m.id === publishAs) ? publishAs : ""} onChange={(e) => setPublishAs(e.target.value)} aria-label="Publish as">
            <option value="">As a new listing</option>
            {mine.map((m) => (
              <option key={m.id} value={m.id}>
                Update {m.title}
              </option>
            ))}
          </select>
        )}
        <button type="button" disabled={!picks.length || !!busy} onClick={() => setPublishing(mine.some((m) => m.id === publishAs) ? publishAs : "")}>
          Publish to Workshop…
        </button>
      </div>
      {note && <p className="muted" role="status">{note}</p>}
    </section>
  );
}

function ImportPanel({ gameId, uid, assets, builtIns, onDone }: { gameId: string; uid: string; assets: GameAssets; builtIns: boolean; onDone: () => void }) {
  const [opened, setOpened] = useState<{ pkg: SolpPackage; files: Record<string, PackedFile>; fileName: string } | null>(null);
  const [choices, setChoices] = useState<Record<string, ClashChoice>>({});
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  // Where the game's Workshop things came from, so a newer or edited copy is recognised (shared/dedupe.ts).
  const [ledger, setLedger] = useState<Ledger>({});
  useEffect(() => {
    void getDoc(doc(db, "games", gameId, "gm", "workshop")).then(
      (s) => setLedger(cleanLedger(s.data()?.origins)),
      () => {},
    );
  }, [gameId]);
  const match = useMemo(() => {
    if (!opened) return null;
    const keys = new Map(Object.entries(opened.files).map(([name, f]) => [FILE_REF + name, `file#${hashBytes(f.bytes)}`]));
    return matchPackage(opened.pkg, assets, { ledger, file: (s) => keys.get(s) });
  }, [opened, assets, ledger]);
  const clashes = match?.clashes ?? [];
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setNote("");
    try {
      const got = unpackZip(new Uint8Array(await file.arrayBuffer()));
      setOpened({ ...got, fileName: file.name });
      setChoices({});
    } catch (err) {
      setOpened(null);
      setNote(err instanceof Error ? err.message : friendlyError(err));
    }
  };
  const importNow = async () => {
    if (!opened) return;
    setNote("");
    try {
      // Files first: each lands in this game's Storage, and the package points at the copy.
      const names = Object.keys(opened.files);
      const to: Record<string, string> = {};
      // Audio isn't uploaded (games add it by link): an older package's audio files are left out.
      const audioLeft = names.filter((n) => typeOfFile(n)?.startsWith("audio/")).length;
      for (const [i, name] of names.entries()) {
        setBusy(`Uploading files (${i + 1} of ${names.length})…`);
        const path = importPath(gameId, name, newId());
        const f = opened.files[name];
        if (!path) continue;
        const r = ref(storage, path);
        await uploadFile(r, f.bytes, { contentType: f.contentType, cacheControl: IMAGE_CACHE_CONTROL });
        to[FILE_REF + name] = await getDownloadURL(r);
      }
      // A file that didn't come along leaves nothing behind.
      const refs = JSON.stringify(opened.pkg.contents).match(new RegExp(`${FILE_REF}files/[\\w.]+`, "g")) ?? [];
      for (const r of refs) to[r] ??= "";
      const pkg = { ...opened.pkg, contents: swapStrings(opened.pkg.contents, to) };
      setBusy("Saving…");
      const plan = planImport(pkg, assets, choices, { newId, now: Date.now(), by: uid, builtIns, ledger, match: match ?? undefined });
      for (let i = 0; i < plan.writes.length; i += 400) {
        const batch = writeBatch(db);
        for (const w of plan.writes.slice(i, i + 400)) batch.set(doc(db, "games", gameId, COLLECTION[w.kind]!, w.id), w.doc);
        await batch.commit();
      }
      const t = plan.table;
      if (t.maps?.length || t.scenes?.length || t.playlists?.length) {
        await setDoc(doc(db, "games", gameId, "inbox", newId()), { parts: t, from: pkg.name.slice(0, 80), createdAt: Date.now() });
      }
      setNote(
        `Imported ${pkg.name}: ${countsLine(plan.counts)}.${plan.missing.length ? " It uses things from a Workshop listing it requires: add that listing from the Workshop too." : ""}${t.maps?.length || t.scenes?.length || t.playlists?.length ? " Maps, scenes and playlists join the table when the GM screen is open." : ""}` +
          (audioLeft ? ` ${audioLeft} audio file${audioLeft === 1 ? " was" : "s were"} left out: audio is added by link now, from the library's + Audio link.` : ""),
      );
      setOpened(null);
      onDone();
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy("");
  };
  return (
    <section className="panel stack packages-panel">
      <label className="button-like file-pick">
        Open a .solp file…
        <input type="file" accept=".solp,.json,application/zip,application/json" hidden onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
      </label>
      <p className="muted small">The item library's and Characters page's older export files open here too.</p>
      {opened && (
        <>
          <h2>{opened.pkg.name}</h2>
          <p className="muted">
            {packageSummary(opened.pkg) || "It's empty."}
            {opened.pkg.game ? ` · from ${opened.pkg.game}` : ""}
            {Object.keys(opened.files).length ? ` · ${Object.keys(opened.files).length} images and audio files` : ""}
          </p>
          {opened.pkg.credit && <p className="muted small">{opened.pkg.credit}</p>}
          <ReusedLine reused={match?.reused.filter((r) => !r.inPackage) ?? []} />
          {clashes.length > 0 && (
            <div className="stack">
              <h3>Already in this game</h3>
              <ClashList clashes={clashes} choices={choices} onChoose={(id, ch) => setChoices({ ...choices, [id]: ch })} />
            </div>
          )}
          <div className="row">
            <button type="button" onClick={() => setOpened(null)} disabled={!!busy}>
              Cancel
            </button>
            <span className="grow" />
            <button type="button" className="go" onClick={importNow} disabled={!!busy}>
              {busy || "Import"}
            </button>
          </div>
        </>
      )}
      {note && <p className="muted" role="status">{note}</p>}
    </section>
  );
}
