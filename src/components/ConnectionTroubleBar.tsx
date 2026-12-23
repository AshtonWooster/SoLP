import { useState } from "react";
import { WifiOff } from "lucide-react";
import { troubleText } from "../../shared/connectionTrouble.ts";

/**
 * On the hosting GM screen: who keeps failing to connect, or that this browser can't host at all
 * (shared/connectionTrouble.ts). Dismissed until the list of names changes.
 */
export function ConnectionTroubleBar({ trouble, warning }: { trouble?: string[]; warning?: string }) {
  const text = warning ?? (trouble?.length ? troubleText(trouble) : "");
  const [dismissed, setDismissed] = useState("");
  if (!text || dismissed === text) return null;
  return (
    <div className="standby-bar connection-bar" role="alert">
      <span>
        <WifiOff aria-hidden="true" /> {text}
      </span>
      <button type="button" className="small" onClick={() => setDismissed(text)}>
        Dismiss
      </button>
    </div>
  );
}
