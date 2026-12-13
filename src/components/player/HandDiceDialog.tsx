// Roll your own dice (shared/handDice.ts): the phone asks what a player's real dice rolled. Small
// dice get a button per face; a d20 gets a number box. "Let the app roll" sends nothing extra.
import { useState } from "react";
import { faceOk, type HandDie } from "../../../shared/handDice.ts";
import { Overlay } from "./Overlay.tsx";
import { useT } from "../../i18n/index.ts";

export interface HandDiceAsk {
  title: string;
  dice: { label: string; sides: number; purpose: HandDie["purpose"]; key?: string }[];
}

/** Dice up to this size get a button per face. */
const BUTTONS_UP_TO = 12;

export function HandDiceDialog({ ask, onDone, onCancel }: { ask: HandDiceAsk; onDone: (dice: HandDie[]) => void; onCancel: () => void }) {
  const t = useT();
  const [faces, setFaces] = useState<(number | undefined)[]>(() => ask.dice.map(() => undefined));
  const set = (i: number, v: number | undefined) => setFaces((f) => f.map((x, j) => (j === i ? v : x)));
  const ready = ask.dice.every((d, i) => faceOk(faces[i], d.sides));
  const send = () => onDone(ask.dice.map((d, i) => ({ purpose: d.purpose, sides: d.sides, face: faces[i]!, ...(d.key ? { key: d.key } : {}) })));
  return (
    <Overlay title={ask.title} onClose={onCancel} className="hand-dice">
      <p className="muted small">{t("handDice.hint")}</p>
      <ol className="hand-dice-list">
        {ask.dice.map((d, i) => (
          <li key={i} className="hand-die">
            <span className="hand-die-label">
              <strong>{d.label}</strong> <span className="muted">d{d.sides}</span>
            </span>
            {d.sides <= BUTTONS_UP_TO ? (
              <span className="hand-die-faces" role="radiogroup" aria-label={t("handDice.faceOf", { die: d.label })}>
                {Array.from({ length: d.sides }, (_, k) => k + 1).map((n) => (
                  <button type="button" key={n} role="radio" aria-checked={faces[i] === n} className={"hand-face" + (faces[i] === n ? " on" : "")} onClick={() => set(i, n)}>
                    {n}
                  </button>
                ))}
              </span>
            ) : (
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={d.sides}
                className="hand-die-input"
                aria-label={t("handDice.faceOf", { die: d.label })}
                value={faces[i] ?? ""}
                onChange={(e) => set(i, e.target.value === "" ? undefined : Math.round(Number(e.target.value)))}
                autoFocus={i === 0}
              />
            )}
          </li>
        ))}
      </ol>
      <div className="row hand-dice-actions">
        <button type="button" className="go" disabled={!ready} onClick={send}>
          {t("handDice.use")}
        </button>
        <button type="button" onClick={() => onDone([])}>
          {t("handDice.appRolls")}
        </button>
      </div>
    </Overlay>
  );
}
