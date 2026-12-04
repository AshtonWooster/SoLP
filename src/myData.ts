import { collection, doc, getDoc, getDocs, query, where, type Query } from "firebase/firestore";
import { buildMyData, myDataFileName, type MyGame } from "../shared/myData.ts";
import type { GameDoc } from "../shared/types.ts";
import { isGameGm } from "../shared/gms.ts";
import { auth, db } from "./firebase.ts";

const rows = async (q: Query) => (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));

/** Reads what SoLP keeps about the signed-in account and downloads it as one JSON file. */
export async function downloadMyData(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("Log in first.");
  const uid = user.uid;
  const [account, profile, gameSnaps, listings, ratings] = await Promise.all([
    getDoc(doc(db, "users", uid)),
    getDoc(doc(db, "publicProfiles", uid)),
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", uid))),
    rows(query(collection(db, "workshop"), where("creatorUid", "==", uid))).catch(() => []),
    rows(query(collection(db, "workshopRatings"), where("uid", "==", uid))).catch(() => []),
  ]);
  const games: MyGame[] = await Promise.all(
    gameSnaps.docs.map(async (g) => {
      const game = g.data() as GameDoc;
      const skipped: string[] = [];
      const part = <T,>(name: string, p: Promise<T>, empty: T) => p.catch(() => (skipped.push(name), empty));
      const [character, items, effects, messages] = await Promise.all([
        part("character", getDoc(doc(db, "games", g.id, "characters", uid)).then((s) => (s.exists() ? s.data() : undefined)), undefined),
        part("items", rows(query(collection(db, "games", g.id, "items"), where("createdBy", "==", uid))), []),
        part("effects", rows(query(collection(db, "games", g.id, "effects"), where("createdBy", "==", uid))), []),
        part(
          "messages",
          rows(query(collection(db, "games", g.id, "messages"), where("members", "array-contains", uid))).then((threads) =>
            Promise.all(threads.map(async (t) => ({ ...t, posts: await rows(collection(db, "games", g.id, "messages", t.id, "posts")) }))),
          ),
          [],
        ),
      ]);
      return { id: g.id, name: game.name, role: isGameGm(game, uid) ? "gm" : "player", ...(character ? { character } : {}), items, effects, messages, skipped };
    }),
  );
  const now = Date.now();
  const file = buildMyData({ uid, email: user.email, account: account.data() ?? null, publicProfile: profile.data() ?? null, games, workshopListings: listings, workshopRatings: ratings }, now);
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: myDataFileName(now) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
