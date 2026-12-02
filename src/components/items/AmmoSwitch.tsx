import type { InventoryItem } from "../../../shared/character.ts";
import { Overlay } from "../player/Overlay.tsx";

/**
 * Asks whether to switch to the Ammo the player clicked in their inventory (Game setting "Switch Ammo
 * from the inventory"). Their Ranged Pages then fire it without asking.
 */
export function AmmoSwitch({ item, current, onSwitch, onClose }: { item: InventoryItem; current: InventoryItem | undefined; onSwitch: () => void; onClose: () => void }) {
  const name = item.name || "this Ammo";
  const loaded = current?.id === item.id;
  return (
    <Overlay title={loaded ? "Loaded Ammo" : "Switch Ammo?"} onClose={onClose}>
      {loaded ? (
        <p className="small">
          Your Ranged Pages already fire <strong>{name}</strong> ({item.count} left).
        </p>
      ) : (
        <p className="small">
          Switch to <strong>{name}</strong> ({item.count} left)? Your Ranged Pages will fire it from now on
          {current ? (
            <>
              {" "}
              instead of <strong>{current.name || "your current Ammo"}</strong>
            </>
          ) : null}
          .
        </p>
      )}
      {item.description && <p className="muted small pre">{item.description}</p>}
      <div className="row">
        <button type="button" onClick={onClose}>
          {loaded ? "Close" : "Cancel"}
        </button>
        {!loaded && (
          <button
            type="button"
            className="big-button"
            onClick={() => {
              onSwitch();
              onClose();
            }}
          >
            Switch to {name}
          </button>
        )}
      </div>
    </Overlay>
  );
}
