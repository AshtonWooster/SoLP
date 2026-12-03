import { driver, type Driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";
import { Compass, X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { chapterHere, currentChapter, EMPTY_TOURS, endTour, finishChapter, startTour, tourById, tourStateOf, type TourId, type TourPage, type TourRole, type TourState } from "../shared/tours.ts";
import { motionOff } from "./prefs.ts";

// Guided tours (shared/tours.ts), drawn with Driver.js. Which tours this device has taken lives in
// localStorage only, so tours never touch the database.

const KEY = "solp-tours";
const listeners = new Set<() => void>();

function load(): TourState {
  try {
    return tourStateOf(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return EMPTY_TOURS;
  }
}

let state: TourState = load();

function save(next: TourState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private windows can refuse storage; the tour still runs for this visit.
  }
  listeners.forEach((l) => l());
}

/** React hook: the tours this device has taken, and the one in progress. */
export function useTours(): TourState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
    () => EMPTY_TOURS,
  );
}

/** Starts a tour from the beginning. Its first chapter runs as soon as its page is on screen. */
export function beginTour(id: TourId) {
  running?.destroy();
  save(startTour(state, id));
}

/** Stops the tour in progress; it counts as seen. */
export function stopTour() {
  running?.destroy();
  save(endTour(state));
}

/** Right after signup: the Welcome tour runs on the first page that has the top bar. */
export function queueWelcomeTour() {
  save(startTour(state, "welcome"));
}

let running: Driver | undefined;

/** Opens one chapter. Steps whose target isn't on this page (a switched-off feature, say) are left out. */
function runChapter(found: NonNullable<ReturnType<typeof chapterHere>>) {
  const { tour, chapter, index } = found;
  const lastChapter = index === tour.chapters.length - 1;
  const steps: DriveStep[] = chapter.steps
    .filter((s) => !s.target || document.querySelector(s.target))
    .map((s) => ({ element: s.target, popover: { title: s.title, description: s.body } }));
  if (!steps.length) return;
  const offers = lastChapter ? (tour.offer ?? []).map(tourById).filter((x) => !!x) : [];

  const d = driver({
    steps,
    animate: !motionOff(),
    showProgress: steps.length > 1,
    progressText: "{{current}} of {{total}}",
    nextBtnText: "Next",
    prevBtnText: "Back",
    doneBtnText: lastChapter ? "Done" : "Got it",
    popoverClass: "solp-tour",
    overlayColor: "#000",
    overlayOpacity: 0.6,
    stagePadding: 6,
    stageRadius: 8,
    onPopoverRender: (popover, { driver: drv }) => {
      // The tour's name above the title, and on the last card, buttons for the next tours.
      const kicker = document.createElement("p");
      kicker.className = "solp-tour-kicker";
      kicker.textContent = tour.title;
      popover.wrapper.insertBefore(kicker, popover.title);
      if (offers.length && drv.isLastStep()) {
        const row = document.createElement("div");
        row.className = "solp-tour-offers";
        for (const next of offers) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = next.title;
          b.dataset.offer = next.id;
          b.onclick = () => {
            save(startTour(endTour(state), next.id));
            drv.destroy();
          };
          row.appendChild(b);
        }
        popover.description.after(row);
      }
    },
    onDestroyed: (_el, _step, { reason }) => {
      if (running === d) running = undefined;
      if (reason === "done") save(finishChapter(state, index));
      else if (reason === "close" || reason === "escape" || reason === "overlay") save(endTour(state));
      // "api": we closed it ourselves (another tour started, or the page went away).
    },
  });
  running?.destroy();
  running = d;
  d.drive();
}

/**
 * Put on a screen once its content is on screen: runs the chapter of the tour in progress that
 * belongs on this page, if there is one. Renders nothing.
 */
export function TourStop({ page, role }: { page: TourPage; role?: TourRole }) {
  const tours = useTours();
  const found = chapterHere(tours, page, role);
  const key = found ? `${found.tour.id}:${found.index}` : "";
  useEffect(() => {
    if (!found || running?.isActive()) return;
    // A moment for the page to settle (images, fonts) so the spotlight lands in the right place.
    const timer = window.setTimeout(() => runChapter(found), 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => running?.destroy(), []);
  return null;
}

/** While a tour waits for its next page: a small note saying where to go, with a way out. */
export function TourPill() {
  const tours = useTours();
  const now = currentChapter(tours);
  if (!now) return null;
  return (
    <aside className="tour-pill" aria-label={now.tour.title}>
      <Compass aria-hidden="true" />
      <span>
        <strong>{now.tour.title}</strong>
        <span className="muted small">{now.chapter.goHint}</span>
      </span>
      <button type="button" className="icon" aria-label="End the tour" title="End the tour" onClick={stopTour}>
        <X aria-hidden="true" />
      </button>
    </aside>
  );
}
