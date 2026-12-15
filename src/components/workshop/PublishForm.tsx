// Publishing to the Workshop (shared/workshop.ts): the package the creator picked, a title,
// description, tags and thumbnail, the content rules and the license. The package and thumbnail go to
// the creator's upload folder; the publishListing Cloud Function checks them and makes the listing.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { ref } from "firebase/storage";
import { uploadFile } from "../../verify.ts";
import { assetName, FILE_REF, MAX_REQUIRES, PACKAGE_KINDS, packageFiles, packageSummary, type SolpPackage } from "../../../shared/packages.ts";
import { cleanLedger, DEDUPE_KINDS, originsById } from "../../../shared/dedupe.ts";
import { packZip, type PackedFile } from "../../../shared/packageZip.ts";
import {
  cleanTags,
  contentLines,
  contentProblems,
  guessType,
  UPLOAD_ID,
  uploadPath,
  WORKSHOP_LICENSE,
  WORKSHOP_LICENSE_URL,
  WORKSHOP_MAX_BYTES,
  PACKAGE_TYPES,
  sectionChoices,
  subtypesOf,
  SUBTYPES,
  WORKSHOP_TYPES,
  type Listing,
  type PublicProfile,
  type WorkshopType,
} from "../../../shared/workshop.ts";
import { useAuth } from "../../api.ts";
import { db, friendlyError, publishListingFn, storage } from "../../firebase.ts";

/** Reads the images a package uses, to put them in the file. Ones that can't be read stay as links. */
export async function fetchPackageFiles(urls: string[], onProgress?: (i: number, n: number) => void): Promise<{ got: Map<string, PackedFile>; missing: number }> {
  const got = new Map<string, PackedFile>();
  let missing = 0;
  for (const [i, url] of urls.entries()) {
    onProgress?.(i + 1, urls.length);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      got.set(url, { bytes: new Uint8Array(await r.arrayBuffer()), contentType: r.headers.get("content-type") ?? "" });
    } catch {
      missing++;
    }
  }
  return { got, missing };
}

/** A small JPEG of the package's first picture (a map's background, else a portrait), about 480 pixels wide. */
async function makeThumb(files: Map<string, PackedFile>): Promise<Blob | undefined> {
  const first = [...files.values()].find((f) => f.contentType.startsWith("image/"));
  if (!first) return undefined;
  try {
    const bitmap = await createImageBitmap(new Blob([first.bytes as BlobPart], { type: first.contentType }));
    const scale = Math.min(1, 480 / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? undefined), "image/jpeg", 0.8));
  } catch {
    return undefined;
  }
}

/** Puts a map's background first, so it's the thumbnail. */
function filesInOrder(pkg: SolpPackage): string[] {
  const urls = packageFiles(pkg);
  const backgrounds = new Set(Object.values(pkg.contents.maps ?? {}).map((m) => m.background).filter((b): b is string => !!b));
  return [...urls.filter((u) => backgrounds.has(u)), ...urls.filter((u) => !backgrounds.has(u))];
}

/**
 * What the browser zips for publishing: the files it already holds (a .solp file the creator opened)
 * and, for a thumbnail, the first picture if it can be read here. Pictures in a game stay links: the
 * publishListing function reads them from Storage itself, since the bucket's CORS doesn't let the
 * browser (that was the "images couldn't be read" error).
 */
export async function filesForPublish(pkg: SolpPackage, given: Record<string, PackedFile> = {}): Promise<{ got: Map<string, PackedFile>; thumbFrom: Map<string, PackedFile> }> {
  const got = new Map(Object.entries(given).map(([name, f]) => [FILE_REF + name, f] as const));
  const first = filesInOrder(pkg)[0];
  const thumbFrom = new Map(got);
  if (first) {
    const { got: fetched } = await fetchPackageFiles([first]);
    for (const [url, f] of fetched) thumbFrom.set(url, f);
  }
  return { got, thumbFrom };
}

/**
 * The Workshop listings a package uses things from, by the game's origin record (shared/dedupe.ts),
 * for the creator to require instead of bundling copies. Only the GM can read the record; the
 * listing being republished, and listings no longer available, are left out.
 */
