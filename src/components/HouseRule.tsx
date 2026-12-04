import { Link } from "react-router-dom";
import { HOUSE_RULES_TOPIC } from "../../shared/help.ts";

/** Marks a number the rulebook doesn't give yet (HOUSE_RULES in shared/ruleset.ts), linking to Help's list. */
export function HouseRule() {
  return (
    <Link className="chip static house-rule" to={`/help/${HOUSE_RULES_TOPIC}`} title="The rulebook doesn't say this yet: SoLP uses a stand-in. Your GM has the final word." onClick={(e) => e.stopPropagation()}>
      House rule
    </Link>
  );
}
