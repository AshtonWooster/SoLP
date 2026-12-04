import { Eye, EyeOff } from "lucide-react";

/**
 * The GM's switch on an effect or item library entry: hide it from players (boss Passives, loot not
 * found yet) or show it again (shared/hiddenLibrary.ts).
 */
export function HideToggle({ hidden, what, onChange }: { hidden: boolean; what: "item" | "effect"; onChange: (hide: boolean) => void }) {
  return (
    <div className="row wrap hide-toggle" data-hidden={hidden || undefined}>
      <button type="button" className={"chip" + (hidden ? " active" : "")} aria-pressed={hidden} onClick={() => onChange(!hidden)}>
        {hidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {hidden ? "Hidden from players" : "Hide from players"}
      </button>
      <span className="muted small">
        {hidden
          ? `Only GMs can see this ${what}. ${what === "item" ? "Giving it to a player shows them their copy." : "Players see its name on a token only if the token shows Effects."} Tap to show it to players again.`
          : `Players can browse this ${what} in the library. Hide it to keep it secret until it comes up.`}
      </span>
    </div>
  );
}
