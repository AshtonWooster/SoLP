import { useSyncExternalStore } from "react";
import { EMPTY_PROGRESS, finishLesson, progressOf, type LessonProgress } from "../shared/lessons.ts";

// Which Learn lessons this device has finished (shared/lessons.ts). Kept in localStorage only, like
// the guided tours, so lessons never read or write the database.

const KEY = "solp-lessons";
const listeners = new Set<() => void>();

function load(): LessonProgress {
  try {
    return progressOf(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return EMPTY_PROGRESS;
  }
}

let state: LessonProgress = load();

function save(next: LessonProgress) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private windows can refuse storage; the tick lasts for this visit.
  }
  listeners.forEach((l) => l());
}

export function useLessonProgress(): LessonProgress {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
    () => EMPTY_PROGRESS,
  );
}

export function markLessonDone(id: string) {
  save(finishLesson(state, id));
}

export function resetLessons() {
  save(EMPTY_PROGRESS);
}
