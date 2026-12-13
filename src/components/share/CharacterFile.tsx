// A character as a file (shared/characterFile.ts): download the whole sheet with its pictures and
// the library entries it uses, and load one back into this game's sheet.
import { useRef, useState } from "react";
import { collection, doc, getDocs, setDoc, writeBatch } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";
import type { Character } from "../../../shared/character.ts";
import { characterFileName, characterInFile, characterPackage, planCharacterImport } from "../../../shared/characterFile.ts";
import { builtInEffectsOn } from "../../../shared/effects.ts";
import { newId } from "../../../shared/id.ts";
import { extensionOf, FILE_REF, packageFiles, swapStrings, typeOfFile, type GameAssets, type SolpPackage } from "../../../shared/packages.ts";
import { packZip, unpackZip, type PackedFile } from "../../../shared/packageZip.ts";
import { PLAYER_EDIT_OPTIONS, type GameDoc } from "../../../shared/types.ts";
import { db, friendlyError, storage } from "../../firebase.ts";
import { uploadFile } from "../../verify.ts";
import { IMAGE_CACHE_CONTROL } from "../ImageUpload.tsx";
import { Overlay } from "../player/Overlay.tsx";
import { fetchPackageFiles } from "../workshop/PublishForm.tsx";

/** The game's item and effect libraries (the GM's hidden entries too), for what a sheet uses. */
async function libraries(gameId: string, isGm: boolean): Promise<Pick<GameAssets, "items" | "effects">> {
  const col = async (name: string) => Object.fromEntries((await getDocs(collection(db, "games", gameId, name))).docs.map((d) => [d.id, d.data()]));
  const [items, effects, itemsGm, effectsGm] = await Promise.all([col("items"), col("effects"), isGm ? col("itemsGm") : {}, isGm ? col("effectsGm") : {}]);
  return { items: { ...items, ...itemsGm }, effects: { ...effects, ...effectsGm } } as Pick<GameAssets, "items" | "effects">;
}

function download(fileName: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Download and load for one sheet. `menuItems` go in the sheet's More menu; `ui` (the hidden file
 * picker, the confirm step and any note) goes anywhere on the page.
 */
