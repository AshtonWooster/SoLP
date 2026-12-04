// The starter pack: a few CC0 map props bundled with SoLP (public/starter/), so a GM can fill a
// generated dungeon before uploading any art. Served from the site itself, so they cost no storage.
import type { PropPlace } from "./dungeon.ts";

export interface StarterProp {
  file: string;
  name: string;
  /** Where the generator puts it unless the GM says otherwise. */
  place: PropPlace;
}

export const STARTER_PACK: StarterProp[] = [
  { file: "crate.svg", name: "Crate", place: "corner" },
  { file: "barrel.svg", name: "Barrel", place: "corner" },
  { file: "chest.svg", name: "Chest", place: "wall" },
  { file: "table.svg", name: "Table", place: "centre" },
  { file: "bookshelf.svg", name: "Bookshelf", place: "wall" },
  { file: "bed.svg", name: "Bed", place: "wall" },
  { file: "rubble.svg", name: "Rubble", place: "any" },
  { file: "bones.svg", name: "Bones", place: "any" },
  { file: "brazier.svg", name: "Brazier", place: "corner" },
  { file: "altar.svg", name: "Altar", place: "wall" },
  { file: "statue.svg", name: "Statue", place: "corner" },
  { file: "well.svg", name: "Well", place: "centre" },
];

/** A starter prop's address on this site (an absolute URL, as map assets need). */
export const starterUrl = (origin: string, file: string) => `${origin}/starter/${file}`;
