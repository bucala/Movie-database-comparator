"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { downloadTextFile, movieRowsToCsv } from "@/lib/csv";
import { applyTheme, getInitialTheme, type Theme } from "@/lib/theme";
import {
  MATCH_DELAY_DEFAULT_MS,
  type MovieRow,
  type RatingFilter,
  type StatusFilter
} from "@/lib/types";
import { EmptyStateIcon } from "@/components/icons";
import { MovieTableRow } from "@/components/MovieTableRow";
import { MovieToolbar } from "@/components/MovieToolbar";
import { useFileImport } from "@/hooks/useFileImport";
import { useMovieMatching } from "@/hooks/useMovieMatching";

type SortKey = "orderNumber" | "tmdbId" | "csfdId";
type SortDirection = "asc" | "desc";

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Všetky" },
  { value: "matched", label: "Spárované" },
  { value: "not_found", label: "Nenašlo sa" },
  { value: "idle", label: "Čaká" },
  { value: "error", label: "Chyba" },
  { value: "loading", label: "Načítavam" }
];

const RATING_FILTER_OPTIONS: { value: RatingFilter; label: string }[] = [
  { value: "all", label: "Všetky" },
  { value: "none", label: "Bez hodnotenia" },
  { value: "high", label: "≥ 70 %" },
  { value: "mid", label: "50 – 69 %" },
  { value: "low", label: "< 50 %" }
];

function parseRatingNum(r: string): number | null {
  const n = parseInt(r);
  return isNaN(n) ? null : n;
}

function matchesRatingFilter(row: MovieRow, filter: RatingFilter): boolean {
  if (filter === "all") return true;
  const n = parseRatingNum(row.csfdRating);
  if (filter === "none") return n === null;
  if (n === null) return false;
  if (filter === "high") return n >= 70;
  if (filter === "mid") return n >= 50 && n < 70;
  if (filter === "low") return n < 50;
  return true;
}

function extractCsfdId(link: string): string {
  return link.match(/\/film\/(\d+)/)?.[1] ?? "";
}

