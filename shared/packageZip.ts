// The .solp file itself: a zip of package.json and the images and audio it uses (shared/packages.ts).
// fflate (MIT) does the zipping, in the browser and in tests alike.
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { isEquipmentFile, readEquipmentFile } from "./equipmentLibrary.ts";
import { extensionOf, FILE_REF, PACKAGE_FORMAT, PACKAGE_MAX_BYTES, PACKAGE_VERSION, swapStrings, typeOfFile, upgradePackage, type SolpPackage } from "./packages.ts";

export interface PackedFile {
  bytes: Uint8Array;
  contentType: string;
}

/** Zips a package with its files (by the URL the package uses), which package.json then points at by name. */
export function packZip(pkg: SolpPackage, files: Map<string, PackedFile>): Uint8Array {
  const to: Record<string, string> = {};
  const entries: Record<string, Uint8Array> = {};
  let n = 0;
  for (const [url, f] of files) {
    const ext = extensionOf(f.contentType);
    if (!ext) continue;
    const name = `files/${++n}.${ext}`;
    to[url] = FILE_REF + name;
    // Images and audio are compressed already.
    entries[name] = f.bytes;
  }
  const json = strToU8(JSON.stringify({ ...pkg, contents: swapStrings(pkg.contents, to) }));
  return zipSync({ "package.json": [json, { level: 6 }], ...Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, [v, { level: 0 }]])) });
}

/** Opens a .solp file (or an older plain JSON export): the package, and its files by name. */
export function unpackZip(bytes: Uint8Array): { pkg: SolpPackage; files: Record<string, PackedFile> } {
  if (bytes.length > PACKAGE_MAX_BYTES) throw new Error("That file is too big to import (200 MB at most).");
  // A zip starts with "PK"; anything else is read as JSON (the old export files).
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    let raw: unknown;
    try {
      raw = JSON.parse(strFromU8(bytes));
    } catch {
      throw new Error("That file isn't a SoLP package.");
    }
    return { pkg: upgradePackage(raw), files: {} };
  }
  let all: Record<string, Uint8Array>;
  try {
    all = unzipSync(bytes);
  } catch {
    throw new Error("That package is damaged.");
  }
  if (!all["package.json"]) throw new Error("That file isn't a SoLP package.");
  const pkg = upgradePackage(JSON.parse(strFromU8(all["package.json"])));
  const files: Record<string, PackedFile> = {};
  for (const [name, data] of Object.entries(all)) {
    const type = name.startsWith("files/") ? typeOfFile(name) : undefined;
    if (type) files[name] = { bytes: data, contentType: type };
  }
  return { pkg, files };
}

/** What a file the creator picked holds, ready for the publish form. Throws with a message for them. */
export function packageFromFile(bytes: Uint8Array, fileName: string, now = Date.now()): { pkg: SolpPackage; files: Record<string, PackedFile> } {
  // The Equipment library's export is plain JSON; anything else goes through the package reader.
  if (bytes[0] === 0x7b) {
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error("That file isn't a SoLP package.");
    }
    if (isEquipmentFile(raw)) {
      const found = readEquipmentFile(raw, now);
      if (!found.length) throw new Error("That equipment file is empty.");
      const name = fileName.replace(/\.[^.]+$/, "").slice(0, 80) || "Weapons and Armor";
      const equipment = Object.fromEntries(found.map((f) => [f.item.id, f.item]));
      return { pkg: { format: PACKAGE_FORMAT, version: PACKAGE_VERSION, name, createdAt: now, contents: { equipment } }, files: {} };
    }
  }
  const got = unpackZip(bytes);
  if (!got.pkg.name || got.pkg.name === "Package") got.pkg.name = fileName.replace(/\.[^.]+$/, "").slice(0, 80) || "Package";
  return got;
}
