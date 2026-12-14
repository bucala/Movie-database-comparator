"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  CloseIcon,
  DownloadIcon,
  EmptyStateIcon,
  FileJsonIcon,
  GearIcon,
  LogoIcon,
  PlayIcon,
  RefillIcon,
  SearchIcon,
  SortIcon,
  StopIcon,
  UploadIcon
} from "@/components/icons";
import { extractCsfdId, MovieTableRow } from "@/components/MovieTableRow";
import { SettingsPanel } from "@/components/SettingsPanel";
import { useFileImport } from "@/hooks/useFileImport";
import { useMovieMatching } from "@/hooks/useMovieMatching";
import { downloadTextFile, movieRowsToCsv } from "@/lib/csv";
import { applySkin, getInitialSkin, type Skin } from "@/lib/theme";
import {
  MATCH_DELAY_DEFAULT_MS,
  MATCH_DELAY_MAX_MS,
  MATCH_DELAY_MIN_MS,
  type MovieRow,
  type RatingFilter,
  type StatusFilter
} from "@/lib/types";

type SortKey = "orderNumber" | "tmdbId" | "csfdId" | "title" | "rating" | "score";
type SortDirection = "asc" | "desc";

const PAGE_SIZE = 200;
const SESSION_KEY = "matcher_session_v1";
const PREFS_KEY = "matcher_prefs_v1";

const RATING_FILTER_OPTIONS: { value: RatingFilter; label: string }[] = [
  { value: "all", label: "Hodnotenie: všetky" },
  { value: "none", label: "Bez hodnotenia" },
  { value: "high", label: "≥ 70 %" },
  { value: "mid", label: "50 – 69 %" },
  { value: "low", label: "< 50 %" }
];

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "orderNumber", label: "Poradie #" },
  { value: "title", label: "Názov" },
  { value: "tmdbId", label: "TMDb ID" },
  { value: "csfdId", label: "ČSFD ID" },
  { value: "rating", label: "Hodnotenie" },
  { value: "score", label: "Zhoda" }
];

function ratingNum(r: string): number | null {
  const n = parseInt(r, 10);
  return Number.isNaN(n) ? null : n;
}

function matchesRatingFilter(row: MovieRow, filter: RatingFilter): boolean {
  if (filter === "all") return true;
  const n = ratingNum(row.csfdRating);
  if (filter === "none") return n === null;
  if (n === null) return false;
  if (filter === "high") return n >= 70;
  if (filter === "mid") return n >= 50 && n < 70;
  return n < 50;
}

function matchesStatus(row: MovieRow, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "review") return row.status === "matched" && Boolean(row.needsReview);
  if (filter === "matched") return row.status === "matched" && !row.needsReview;
  return row.status === filter;
}

