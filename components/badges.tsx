import { CheckIcon, CloseIcon, WarnIcon } from "@/components/icons";
import type { RowState } from "@/lib/rows";
import type { Evidence } from "@/lib/types";

/** Farba podľa hodnotenia, rovnaké hranice ako vo Filmy. */
function pctClass(value: number): string {
  if (Number.isNaN(value)) return "pct-none";
  return value >= 70 ? "pct-g" : value >= 50 ? "pct-a" : "pct-b";
}

export function PctBadge({ rating = "" }: { rating?: string }) {
  const value = parseInt(rating, 10);
  return <span className={`pct ${pctClass(value)}`}>{Number.isNaN(value) ? "–" : `${value}%`}</span>;
}

export function StateBadge({ label, tone }: Pick<RowState, "label" | "tone"> | { label: string; tone: "busy" }) {
  return <span className={`badge badge-${tone}`}>{label}</span>;
}

const STATE = {
  ok: { icon: CheckIcon, label: "sedí" },
  warn: { icon: WarnIcon, label: "pozor" },
  bad: { icon: CloseIcon, label: "nesedí" }
};

/** Dôvody, prečo je to (alebo nie je) ten istý film. */
export function Why({ evidence }: { evidence: Evidence[] }) {
  return (
    <ul className="why">
      {evidence.map(({ state, text }) => {
        const { icon: Icon, label } = STATE[state] ?? STATE.warn;
        return (
          <li key={text} className={`why-${state}`}>
            <Icon size={12} />
            <span className="sr-only">{label}: </span>
            {text}
          </li>
        );
      })}
    </ul>
  );
}
