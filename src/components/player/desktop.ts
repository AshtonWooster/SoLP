import { useEffect, useState } from "react";
import { LAYOUT_KEY, layoutChoiceOf, wantsDesktop, type LayoutChoice } from "../../../shared/desktopPlay.ts";

const readChoice = (): LayoutChoice => {
  try {
    return layoutChoiceOf(localStorage.getItem(LAYOUT_KEY));
  } catch {
    return "auto";
  }
};
const finePointer = () => {
  try {
    return matchMedia("(pointer: fine)").matches;
  } catch {
    return false;
  }
};
const screenNow = () => ({ width: window.innerWidth, height: window.innerHeight, finePointer: finePointer() });

/**
 * Whether the player's screen uses the computer layout (shared/desktopPlay.ts), following the
 * window as it's resized, and this device's pick between the two layouts.
 */
export function useDesktopLayout(): { desktop: boolean; fits: boolean; choice: LayoutChoice; setChoice: (c: LayoutChoice) => void } {
  const [screen, setScreen] = useState(screenNow);
  const [choice, setChoiceState] = useState(readChoice);
  useEffect(() => {
    const update = () => setScreen(screenNow());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const setChoice = (c: LayoutChoice) => {
    setChoiceState(c);
    try {
      if (c === "auto") localStorage.removeItem(LAYOUT_KEY);
      else localStorage.setItem(LAYOUT_KEY, c);
    } catch {
      // Private windows can refuse storage; the pick still holds until the page closes.
    }
  };
  return { desktop: wantsDesktop(screen, choice), fits: wantsDesktop(screen, "desktop"), choice, setChoice };
}
