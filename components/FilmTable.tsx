"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FilmRow } from "@/components/FilmRow";
import { SortIcon } from "@/components/icons";
import { csfdSearchUrl } from "@/lib/csfd-url";
import type { SortKey } from "@/lib/list";
import type { Matcher } from "@/lib/matcher";
import { splitCandidates } from "@/lib/rows";
import type { MovieRow } from "@/lib/types";

/** Naraz sa vykreslí iba časť, ďalšie riadky pribudnú pri posúvaní. */
const PAGE = 100;

const COLUMNS: { key: string; label: string; sort?: SortKey }[] = [
  { key: "order", label: "#", sort: "order" },
  { key: "tmdb", label: "TMDb ID", sort: "tmdbId" },
  { key: "title", label: "Názov", sort: "title" },
  { key: "year", label: "Rok", sort: "year" },
  { key: "state", label: "Stav", sort: "state" },
  { key: "link", label: "ČSFD odkaz", sort: "csfdId" },
  { key: "rating", label: "ČSFD %", sort: "rating" },
  { key: "sites", label: "Krížová kontrola" },
  { key: "actions", label: "Akcia" }
];

type Props = {
  rows: MovieRow[];
  /** Mení sa s frontou, filtrom a radením: zoznam potom začne znova od začiatku. */
  listKey: string;
  /** Fronta na rozhodnutie: fungujú klávesové skratky. */
  deciding: boolean;
  workingId: string | null;
  sort: SortKey;
  descending: boolean;
  onSort: (key: SortKey) => void;
  withRating: boolean;
  matcher: Matcher;
  /** Čo ukázať namiesto prázdnej tabuľky. */
  empty: ReactNode;
};

export function FilmTable(props: Props) {
  const { rows, listKey, deciding, workingId, sort, descending, onSort, withRating, matcher, empty } = props;
  const [paging, setPaging] = useState({ listKey, limit: PAGE });
  const limit = paging.listKey === listKey ? paging.limit : PAGE;
  const activeRow = useActiveRow(rows, deciding, matcher);
  const columns = COLUMNS.filter(({ key }) => withRating || key !== "rating");

  return (
    <div className="table-box">
      <table className="films">
        <thead>
          <tr>
            {columns.map(({ key, label, sort: sortKey }) => {
              const current = sortKey === sort;
              const direction = descending ? "descending" : "ascending";
              return (
                <th key={key} aria-sort={current ? direction : undefined} className={`c-${key}`} scope="col">
                  {sortKey ? (
                    <button
                      className={current ? "is-current" : undefined}
                      title={`Zoradiť podľa: ${label}`}
                      type="button"
                      onClick={() => onSort(sortKey)}
                    >
                      {label}
                      <SortIcon dir={current ? (descending ? "desc" : "asc") : undefined} />
                    </button>
                  ) : (
                    label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        {rows.slice(0, limit).map((row) => (
          <FilmRow
            key={row.localId}
            active={row === activeRow}
            matcher={matcher}
            row={row}
            withRating={withRating}
            working={row.localId === workingId}
          />
        ))}
      </table>
      {rows.length ? null : empty}
      {rows.length > limit ? (
        <More key={limit} onReach={() => setPaging({ listKey, limit: limit + PAGE })} />
      ) : null}
    </div>
  );
}

function More({ onReach }: { onReach: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const reach = useRef(onReach);
  useEffect(() => {
    reach.current = onReach;
  });
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) reach.current();
      },
      { rootMargin: "800px" }
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <button ref={ref} className="btn more" type="button" onClick={onReach}>
      Zobraziť ďalšie
    </button>
  );
}

const elementOf = (row: MovieRow) => document.querySelector<HTMLElement>(`[data-id="${CSS.escape(row.localId)}"]`);

/**
 * Pri rozhodovaní je vždy jeden film na rade a dá sa vybaviť klávesmi.
 * Po rozhodnutí nastúpi ten, ktorý sa posunie na jeho miesto.
 */
function useActiveRow(rows: MovieRow[], deciding: boolean, matcher: Matcher): MovieRow | null {
  const [active, setActive] = useState({ id: "", index: 0 });
  const found = rows.findIndex((row) => row.localId === active.id);
  const index = found >= 0 ? found : Math.max(0, Math.min(active.index, rows.length - 1));
  const row = deciding ? (rows[index] ?? null) : null;
  const id = row?.localId ?? "";

  useEffect(() => {
    if (!id || (id === active.id && index === active.index)) return;
    setActive({ id, index });
    // Tlačidlo, na ktoré sa kliklo, zmizlo aj s filmom; klávesnica má pokračovať pri ďalšom.
    if (active.id && document.activeElement === document.body) elementOf(rows[index])?.focus({ preventScroll: true });
  }, [id, index, active, rows]);

  useEffect(() => {
    if (!row) return;
    const film = row;

    function move(step: number) {
      const next = rows[index + step];
      if (!next) return;
      setActive({ id: next.localId, index: index + step });
      const element = elementOf(next);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: "center", behavior: "smooth" });
    }

    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (target.closest("input, select, textarea") || document.querySelector("dialog[open]")) return;
      // Číslice podľa polohy klávesu: na slovenskej klávesnici sú inak až so Shiftom.
      const digit = Number(/^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]);
      const suggestion = splitCandidates(film).suggestions[digit - 1];
      const actions: Record<string, () => void> = {
        arrowdown: () => move(1),
        arrowup: () => move(-1),
        p: () => film.csfdLink && matcher.keep(film),
        n: () => matcher.dismiss(film),
        o: () => window.open(csfdSearchUrl(film.title), "_blank", "noopener"),
        z: () => matcher.undo()
      };
      const action = suggestion ? () => matcher.pick(film, suggestion) : actions[event.key.toLowerCase()];
      if (!action) return;
      event.preventDefault();
      action();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [row, rows, index, matcher]);

  return row;
}
