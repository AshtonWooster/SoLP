import type { ReactNode } from "react";

/** The same empty state everywhere (design/cohesion-audit): an icon, one line, and what to do next. */
export function EmptyState({ icon, title, line, children }: { icon?: ReactNode; title: string; line?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty-state panel">
      {icon && <span className="empty-state-icon">{icon}</span>}
      <strong className="empty-state-title">{title}</strong>
      {line && <p className="muted">{line}</p>}
      {children && <div className="empty-state-actions">{children}</div>}
    </div>
  );
}