function normalizeSearch(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function compareNumeric(a: string | number | null | undefined, b: string | number | null | undefined) {
  const an = typeof a === "number" ? a : Number.parseInt(String(a ?? ""), 10);
  const bn = typeof b === "number" ? b : Number.parseInt(String(b ?? ""), 10);
  const aOk = Number.isFinite(an);
  const bOk = Number.isFinite(bn);
  if (aOk && bOk) return an - bn;
  if (aOk) return -1;
  if (bOk) return 1;
  return 0;
}

/** Riadky bez prechodných stavov — na uloženie do localStorage. */
function toStoredRows(rows: MovieRow[]): MovieRow[] {
  return rows.map((r) => ({
    ...r,
    status: r.status === "loading" ? (r.csfdLink ? "matched" : "idle") : r.status,
    candidates: r.candidates?.slice(0, 5)
  }));
}

export function MatcherApp() {
  const [rows, setRows] = useState<MovieRow[]>([]);
  const [skin, setSkin] = useState<Skin>("dark");
  const [skipFirstRow, setSkipFirstRow] = useState(false);
  const [ignoreRating, setIgnoreRating] = useState(false);
  const [matchDelayMs, setMatchDelayMs] = useState(MATCH_DELAY_DEFAULT_MS);
  const [apiToken, setApiToken] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>("all");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("orderNumber");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [showSettings, setShowSettings] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const getRows = useCallback(() => rowsRef.current, []);

  const notify = useCallback((text: string, err = false) => {
    setToast({ text, err });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);

  const updateRow = useCallback((localId: string, patch: Partial<MovieRow>) => {
    setRows((curr) => curr.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
  }, []);

  const matching = useMovieMatching(getRows, updateRow, apiToken, ignoreRating, matchDelayMs, notify);
  const { isMatching, progress } = matching;

  const { fileName, importError, handleFileChange, clearError, setFileName } = useFileImport(skipFirstRow, (loaded, name) => {
    setRows(loaded);
    setStatusFilter("all");
    setRatingFilter("all");
    setSearch("");
    setVisibleCount(PAGE_SIZE);
    notify(`Načítaných ${loaded.length} filmov zo súboru ${name}`);
  });

  useEffect(() => {
    if (importError) {
      notify(importError, true);
      clearError();
    }
  }, [importError, clearError, notify]);

  // ── Načítanie skinu, preferencií a uloženej session ───────────────
  useEffect(() => {
    setSkin(getInitialSkin());
    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
      if (typeof prefs.ignoreRating === "boolean") setIgnoreRating(prefs.ignoreRating);
      if (typeof prefs.skipFirstRow === "boolean") setSkipFirstRow(prefs.skipFirstRow);
      if (typeof prefs.matchDelayMs === "number")
        setMatchDelayMs(Math.min(MATCH_DELAY_MAX_MS, Math.max(MATCH_DELAY_MIN_MS, prefs.matchDelayMs)));
      setApiToken(localStorage.getItem("matcher_token") ?? "");
      const session = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as { rows?: MovieRow[]; fileName?: string } | null;
      if (session?.rows?.length) {
        setRows(session.rows);
        setFileName(session.fileName ?? "");
        notify(`Obnovená posledná práca (${session.rows.length} filmov)`);
      }
    } catch {
      /* poškodené úložisko ignoruj */
    }
    setHydrated(true);
  }, [notify, setFileName]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ignoreRating, skipFirstRow, matchDelayMs }));
      localStorage.setItem("matcher_token", apiToken);
    } catch {}
  }, [hydrated, ignoreRating, skipFirstRow, matchDelayMs, apiToken]);

  // Automatické ukladanie práce (s oneskorením, aby sa neukladalo pri každom riadku)
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      try {
        if (rows.length) localStorage.setItem(SESSION_KEY, JSON.stringify({ rows: toStoredRows(rows), fileName }));
        else localStorage.removeItem(SESSION_KEY);
      } catch {
        /* plné úložisko — nevadí */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [rows, fileName, hydrated]);

  // Výška hlavičky pre fixný rail na širokých obrazovkách
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      document.documentElement.style.setProperty("--appbar-h", `${el.offsetHeight}px`)
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // „/“ zameria vyhľadávanie (ako vo Filmy)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (e.key === "/" && !/input|textarea|select/i.test(target.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const closeSettings = useCallback(() => setShowSettings(false), []);

  function changeSkin(next: Skin) {
    setSkin(next);
    applySkin(next);
  }

  // ── Odvodené dáta ─────────────────────────────────────────────────
  const stats = useMemo(() => {
    const s = { total: rows.length, matched: 0, review: 0, not_found: 0, error: 0, idle: 0, rated: 0 };
    for (const r of rows) {
      if (r.status === "matched") {
        if (r.needsReview) s.review += 1;
        else s.matched += 1;
      } else if (r.status === "not_found") s.not_found += 1;
      else if (r.status === "error") s.error += 1;
      else if (r.status === "idle") s.idle += 1;
      if (ratingNum(r.csfdRating) !== null) s.rated += 1;
    }
    return s;
  }, [rows]);

  const deferredSearch = useDeferredValue(search);
  const displayRows = useMemo(() => {
    const q = normalizeSearch(deferredSearch.trim());
    const filtered = rows.filter((r) => {
      if (!matchesStatus(r, statusFilter)) return false;
      if (!ignoreRating && !matchesRatingFilter(r, ratingFilter)) return false;
      if (!q) return true;
      const hay = [r.orderNumber, r.tmdbId, extractCsfdId(r.csfdLink), r.title, r.year, r.csfdLink, r.csfdRating].join(" ");
      return normalizeSearch(hay).includes(q);
    });
    const dir = sortDirection === "asc" ? 1 : -1;
    return filtered.sort((a, b) => {
      let res = 0;
      if (sortKey === "orderNumber") res = compareNumeric(a.orderNumber, b.orderNumber);
      else if (sortKey === "tmdbId") res = compareNumeric(a.tmdbId, b.tmdbId);
      else if (sortKey === "csfdId") res = compareNumeric(extractCsfdId(a.csfdLink), extractCsfdId(b.csfdLink));
      else if (sortKey === "rating") res = compareNumeric(ratingNum(a.csfdRating), ratingNum(b.csfdRating));
      else if (sortKey === "score") res = compareNumeric(a.matchScore, b.matchScore);
      else res = a.title.localeCompare(b.title, "cs");
      return res * dir;
    });
  }, [rows, statusFilter, ratingFilter, ignoreRating, deferredSearch, sortKey, sortDirection]);

  useEffect(() => setVisibleCount(PAGE_SIZE), [statusFilter, ratingFilter, deferredSearch, sortKey, sortDirection]);

  // ── Export ────────────────────────────────────────────────────────
  function exportCsv() {
    downloadTextFile("filmy-csfd-matcher.csv", movieRowsToCsv(rows), "text/csv;charset=utf-8");
    notify(`CSV exportované (${rows.length} filmov) — vo Filmy: Import z ČSFD matchera`);
  }

  function exportJson() {
    const payload = rows.map((r) => ({
      orderNumber: r.orderNumber,
      tmdbId: r.tmdbId,
      year: r.year,
      title: r.title,
      tmdbLink: r.tmdbLink,
      csfdLink: r.csfdLink,
      csfdRating: r.csfdRating,
      status: r.status === "loading" ? "idle" : r.status,
      ...(r.needsReview ? { needsReview: true } : {})
    }));
    downloadTextFile("filmy-csfd-matcher.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    notify(`JSON exportovaný (${rows.length} filmov)`);
  }

  function clearAll() {
    if (!rows.length || isMatching) return;
    if (!window.confirm(`Vymazať všetkých ${rows.length} filmov z matchera? (Neexportované zmeny sa stratia.)`)) return;
    setRows([]);
    setFileName("");
    notify("Zoznam vymazaný");
  }

  const hasRows = rows.length > 0;
  const progressPct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : null;
  const filtersActive = statusFilter !== "all" || ratingFilter !== "all" || Boolean(search.trim());

  const statusChips: { value: StatusFilter; label: string; count: number; color?: string }[] = [
    { value: "all", label: "Všetky", count: stats.total },
    { value: "matched", label: "Spárované", count: stats.matched, color: "var(--ok)" },
    { value: "review", label: "Overiť", count: stats.review, color: "var(--warn)" },
    { value: "not_found", label: "Nenašlo sa", count: stats.not_found, color: "var(--err)" },
    { value: "error", label: "Chyba", count: stats.error, color: "var(--warn)" },
    { value: "idle", label: "Čaká", count: stats.idle, color: "var(--text3)" }
  ];

  return (
    <>
      <header ref={headerRef} className="hdr">
        <div className="hdr-row1">
          <div aria-label="ČSFD Matcher" className="logo">
            <span aria-hidden="true" className="logo-mark">
              <LogoIcon />
            </span>
            <span className="hidden sm:block">
              <span className="logo-s">Filmová databáza</span>
              <span className="logo-t">ČSFD Matcher</span>
            </span>
          </div>

          <div className="srch-box">
            <span className="srch-ic">
              <SearchIcon />
            </span>
            <input
              ref={searchRef}
              aria-label="Hľadať vo filmoch"
              autoComplete="off"
              className="srch-inp"
              enterKeyHint="search"
              placeholder="Hľadať názov, rok, TMDb alebo ČSFD ID…"
              spellCheck={false}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearch("");
                  e.currentTarget.blur();
                }
              }}
            />
            {search ? (
              <>
                <span className="srch-count tnum">{displayRows.length}</span>
                <button aria-label="Vyčistiť vyhľadávanie" className="srch-clr" type="button" onClick={() => setSearch("")}>
                  <CloseIcon />
                </button>
              </>
            ) : (
              <kbd aria-hidden="true" className="srch-shortcut hidden md:block">
                /
              </kbd>
            )}
          </div>

          <button
            aria-label="Nastavenia"
            className="hdr-btn hdr-btn-sett"
            title="Nastavenia"
            type="button"
            onClick={() => setShowSettings(true)}
          >
            <GearIcon />
          </button>
        </div>

        <div aria-live="polite" className="strip">
          {progress ? (
            <>
              <span>
                {progress.label}… <b className="tnum">{progress.done}</b> / {progress.total}
              </span>
              <span className="strip-line">
                <span className="strip-fill" style={{ width: `${progressPct}%` }} />
              </span>
              <span className="strip-pct tnum">{progressPct}%</span>
            </>
          ) : hasRows ? (
            <>
              <span className="strip-ok">✓</span>
              <span>
                {fileName ? <b>{fileName}</b> : "Načítané"} · <span className="tnum">{stats.total}</span> filmov ·{" "}
                <span className="tnum">{stats.matched + stats.review}</span> s ČSFD odkazom
                {!ignoreRating ? (
                  <>
                    {" "}· <span className="tnum">{stats.rated}</span> s hodnotením
                  </>
                ) : null}
              </span>
              <span className="strip-line">
                <span
                  className="strip-fill"
                  style={{ width: `${stats.total ? Math.round(((stats.matched + stats.review) / stats.total) * 100) : 0}%` }}
                />
              </span>
            </>
          ) : (
            <span>Žiadne dáta — nahraj CSV alebo JSON export z Filmovej databázy</span>
          )}
        </div>
      </header>

      <nav aria-label="Akcie" className="rail">
        <label className="rail-act" title="Nahrať CSV export (Filmy → Export CSV)">
          <UploadIcon />
          Nahrať CSV
          <input accept=".csv,text/csv" disabled={isMatching} type="file" onChange={handleFileChange} />
        </label>
        <label className="rail-act" title="Import JSON (záloha matchera alebo data.json z Filmy)">
          <FileJsonIcon />
          Import JSON
          <input accept=".json,application/json" disabled={isMatching} type="file" onChange={handleFileChange} />
        </label>
        <span className="rail-sep" />
        <button
          aria-label="Spárovať všetko"
          className="rail-act primary"
          disabled={!hasRows || isMatching}
          title="Vyhľadá všetky filmy na ČSFD"
          type="button"
          onClick={() => matching.runMatching(false)}
        >
          <PlayIcon />
          Spárovať
        </button>
        <button
          aria-label="Dopárovať chýbajúce"
          className="rail-act"
          disabled={!hasRows || isMatching}
          title="Iba riadky bez ČSFD odkazu (a dočíta chýbajúce hodnotenia)"
          type="button"
          onClick={() => matching.runMatching(true)}
        >
          <RefillIcon />
          Dopárovať
        </button>
        <button
          aria-label="Zastaviť párovanie"
          className="rail-act danger"
          disabled={!isMatching}
          type="button"
          onClick={matching.stopMatching}
        >
          <StopIcon />
          Zastaviť
        </button>
        <span className="rail-sep" />
        <button aria-label="Export CSV" className="rail-act" disabled={!hasRows} type="button" onClick={exportCsv}>
          <DownloadIcon />
          Export CSV
        </button>
        <button aria-label="Export JSON" className="rail-act" disabled={!hasRows} type="button" onClick={exportJson}>
          <DownloadIcon />
          Export JSON
        </button>
        <span className="rail-sep" />
        <button
          aria-label="Vymazať zoznam"
          className="rail-act danger"
          disabled={!hasRows || isMatching}
          type="button"
          onClick={clearAll}
        >
          <CloseIcon size={18} />
          Vymazať
        </button>
      </nav>

      <main className="main with-rail">
        {hasRows ? (
          <>
            <div className="ctrl-row">
              {statusChips.map((chip) => (
                <button
                  key={chip.value}
                  aria-pressed={statusFilter === chip.value}
                  className={`fchip${statusFilter === chip.value ? " active" : ""}`}
                  type="button"
                  onClick={() => setStatusFilter(chip.value)}
                >
                  {chip.color ? <span className="dot" style={{ background: chip.color }} /> : null}
                  {chip.label}
                  <b>{chip.count}</b>
                </button>
              ))}

              <div className="ctrl-right">
                {filtersActive ? (
                  <span className="ctrl-label tnum">
                    {displayRows.length} / {rows.length}
                  </span>
                ) : null}
                {!ignoreRating ? (
                  <select
                    aria-label="Filter hodnotenia"
                    className="sort-sel"
                    value={ratingFilter}
                    onChange={(e) => setRatingFilter(e.target.value as RatingFilter)}
                  >
                    {RATING_FILTER_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : null}
                <select
                  aria-label="Radenie"
                  className="sort-sel"
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button
                  aria-label={sortDirection === "asc" ? "Vzostupne" : "Zostupne"}
                  className="ctrl-btn"
                  title={sortDirection === "asc" ? "Vzostupne" : "Zostupne"}
                  type="button"
                  onClick={() => setSortDirection((d) => (d === "asc" ? "desc" : "asc"))}
                >
                  <SortIcon dir={sortDirection} />
                </button>
              </div>
            </div>

            {displayRows.length ? (
              <div className="mlist">
                {displayRows.slice(0, visibleCount).map((row) => (
                  <MovieTableRow
                    key={row.localId}
                    busy={isMatching}
                    row={row}
                    showRating={!ignoreRating}
                    onFetchRating={matching.fetchRating}
                    onPickCandidate={matching.pickCandidate}
                    onRematch={matching.rematchRow}
                    onUpdate={updateRow}
                  />
                ))}
                {displayRows.length > visibleCount ? (
                  <div className="list-more">
                    <button className="admin-btn sec" type="button" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
                      Zobraziť ďalšie ({displayRows.length - visibleCount})
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="estate" style={{ padding: "48px 20px" }}>
                <div className="estate-t" style={{ fontSize: 18 }}>Žiadne filmy pre zvolený filter</div>
                <button
                  className="admin-btn sec"
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setRatingFilter("all");
                    setSearch("");
                  }}
                >
                  Zrušiť filtre
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="estate">
            <div className="estate-ic">
              <EmptyStateIcon />
            </div>
            <div className="estate-t">Spáruj filmy s ČSFD</div>
            <p className="estate-s">
              Nahraj CSV export z Filmovej databázy (<code>#, TMDb ID, Rok, Názov, TMDb Link</code>) alebo priamo{" "}
              <code>data.json</code>. Matcher dohľadá ČSFD odkazy aj % hodnotenia a výsledok naimportuješ späť do Filmy.
            </p>
            <div className="estate-row">
              <label className="admin-btn">
                <UploadIcon size={16} />
                Nahrať CSV
                <input accept=".csv,text/csv" type="file" onChange={handleFileChange} />
              </label>
              <label className="admin-btn sec">
                <FileJsonIcon size={16} />
                Import JSON
                <input accept=".json,application/json" type="file" onChange={handleFileChange} />
              </label>
            </div>
          </div>
        )}
      </main>

      <SettingsPanel
        apiToken={apiToken}
        ignoreRating={ignoreRating}
        matchDelayMs={matchDelayMs}
        open={showSettings}
        skin={skin}
        skipFirstRow={skipFirstRow}
        onApiTokenChange={setApiToken}
        onClose={closeSettings}
        onIgnoreRatingChange={(v) => {
          setIgnoreRating(v);
          if (v) setRatingFilter("all");
        }}
        onMatchDelayChange={setMatchDelayMs}
        onSkinChange={changeSkin}
        onSkipFirstRowChange={setSkipFirstRow}
      />

      <div aria-live="polite" className={`toast${toast ? " show" : ""}${toast?.err ? " err" : ""}`} role="status">
        {toast?.text}
      </div>
    </>
  );
}
