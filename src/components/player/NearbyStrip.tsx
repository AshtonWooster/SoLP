// On a player's phone, with "Players use things on the map" on: the doors and things beside their
// character they can use (shared/mapThings.ts), one tap each. Shows nothing when there are none.
import { DoorClosed, DoorOpen } from "lucide-react";
import { nearbyFor, thingVerb } from "../../../shared/mapThings.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { useT } from "../../i18n/index.ts";

export function NearbyStrip({ table, uid, act }: { table: TableState; uid: string; act: (a: TableAction) => unknown }) {
  const t = useT();
  const { items, doors } = nearbyFor(table, uid);
  if (!items.length && !doors.length) return null;
  return (
    <div className="nearby-strip" role="group" aria-label={t("play.nearby")}>
      <span className="muted small">{t("play.nearby")}</span>
      {items.map((i) => (
        <button key={i.id} type="button" className="chip" onClick={() => act({ type: "useThing", itemId: i.id })}>
          {thingVerb(i.thing!.kind)} {i.name || t(`play.thing.${i.thing!.kind}`)}
        </button>
      ))}
      {doors.map((w) => (
        <button key={w.id} type="button" className="chip" onClick={() => act({ type: "setDoor", wallId: w.id, open: !w.open })}>
          {w.open ? <DoorOpen aria-hidden="true" /> : <DoorClosed aria-hidden="true" />} {w.open ? t("play.closeDoor") : w.locked ? t("play.openLockedDoor") : t("play.openDoor")}
        </button>
      ))}
    </div>
  );
}