function useUsedListings(pkg: SolpPackage, gameId: string | undefined, listingId: string | undefined): { listingId: string; title: string; creatorName: string; names: string[]; things: string[] }[] {
  const [found, setFound] = useState<{ listingId: string; title: string; creatorName: string; names: string[]; things: string[] }[]>([]);
  useEffect(() => {
    if (!gameId) return;
    let live = true;
    void (async () => {
      const ledger = cleanLedger((await getDoc(doc(db, "games", gameId, "gm", "workshop")).catch(() => null))?.data()?.origins);
      const byId = originsById(ledger);
      const groups = new Map<string, string[]>();
      const kinds = new Map<string, string>();
      for (const k of DEDUPE_KINDS) {
        for (const [id, d] of Object.entries(pkg.contents[k] ?? {})) {
          const from = byId.get(id)?.entry.listing;
          if (!from || from === listingId) continue;
          groups.set(from, [...(groups.get(from) ?? []), assetName(k, d)]);
          kinds.set(`${k}:${assetName(k, d)}`, from);
        }
      }
      const out = [];
      for (const [id, names] of groups) {
        const l = (await getDoc(doc(db, "workshop", id)).catch(() => null))?.data() as Listing | undefined;
        if (l?.visible) out.push({ listingId: id, title: l.title, creatorName: l.creatorName, names, things: [...kinds].filter(([, from]) => from === id).map(([key]) => key) });
      }
      if (live) setFound(out.slice(0, MAX_REQUIRES));
    })();
    return () => {
      live = false;
    };
  }, [pkg, gameId, listingId]);
  return found;
}

