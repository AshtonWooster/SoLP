import { BadgeCheck, ShieldCheck } from "lucide-react";
import { BADGE_LABEL, type CreatorBadge as Badge } from "../../../shared/workshop.ts";

/** "Admin" or "Trusted creator" beside a Workshop name. Only the Cloud Functions set it, so a name can't fake it. */
export function CreatorBadge({ badge }: { badge?: Badge }) {
  if (!badge) return null;
  const Icon = badge === "admin" ? ShieldCheck : BadgeCheck;
  const title = badge === "admin" ? "Runs SoLP's Workshop" : "An admin trusts this creator: their listings go public without waiting";
  return (
    <span className={`chip static creator-badge badge-${badge}`} title={title}>
      <Icon aria-hidden="true" /> {BADGE_LABEL[badge]}
    </span>
  );
}