export function useCharacterFile({ gameId, game, uid, isGm, sheet, inCombat }: { gameId: string; game: GameDoc | undefined; uid: string; isGm: boolean; sheet?: Character; inCombat?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [opened, setOpened] = useState<{ pkg: SolpPackage; files: Record<string, PackedFile>; c: Character } | null>(null);

  const exportNow = async () => {
    if (!sheet) return;
    setNote("");
    try {
      setBusy("Packing…");
      const pkg = characterPackage(sheet, uid, await libraries(gameId, isGm), { gameName: game?.name, now: Date.now() });
      const { got, missing } = await fetchPackageFiles(packageFiles(pkg), (i, n) => setBusy(`Packing pictures (${i} of ${n})…`));
      download(characterFileName(sheet.name), packZip(pkg, got));
      setNote(`Downloaded ${characterFileName(sheet.name)}. Load it into any game from a character sheet's More menu.${missing ? ` ${missing} picture${missing === 1 ? "" : "s"} couldn't be read and stayed as links.` : ""}`);
    } catch (err) {
      setNote(friendlyError(err));
    }
    setBusy("");
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setNote("");
    try {
      const got = unpackZip(new Uint8Array(await file.arrayBuffer()));
      setOpened({ ...got, c: characterInFile(got.pkg) });
    } catch (err) {
      setNote(err instanceof Error ? err.message : friendlyError(err));
    }
  };

  const loadNow = async () => {
    if (!opened) return;
    setNote("");
    try {
      // Pictures first: each lands with this player's own pictures in this game.
      const to: Record<string, string> = {};
      const names = Object.keys(opened.files).filter((n) => typeOfFile(n)?.startsWith("image/"));
      for (const [i, name] of names.entries()) {
        setBusy(`Uploading pictures (${i + 1} of ${names.length})…`);
        const f = opened.files[name];
        const ext = extensionOf(f.contentType);
        if (!ext) continue;
        const r = ref(storage, `games/${gameId}/users/${uid}/imports/${newId()}.${ext}`);
        await uploadFile(r, f.bytes, { contentType: f.contentType, cacheControl: IMAGE_CACHE_CONTROL });
        to[FILE_REF + name] = await getDownloadURL(r);
      }
      // A picture that didn't come along leaves nothing behind.
      const refs = JSON.stringify(opened.pkg.contents).match(new RegExp(`${FILE_REF}files/[\\w.-]+`, "g")) ?? [];
      for (const x of refs) to[x] ??= "";
      const pkg = { ...opened.pkg, contents: swapStrings(opened.pkg.contents, to) };
      setBusy("Saving…");
      const plan = planCharacterImport(pkg, (await libraries(gameId, isGm)) as GameAssets, game, {
        uid,
        isGm,
        saved: sheet,
        newId,
        now: Date.now(),
        builtIns: builtInEffectsOn(game),
      });
      if (plan.writes.length) {
        const batch = writeBatch(db);
        for (const w of plan.writes) batch.set(doc(db, "games", gameId, w.kind === "items" ? "items" : "effects", w.id), w.doc);
        await batch.commit();
      }
      await setDoc(doc(db, "games", gameId, "characters", uid), plan.sheet);
      const waiting = plan.waiting.map((k) => PLAYER_EDIT_OPTIONS.find((o) => o.key === k)?.label ?? k);
      const n = plan.writes.length;
      setNote(
        `Loaded ${plan.sheet.name || "the character"}.` +
          (n ? ` Added ${n} ${n === 1 ? "entry" : "entries"} it uses to this game's item and effect libraries.` : "") +
          (waiting.length ? ` ${waiting.join(", ")} wait${waiting.length === 1 ? "s" : ""} for your GM's approval.` : ""),
      );
      setOpened(null);
    } catch (err) {
      setNote(inCombat && !isGm ? "You can't load a character during combat. Try again once it ends." : err instanceof Error && !(err as { code?: string }).code ? err.message : friendlyError(err));
    }
    setBusy("");
  };

  const menuItems = [
    ...(sheet ? [{ label: "Download character file", onPick: () => void exportNow() }] : []),
    { label: "Load a character file…", onPick: () => input.current?.click() },
  ];

  const ui = (
    <>
      <input ref={input} type="file" accept=".solp,application/zip" hidden aria-label="Character file" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
      {opened && (
        <Overlay title="Load a character" onClose={() => !busy && setOpened(null)} className="character-load">
          <p>
            <strong>{opened.c.name || "Unnamed character"}</strong>
            <span className="muted">
              {" "}
              · Rank {opened.c.rank}
              {opened.pkg.game ? ` · from ${opened.pkg.game}` : ""}
            </span>
          </p>
          <p className="muted">
            {sheet ? "This replaces the sheet here: stats, gear, Pages, inventory and pictures." : "This becomes the character here, with its stats, gear, Pages, inventory and pictures."}{" "}
            {isGm ? "It comes in exactly as it is in the file." : `Your Rank stays ${sheet?.rank ?? 9}: your GM sets it. Parts your GM approves wait for them, like any change.`} Items and
            effects this game already has by the same name are used as they are.
          </p>
          {inCombat && !isGm && <p className="notice small">Combat is on: you can load a character once it ends.</p>}
          <div className="row">
            <button type="button" onClick={() => setOpened(null)} disabled={!!busy}>
              Cancel
            </button>
            <span className="grow" />
            <button type="button" className="go" onClick={() => void loadNow()} disabled={!!busy || (inCombat && !isGm)}>
              {busy || (sheet ? "Replace this sheet" : "Load character")}
            </button>
          </div>
        </Overlay>
      )}
      {busy && !opened && (
        <p className="muted small character-file-note" role="status">
          {busy}
        </p>
      )}
      {note && (
        <p className="muted small character-file-note" role="status">
          {note}
        </p>
      )}
    </>
  );
  return { menuItems, ui };
}
