// The Workshop page's own way in to publishing: upload a file (a .solp package, or the Equipment
// library's Weapons and Armor export) and publish it right here, or jump to what to publish from one
// of your games. The games list is read once, when the panel opens.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, getDocs, query, where } from "firebase/firestore";
import { isGameGm } from "../../../shared/gms.ts";
import type { SolpPackage } from "../../../shared/packages.ts";
import { packageFromFile, type PackedFile } from "../../../shared/packageZip.ts";
import type { GameDoc } from "../../../shared/types.ts";
import { db, friendlyError } from "../../firebase.ts";
import { PublishForm } from "./PublishForm.tsx";

interface MyGame {
  id: string;
  name: string;
  gm: boolean;
}

export function PublishStart({ uid, onClose }: { uid: string; onClose: () => void }) {
  const navigate = useNavigate();
  const [opened, setOpened] = useState<{ pkg: SolpPackage; files: Record<string, PackedFile> } | null>(null);
  const [error, setError] = useState("");
  const [games, setGames] = useState<MyGame[] | null>(null);
  useEffect(() => {
    getDocs(query(collection(db, "games"), where("memberIds", "array-contains", uid))).then(
      (s) => setGames(s.docs.map((d) => ({ id: d.id, name: (d.data() as GameDoc).name, gm: isGameGm(d.data() as GameDoc, uid) })).sort((a, b) => a.name.localeCompare(b.name))),
      () => setGames([]),
    );
  }, [uid]);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      setOpened(packageFromFile(new Uint8Array(await file.arrayBuffer()), file.name));
    } catch (err) {
      setError(err instanceof Error ? err.message : friendlyError(err));
    }
  };
  if (opened) {
    return <PublishForm pkg={opened.pkg} files={opened.files} onCancel={() => setOpened(null)} onDone={(id) => navigate(`/workshop/${id}`)} />;
  }
  return (
    <section className="panel stack publish-start" aria-label="Publish to the Workshop">
      <div className="row">
        <h2>Publish to the Workshop</h2>
        <span className="grow" />
        <button type="button" className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="publish-start-grid">
        <div className="stack publish-start-card">
          <h3>Upload a file</h3>
          <p className="muted small">A .solp package from Export, or a Weapons and Armor file from the Equipment library. Its pictures come along.</p>
          <label className="button-like go file-pick">
            Choose a file…
            <input type="file" accept=".solp,.json,application/zip,application/json" hidden aria-label="Upload a file to publish" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
          </label>
          {error && <p className="error">{error}</p>}
        </div>
        <div className="stack publish-start-card">
          <h3>From one of your games</h3>
          <p className="muted small">Pick maps, characters, items, effects, Weapons and Armor and more from a game you run, or publish your own character from a game you play.</p>
          {!games && <p className="muted small">Loading your games…</p>}
          {games && !games.length && <p className="muted small">You aren't in any games yet.</p>}
          <ul className="plain publish-start-games">
            {(games ?? []).map((g) => (
              <li key={g.id} className="row wrap">
                <strong className="grow">{g.name}</strong>
                {g.gm ? (
                  <>
                    <Link to={`/games/${g.id}/packages`}>Pick what to publish</Link>
                    <Link to={`/games/${g.id}/equipment`}>Weapons &amp; Armor</Link>
                  </>
                ) : (
                  <Link to={`/games/${g.id}/publish-character`}>Your character</Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
