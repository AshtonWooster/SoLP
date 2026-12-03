import { useEffect, useRef, useState } from "react";
import type { User } from "../../shared/types.ts";
import { MapEditorTable, type MapEditorSnapshot } from "./mapEditor.ts";

/** The standalone Map editor's table: map edits saved straight to the game, without hosting it (src/net/mapEditor.ts). */
export function useMapEditorTable(gameId: string, user: User | null | undefined, isGm: boolean) {
  const [snapshot, setSnapshot] = useState<MapEditorSnapshot>({ status: "checking", saving: false });
  const ref = useRef<MapEditorTable | null>(null);

  useEffect(() => {
    if (!isGm || !user) return;
    const editor = new MapEditorTable(gameId, { uid: user.id, role: "gm", displayName: user.displayName });
    ref.current = editor;
    const unsub = editor.subscribe(setSnapshot);
    editor.start();
    // Save before the tab goes away, or when it's hidden (say, to open the GM screen in another tab).
    const onHide = () => void editor.flush();
    const onVisibility = () => document.visibilityState === "hidden" && onHide();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      unsub();
      void editor.stop();
      ref.current = null;
    };
  }, [gameId, user?.id, isGm]);

  return { snapshot, editor: ref.current };
}
