import { csfdIdFromUrl } from "./csfd-url.ts";
import { isSuspicious, STATE_ORDER, stateOf } from "./rows.ts";
import { normalizeText } from "./title.ts";
import type { MovieRow } from "./types.ts";

/* Radenie, filtrovanie a hľadanie v zozname filmov. */

export type SortKey = "order" | "title" | "year" | "tmdbId" | "csfdId" | "rating" | "state";
export type Filter = "all" | "suspicious" | "unrated" | "high" | "mid" | "low";

export type ListOptions = { search: string; filter: Filter; sort: SortKey; descending: boolean };

const collator = new Intl.Collator("sk", { numeric: true, sensitivity: "base" });

const NUMBER_OF: Record<Exclude<SortKey, "title">, (row: MovieRow) => number> = {
  order: (row) => parseInt(row.orderNumber, 10),
  year: (row) => parseInt(row.year, 10),
  tmdbId: (row) => parseInt(row.tmdbId, 10),
  csfdId: (row) => parseInt(csfdIdFromUrl(row.csfdLink), 10),
  rating: (row) => parseInt(row.csfdRating, 10),
  state: (row) => STATE_ORDER.indexOf(stateOf(row).label)
};

function sortRows(rows: MovieRow[], key: SortKey, descending: boolean): MovieRow[] {
  const sign = descending ? -1 : 1;
  if (key === "title") return [...rows].sort((a, b) => sign * collator.compare(a.title, b.title));
  const valueOf = NUMBER_OF[key];
  return rows
    .map((row) => ({ row, value: valueOf(row) }))
    .sort((a, b) => {
      // Filmy bez hodnoty idú na koniec pri oboch smeroch.
      const missing = Number(Number.isNaN(a.value)) - Number(Number.isNaN(b.value));
      return missing || (Number.isNaN(a.value) ? 0 : sign * (a.value - b.value));
    })
    .map(({ row }) => row);
}

function passes(row: MovieRow, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "suspicious") return isSuspicious(row);
  const rating = parseInt(row.csfdRating, 10);
  if (filter === "unrated") return Boolean(row.csfdLink) && Number.isNaN(rating);
  if (filter === "high") return rating >= 70;
  if (filter === "mid") return rating >= 50 && rating < 70;
  return rating < 50;
}

const texts = new WeakMap<MovieRow, string>();

function textOf(row: MovieRow): string {
  let text = texts.get(row);
  if (text === undefined) {
    const names = [row.title, ...(row.otherTitles ?? []), ...(row.directors ?? [])];
    text = `${normalizeText(names.join(" "))} ${row.year} ${row.tmdbId} ${row.imdbId ?? ""} ${csfdIdFromUrl(row.csfdLink)}`;
    texts.set(row, text);
  }
  return text;
}

/** „#697“ nájde film podľa poradia, inak musia sedieť všetky slová. */
function searchRows(rows: MovieRow[], query: string): MovieRow[] {
  const order = /^#\s*(\d+)$/.exec(query.trim())?.[1];
  if (order) return rows.filter((row) => row.orderNumber === order);
  const words = normalizeText(query).split(" ").filter(Boolean);
  return words.length ? rows.filter((row) => words.every((word) => textOf(row).includes(word))) : rows;
}

export function listRows(rows: MovieRow[], { search, filter, sort, descending }: ListOptions): MovieRow[] {
  const visible = searchRows(rows, search).filter((row) => passes(row, filter));
  return sortRows(visible, sort, descending);
}
