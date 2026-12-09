// Publishing to the Workshop (shared/workshop.ts): the package the creator picked, a title,
// description, tags and thumbnail, the content rules and the license. The package and thumbnail go to
// the creator's upload folder; the publishListing Cloud Function checks them and makes the listing.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { ref } from "firebase/storage";
import { uploadFile } from "../../verify.ts";
import { FILE_REF, PACKAGE_KINDS, packageFiles, packageSummary, type SolpPackage } from "../../../shared/packages.ts";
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
      const { data } = await publishListingFn({ uploadId, listingId, title, description, tags: cleanTags(tags), type, changelog, unlisted, publicName, agree, thumb: !!thumb, gameId, ...(!listingId && forkOf ? { forkOf } : {}) });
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
            const names = lines.filter((l) => l.kind === key).map((l) => l.name);
            return names.length ? (
              <li key={key}>
                <span className="muted">{names.length === 1 ? one : many}:</span> {names.join(", ")}
              </li>
            ) : null;
          })}
        </ul>
        <span className="muted small">Pictures go along. Tokens on maps, your notes on people and factions, players and the table log never do.</span>
      </div>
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