function normalizeSearchValue(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function rowMatchesSearch(row: MovieRow, query: string): boolean {
  const normalizedQuery = normalizeSearchValue(query.trim());
  if (!normalizedQuery) return true;
  const csfdId = extractCsfdId(row.csfdLink);
  const haystack = [
    row.orderNumber, row.tmdbId, csfdId, row.title,
    row.year, row.tmdbLink, row.csfdLink, row.csfdRating, row.status
  ].join(" ");
  return normalizeSearchValue(haystack).includes(normalizedQuery);
}

function compareIds(a: string, b: string) {
  const aNum = Number.parseInt(a, 10);
  const bNum = Number.parseInt(b, 10);
  if (Number.isFinite(aNum) && Number.isFinite(bNum)) return aNum - bNum;
  if (Number.isFinite(aNum)) return -1;
  if (Number.isFinite(bNum)) return 1;
  return a.localeCompare(b);
}

export function MovieMatcherTable() {
  const [rows, setRows] = useState<MovieRow[]>([]);
  const [skipFirstRow, setSkipFirstRow] = useState(false);
  const [ignoreRating, setIgnoreRating] = useState(false);
  const [matchDelayMs, setMatchDelayMs] = useState(MATCH_DELAY_DEFAULT_MS);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>("all");
  const [apiToken, setApiToken] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");
  const [searchDraft, setSearchDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("orderNumber");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  const settingsRef = useRef<HTMLDivElement>(null);

  // Getter funkcia — vždy vracia aktuálne rows (bez stale closure)
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const getRows = () => rowsRef.current;

  function updateRow(localId: string, patch: Partial<MovieRow>) {
    setRows((curr) => curr.map((r) => r.localId === localId ? { ...r, ...patch } : r));
  }

  const { isMatching, runMatching, stopMatching } = useMovieMatching(
    getRows,
    updateRow,
    apiToken,
    ignoreRating,
    matchDelayMs
  );

  const { fileName, importError, handleFileChange, clearError } = useFileImport(
    skipFirstRow,
    (loadedRows) => {
      setRows(loadedRows);
      setStatusFilter("all");
      setRatingFilter("all");
      setSearchDraft("");
      setSearchQuery("");
    }
  );

  useEffect(() => {
    const t = getInitialTheme();
    setTheme(t);
    applyTheme(t);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function toggleTheme() {
    const next: Theme = theme === "light" ? "dark" : "light";
    setTheme(next);
    applyTheme(next);
  }

  function toggleSort(nextKey: SortKey) {
    if (sortKey === nextKey) {
      setSortDirection((d) => d === "asc" ? "desc" : "asc");
      return;
    }
    setSortKey(nextKey);
    setSortDirection("asc");
  }

  const stats = useMemo(() => rows.reduce(
    (acc, row) => {
      acc.total += 1;
      if (row.status === "matched") acc.matched += 1;
      if (row.status === "not_found" || row.status === "error") acc.unmatched += 1;
      return acc;
    },
    { total: 0, matched: 0, unmatched: 0 }
  ), [rows]);

  const progress = useMemo(() => {
    if (!rows.length) return 0;
    const done = rows.filter((r) => r.status !== "idle" && r.status !== "loading").length;
    return Math.round((done / rows.length) * 100);
  }, [rows]);

  const filteredRows = useMemo(() => rows.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (!ignoreRating && ratingFilter !== "all" && !matchesRatingFilter(r, ratingFilter)) return false;
    if (!rowMatchesSearch(r, searchQuery)) return false;
    return true;
  }), [rows, statusFilter, ratingFilter, ignoreRating, searchQuery]);

  const displayRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let aVal: string, bVal: string;
      if (sortKey === "orderNumber") { aVal = a.orderNumber; bVal = b.orderNumber; }
      else if (sortKey === "tmdbId") { aVal = a.tmdbId; bVal = b.tmdbId; }
      else { aVal = extractCsfdId(a.csfdLink); bVal = extractCsfdId(b.csfdLink); }
      const result = compareIds(aVal, bVal);
      return sortDirection === "asc" ? result : -result;
    });
  }, [filteredRows, sortDirection, sortKey]);

  function exportCsv() {
    downloadTextFile("filmy-s-csfd-linkami.csv", movieRowsToCsv(rows), "text/csv;charset=utf-8");
  }

  function exportJson() {
    const payload = rows.map((r) => ({
      orderNumber: r.orderNumber, tmdbId: r.tmdbId, year: r.year,
      title: r.title, tmdbLink: r.tmdbLink, csfdLink: r.csfdLink,
      csfdRating: r.csfdRating, status: r.status
    }));
    downloadTextFile(
      "filmy-s-csfd-linkami.json",
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8"
    );
  }

  const matchingProgress = isMatching ? progress : null;
  const showRatingCol = !ignoreRating;
  const colSpanTotal = showRatingCol ? 9 : 8;

  return (
    <div className="flex flex-col gap-5">
      <MovieToolbar
        stats={stats}
        fileName={fileName}
        importError={importError}
        apiToken={apiToken}
        skipFirstRow={skipFirstRow}
        ignoreRating={ignoreRating}
        matchDelayMs={matchDelayMs}
        showSettings={showSettings}
        theme={theme}
        matchingProgress={matchingProgress}
        onFileChange={handleFileChange}
        onApiTokenChange={setApiToken}
        onSkipFirstRowChange={setSkipFirstRow}
        onIgnoreRatingChange={(v) => { setIgnoreRating(v); if (v) setRatingFilter("all"); }}
        onMatchDelayChange={setMatchDelayMs}
        onToggleSettings={() => setShowSettings((v) => !v)}
        onToggleTheme={toggleTheme}
        onClearError={clearError}
        settingsRef={settingsRef}
      />

      {/* Akčné tlačidlá + filtre */}
      <div className="flex flex-wrap items-center gap-3">
        <form
          className="flex min-w-0 flex-wrap items-center gap-2"
          onSubmit={(e) => { e.preventDefault(); setSearchQuery(searchDraft); }}
        >
          <input
            className="min-w-64 rounded-md border px-3 py-2.5 text-sm outline-none transition"
            placeholder="Hľadať TMDb ID, ČSFD ID, názov..."
            style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
            type="search"
            value={searchDraft}
            onChange={(e) => {
              setSearchDraft(e.target.value);
              if (!e.target.value) setSearchQuery("");
            }}
          />
          <button
            className="rounded-md px-4 py-2.5 text-sm font-semibold transition"
            style={{ background: "var(--spruce)", color: "var(--accent-contrast)" }}
            type="submit"
          >
            Hľadať
          </button>
          {searchQuery ? (
            <button
              className="rounded-md border px-3 py-2.5 text-sm font-semibold transition"
              style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
              type="button"
              onClick={() => { setSearchDraft(""); setSearchQuery(""); }}
            >
              Vyčistiť
            </button>
          ) : null}
        </form>

        <button
          className="rounded-md px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed"
          disabled={!rows.length || isMatching}
          style={{
            background: rows.length && !isMatching ? "var(--spruce)" : "var(--text-faint)",
            color: rows.length && !isMatching ? "var(--accent-contrast)" : "var(--surface)"
          }}
          type="button"
          onClick={() => runMatching(false)}
        >
          Spustiť párovanie
        </button>
        <button
          className="rounded-md border px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed"
          disabled={!rows.length || isMatching}
          style={{
            background: "var(--surface)",
            borderColor: rows.length && !isMatching ? "var(--spruce)" : "var(--border)",
            color: rows.length && !isMatching ? "var(--spruce)" : "var(--text-faint)"
          }}
          title="Spáruje iba riadky bez ČSFD linku"
          type="button"
          onClick={() => runMatching(true)}
        >
          Dopárovať
        </button>
        <button
          className="rounded-md border px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed"
          disabled={!isMatching}
          style={{ background: "var(--surface)", borderColor: "var(--border)", color: isMatching ? "var(--text)" : "var(--text-faint)" }}
          type="button"
          onClick={stopMatching}
        >
          Zastaviť
        </button>
        <button
          className="rounded-md border px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed"
          disabled={!rows.length}
          style={{ background: "var(--surface)", borderColor: "var(--border)", color: rows.length ? "var(--text)" : "var(--text-faint)" }}
          type="button"
          onClick={exportCsv}
        >
          Exportovať CSV
        </button>
        <button
          className="rounded-md border px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed"
          disabled={!rows.length}
          style={{ background: "var(--surface)", borderColor: "var(--border)", color: rows.length ? "var(--text)" : "var(--text-faint)" }}
          type="button"
          onClick={exportJson}
        >
          Exportovať JSON
        </button>

        {/* Filtre */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-sm" style={{ color: "var(--text-muted)" }}>Stav:</span>
          <select
            className="rounded-md border px-3 py-2 text-sm transition"
            style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          >
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          {!ignoreRating && (
            <>
              <span className="text-sm" style={{ color: "var(--text-muted)" }}>Hodnotenie:</span>
              <select
                className="rounded-md border px-3 py-2 text-sm transition"
                style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
                value={ratingFilter}
                onChange={(e) => setRatingFilter(e.target.value as RatingFilter)}
              >
                {RATING_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </>
          )}

          {(statusFilter !== "all" || ratingFilter !== "all" || searchQuery) && (
            <span className="text-sm" style={{ color: "var(--text-faint)" }}>
              {displayRows.length} / {rows.length}
            </span>
          )}
        </div>
      </div>

      {/* Tabuľka */}
      <div
        className="overflow-hidden rounded-lg border"
        style={{ background: "var(--surface)", borderColor: "var(--border)", boxShadow: "var(--shadow)" }}
      >
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y text-sm" style={{ borderColor: "var(--border)" }}>
            <thead style={{ background: "var(--mist)" }}>
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  <SortHeader activeKey={sortKey} direction={sortDirection} label="#" sortKey="orderNumber" onSort={toggleSort} />
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  <SortHeader activeKey={sortKey} direction={sortDirection} label="TMDb ID" sortKey="tmdbId" onSort={toggleSort} />
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Názov</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Rok</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  <SortHeader activeKey={sortKey} direction={sortDirection} label="ČSFD ID" sortKey="csfdId" onSort={toggleSort} />
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>ČSFD Link</th>
                {showRatingCol && (
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Hodnotenie</th>
                )}
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Akcia</th>
              </tr>
            </thead>
            <tbody>
              {displayRows.length ? (
                displayRows.map((row) => (
                  <MovieTableRow
                    key={row.localId}
                    row={row}
                    showRatingCol={showRatingCol}
                    onUpdate={updateRow}
                  />
                ))
              ) : (
                <tr>
                  <td className="px-4 py-16 text-center" colSpan={colSpanTotal} style={{ color: "var(--text-faint)" }}>
                    {rows.length === 0 ? (
                      <div className="flex flex-col items-center gap-3">
                        <EmptyStateIcon />
                        <div>
                          <p className="font-medium text-sm" style={{ color: "var(--text-muted)" }}>Žiadne dáta</p>
                          <p className="text-xs mt-1">Nahraj CSV alebo JSON súbor vo formáte: poradové číslo, TMDb ID, rok, názov, TMDb link.</p>
                        </div>
                      </div>
                    ) : (
                      <span>Žiadne záznamy pre zvolený filter.</span>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SortHeader({
  activeKey, direction, label, sortKey, onSort
}: {
  activeKey: SortKey;
  direction: SortDirection;
  label: string;
  sortKey: SortKey;
  onSort: (key: SortKey) => void;
}) {
  const isActive = activeKey === sortKey;
  const arrow = isActive ? (direction === "asc" ? "↑" : "↓") : "↕";
  return (
    <button
      aria-label={`Radiť podľa ${label}`}
      className="inline-flex items-center gap-1.5 uppercase tracking-wide transition hover:opacity-80"
      style={{ color: isActive ? "var(--spruce)" : "var(--text-muted)" }}
      type="button"
      onClick={() => onSort(sortKey)}
    >
      <span>{label}</span>
      <span aria-hidden="true" className="text-sm leading-none">{arrow}</span>
    </button>
  );
}
