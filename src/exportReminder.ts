import { useState } from "react";
import { markExported, marksOf, snooze, type ExportMark, type ExportMarks } from "../shared/exportReminder.ts";

const KEY = "solp-exports";

function read(): ExportMarks {
  try {
    return marksOf(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return {};
  }
}
function write(marks: ExportMarks) {
  try {
    localStorage.setItem(KEY, JSON.stringify(marks));
  } catch {
    // Private windows can refuse storage: the reminder just shows again next time.
  }
}

/** Notes a full export of the game on this device. */
export const noteFullExport = (gameId: string) => write(markExported(read(), gameId, Date.now()));

/** This device's export mark for a game, and "Not now". */
export function useExportMark(gameId: string): [ExportMark | undefined, () => void] {
  const [mark, setMark] = useState(() => read()[gameId]);
  return [
    mark,
    () => {
      const next = snooze(read(), gameId, Date.now());
      write(next);
      setMark(next[gameId]);
    },
  ];
}