export function PublishForm({
  pkg,
  files: given,
  gameId,
  listingId,
  forkOf,
  onCancel,
  onDone,
}: {
  pkg: SolpPackage;
  /** Files of a .solp file opened in the browser, by their name in it ("files/1.png"). */
  files?: Record<string, PackedFile>;
  gameId?: string;
  listingId?: string;
  forkOf?: string;
  onCancel: () => void;
  onDone: (listingId: string, pending: boolean) => void;
}) {
  const { user } = useAuth();
  const [title, setTitle] = useState(pkg.name);
  const [type, setType] = useState<WorkshopType>(() => guessType(pkg));
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [changelog, setChangelog] = useState("");
  const [publicName, setPublicName] = useState("");
  const [unlisted, setUnlisted] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!user) return;
    void getDoc(doc(db, "publicProfiles", user.id)).then(
      (s) => setPublicName((s.data() as PublicProfile | undefined)?.name || (user.displayName.includes("@") ? "" : user.displayName)),
      () => {},
    );
  }, [user]);
  // Images are checked as links here: they go in the package when it's published.
  const uses = useUsedListings(pkg, gameId, listingId);
  // Other browse sections it shows under (shared/workshop.ts sectionsOf): only kinds it holds.
  const [sections, setSections] = useState<Set<WorkshopType>>(new Set());
  const choices = useMemo(() => sectionChoices(pkg, type), [pkg, type]);
  const picked = choices.filter((t) => sections.has(t));
  const [skipRequire, setSkipRequire] = useState<Set<string>>(new Set());
  const requires = uses.filter((u) => !skipRequire.has(u.listingId)).map((u) => u.listingId);
  const leftOut = new Set(uses.filter((u) => !skipRequire.has(u.listingId)).flatMap((u) => u.things));
  const problems = useMemo(() => contentProblems({ ...pkg, contents: JSON.parse(JSON.stringify(pkg.contents).replace(/https?:\/\/[^"\s]*\/v0\/b\/[^/"\s]+\/o\/[^"\s]*/g, "solp-file:files/x")) }, type), [pkg, type]);
  const lines = useMemo(() => contentLines(pkg), [pkg]);

  const publish = async () => {
    if (!user) return;
    setError("");
    try {
      setBusy("Packing…");
      const { got, thumbFrom } = await filesForPublish(pkg, given);
      const zip = packZip(pkg, got);
      if (zip.length > WORKSHOP_MAX_BYTES) throw new Error(`That's ${Math.ceil(zip.length / 1024 / 1024)} MB; the Workshop takes ${WORKSHOP_MAX_BYTES / 1024 / 1024} MB at most. Leave some maps or images out.`);
      const uploadId = UPLOAD_ID;
      setBusy("Uploading…");
      await uploadFile(ref(storage, uploadPath(user.id, uploadId, "package")), zip, { contentType: "application/zip" });
      const thumb = await makeThumb(thumbFrom);
      if (thumb) await uploadFile(ref(storage, uploadPath(user.id, uploadId, "thumb")), thumb, { contentType: "image/jpeg" });
      setBusy("Checking and publishing…");
      const { data } = await publishListingFn({ uploadId, listingId, title, description, tags: cleanTags(tags), type, changelog, unlisted, publicName, agree, thumb: !!thumb, gameId, ...(!listingId && forkOf ? { forkOf } : {}), ...(requires.length ? { requires } : {}), ...(picked.length ? { sections: picked } : {}) });
      onDone(data.listingId, data.state === "pending");
    } catch (err) {
      setError(err instanceof Error && !(err as { code?: string }).code ? err.message : friendlyError(err));
    }
    setBusy("");
  };

  return (
    <section className="panel stack publish-form" aria-label="Publish to the Workshop">
      <h2>{listingId ? "Publish a new version" : forkOf ? "Publish your fork" : "Publish to the Workshop"}</h2>
      <p className="muted">Anyone with a SoLP account can find it, add it to their games and copy it. {packageSummary(pkg)}.</p>
      <label>
        Title
        <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="row wrap">
        <label className="grow">
          Kind
          <select value={type} onChange={(e) => setType(e.target.value as WorkshopType)}>
            {PACKAGE_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.one}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Tags
          <input value={tags} placeholder="boss-fight, district-23" onChange={(e) => setTags(e.target.value)} />
        </label>
      </div>
      {choices.length > 0 && (
        <div className="stack publish-sections">
          <span>Also show under</span>
          <div className="row wrap" role="group" aria-label="Also show under">
            {choices.map((t) => {
              const subs = subtypesOf(pkg, t).map((k) => SUBTYPES[t]?.find((x) => x.key === k)?.label ?? k);
              const on = sections.has(t);
              return (
                <button key={t} type="button" className={"chip" + (on ? " active" : "")} aria-pressed={on} onClick={() => setSections(on ? new Set([...sections].filter((x) => x !== t)) : new Set([...sections, t]))}>
                  {WORKSHOP_TYPES.find((x) => x.key === t)?.label}
                  {subs.length ? ` (${subs.join(", ")})` : ""}
                </button>
              );
            })}
          </div>
          <span className="muted small">It shows in browse under each kind you pick, as well as {WORKSHOP_TYPES.find((x) => x.key === type)?.label}.</span>
        </div>
      )}
      <label>
        Description
        <textarea rows={4} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it is, how to use it, what Rank it suits." />
      </label>
      {listingId && (
        <label>
          What changed
          <textarea rows={2} maxLength={1000} value={changelog} onChange={(e) => setChangelog(e.target.value)} />
        </label>
      )}
      <label>
        Your public name
        <input value={publicName} maxLength={40} onChange={(e) => setPublicName(e.target.value)} placeholder="Shown on everything you publish" />
        <span className="muted small">Not your email. People in your games still see your usual name.</span>
      </label>
      <div className="stack publish-public">
        <strong>What will be public</strong>
        <ul className="plain small">
          {PACKAGE_KINDS.map(({ key, one, many }) => {
            // What a required listing brings isn't in this one.
            const names = lines.filter((l) => l.kind === key && !leftOut.has(`${key}:${l.name}`)).map((l) => l.name);
            return names.length ? (
              <li key={key}>
                <span className="muted">{names.length === 1 ? one : many}:</span> {names.join(", ")}
              </li>
            ) : null;
          })}
        </ul>
        <span className="muted small">Pictures go along. Tokens on maps, your notes on people and factions, players and the table log never do.</span>
      </div>
      {uses.length > 0 && (
        <div className="stack publish-requires">
          <strong>Uses things from other Workshop listings</strong>
          <span className="muted small">Require a listing to leave its things out of yours: whoever adds yours gets that listing too, and nothing is copied twice. Anything you've changed since adding it still goes in yours.</span>
          <ul className="plain small">
            {uses.map((u) => (
              <li key={u.listingId}>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={!skipRequire.has(u.listingId)}
                    onChange={(e) => {
                      const next = new Set(skipRequire);
                      if (e.target.checked) next.delete(u.listingId);
                      else next.add(u.listingId);
                      setSkipRequire(next);
                    }}
                  />
                  <span>
                    Require <strong>{u.title}</strong> <span className="muted">by {u.creatorName}</span>
                    <span className="muted"> · {u.names.join(", ")}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="row">
        <input type="checkbox" checked={unlisted} onChange={(e) => setUnlisted(e.target.checked)} />
        Unlisted: only people with the link can find it
      </label>
      <div className="license-box">
        <label className="row">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            I made this or have the rights to share it, it has no one's personal information, and I publish it under{" "}
            <a href={WORKSHOP_LICENSE_URL} target="_blank" rel="noreferrer">
              {WORKSHOP_LICENSE}
            </a>
            : anyone may use, copy, change and share it for free, not commercially, with credit to me.
          </span>
        </label>
        <span className="muted small">
          New listings and versions wait for an admin to approve them. See the <Link to="/terms">terms</Link>.
        </span>
      </div>
      {problems.map((p) => (
        <p key={p} className="error">
          {p}
        </p>
      ))}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" onClick={onCancel} disabled={!!busy}>
          Cancel
        </button>
        <span className="grow" />
        <button type="button" className="go" disabled={!!busy || !agree || !title.trim() || !publicName.trim() || problems.length > 0} onClick={publish}>
          {busy || "Publish"}
        </button>
      </div>
    </section>
  );
}
