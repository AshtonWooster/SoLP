import { useEffect, type RefObject } from "react";

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard and screen-reader focus for a popup (usability 13): moves into it when it opens (the
 * first field, or else its first button), keeps Tab inside it while `trap` is on, and goes back to
 * whatever opened it when it closes.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, trap = true) {
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const opener = document.activeElement as HTMLElement | null;
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    // A field first (what the popup is for), else the first control after the header's close button.
    if (!box.contains(document.activeElement)) {
      const all = items();
      const first = all.find((el) => el.matches("input, select, textarea")) ?? all.find((el) => el.getAttribute("aria-label") !== "Close") ?? all[0];
      (first ?? box).focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (!trap || e.key !== "Tab") return;
      const all = items();
      if (!all.length) return;
      const [first, last] = [all[0], all[all.length - 1]];
      if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Back to the button that opened it, if it's still on the page.
      // Not if they've clicked into something else on the way out (closing a menu by clicking a field).
      const now = document.activeElement;
      const lost = !now || now === document.body || box.contains(now);
      if (lost && opener && opener.isConnected && typeof opener.focus === "function") opener.focus({ preventScroll: true });
    };
    // Only when the popup opens and closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
