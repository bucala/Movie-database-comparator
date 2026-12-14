import type { MovieRow } from "@/lib/types";

const statusLabels: Record<MovieRow["status"], string> = {
  idle: "Čaká",
  loading: "Hľadám…",
  matched: "Spárované",
  not_found: "Nenašlo sa",
  error: "Chyba"
};

export function StatusChip({ row }: { row: Pick<MovieRow, "status" | "needsReview"> }) {
  if (row.status === "matched" && row.needsReview) {
    return <span className="st st-review">Overiť</span>;
  }
  return <span className={`st st-${row.status}`}>{statusLabels[row.status]}</span>;
}

export function pctClass(rating: string): string {
  const n = parseInt(rating, 10);
  if (Number.isNaN(n)) return "pct-none";
  return n >= 70 ? "pct-g" : n >= 50 ? "pct-a" : "pct-b";
}

/** ČSFD % odznak — rovnaký ako karta filmu vo Filmy. */
export function PctBadge({ rating, onClick, title }: { rating: string; onClick?: () => void; title?: string }) {
  const n = parseInt(rating, 10);
  return (
    <button className={`pct-badge ${pctClass(rating)}`} title={title} type="button" onClick={onClick}>
      <span className="pct-badge-lbl">ČSFD</span>
      <span className="pct-badge-val">{Number.isNaN(n) ? "—" : `${n}%`}</span>
    </button>
  );
}
