import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { currentToasts, dismissToast, onToasts } from "./toastStore.ts";

export { toast } from "./toastStore.ts";
const ICONS = { info: Info, ok: CircleCheck, bad: CircleAlert };

export function Toaster() {
  const [list, setList] = useState(currentToasts);
  useEffect(() => onToasts(setList), []);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {list.map((t) => {
        const Icon = ICONS[t.kind];
        return (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <Icon aria-hidden="true" />
            <span>{t.text}</span>
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
              <X aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
