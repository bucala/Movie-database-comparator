"use client";

import { useRef } from "react";
import { Stat } from "@/components/badges";
import { GearIcon, MoonIcon, SunIcon, UploadIcon } from "@/components/icons";
import type { Theme } from "@/lib/theme";
import { MATCH_DELAY_DEFAULT_MS, MATCH_DELAY_MAX_MS, MATCH_DELAY_MIN_MS } from "@/lib/types";

type Stats = { total: number; matched: number; unmatched: number };

type Props = {
  stats: Stats;
  fileName: string;
  importError: string | null;
  apiToken: string;
  skipFirstRow: boolean;
  ignoreRating: boolean;
  matchDelayMs: number;
  showSettings: boolean;
  theme: Theme;
  matchingProgress: number | null;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onApiTokenChange: (v: string) => void;
  onSkipFirstRowChange: (v: boolean) => void;
  onIgnoreRatingChange: (v: boolean) => void;
  onMatchDelayChange: (v: number) => void;
  onToggleSettings: () => void;
  onToggleTheme: () => void;
  onClearError: () => void;
  settingsRef: React.RefObject<HTMLDivElement | null>;
};

export function MovieToolbar({
  stats,
  fileName,
  importError,
  apiToken,
  skipFirstRow,
  ignoreRating,
  matchDelayMs,
  showSettings,
  theme,
  matchingProgress,
  onFileChange,
  onApiTokenChange,
  onSkipFirstRowChange,
  onIgnoreRatingChange,
  onMatchDelayChange,
  onToggleSettings,
  onToggleTheme,
  onClearError,
  settingsRef
}: Props) {
  return (
    <div
      className="rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)", boxShadow: "var(--shadow)" }}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Ľavá strana */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Upload CSV */}
          <label
            className="inline-flex cursor-pointer items-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold transition"
            style={{ background: "var(--spruce)", color: "var(--accent-contrast)" }}
            title="Nahrať CSV súbor"
          >
            <UploadIcon />
            Upload CSV
            <input accept=".csv,text/csv" className="sr-only" type="file" onChange={onFileChange} />
          </label>

          {/* Import JSON */}
          <label
            className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-4 py-2.5 text-sm font-semibold transition"
            style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
            title="Importovať uložený JSON súbor"
          >
            <UploadIcon />
            Import JSON
            <input accept=".json,application/json" className="sr-only" type="file" onChange={onFileChange} />
          </label>

          {/* Ignorovať prvý riadok */}
          <label className="inline-flex items-center gap-2 text-sm" style={{ color: "var(--text-muted)" }}>
            <input
              checked={skipFirstRow}
              className="h-4 w-4 rounded border-slate-300"
              type="checkbox"
              onChange={(e) => onSkipFirstRowChange(e.target.checked)}
            />
            Ignorovať prvý riadok
          </label>

          {fileName ? (
            <span className="text-sm" style={{ color: "var(--text-faint)" }}>{fileName}</span>
          ) : null}

          <input
            className="min-w-56 rounded-md border px-3 py-2 text-sm outline-none transition"
            placeholder="CSFD_API_TOKEN z Vercelu"
            style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
            type="password"
            value={apiToken}
            onChange={(e) => onApiTokenChange(e.target.value)}
          />

          {/* Nastavenia */}
          <div className="relative ml-1" ref={settingsRef}>
            <button
              aria-label="Nastavenia"
              className="flex h-9 w-9 items-center justify-center rounded-md border transition"
              style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text-muted)" }}
              type="button"
              onClick={onToggleSettings}
            >
              <GearIcon />
            </button>

            {showSettings && (
              <div
                className="absolute left-0 top-11 z-50 min-w-64 rounded-lg border p-3 shadow-lg"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              >
                <p
                  className="mb-2 text-xs font-semibold uppercase tracking-wide"
                  style={{ color: "var(--text-faint)" }}
                >
                  Nastavenia
                </p>

                {/* Dark / Light mode */}
                <button
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-sm transition hover:opacity-80"
                  style={{ color: "var(--text)" }}
                  type="button"
                  onClick={onToggleTheme}
                >
                  {theme === "dark" ? <SunIcon /> : <MoonIcon />}
                  {theme === "dark" ? "Svetlý režim" : "Tmavý režim"}
                </button>

                <div className="my-2 border-t" style={{ borderColor: "var(--border)" }} />

                {/* Ignorovať hodnotenie */}
                <label
                  className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:opacity-80"
                  style={{ color: "var(--text)" }}
                >
                  <input
                    checked={ignoreRating}
                    className="h-4 w-4 rounded border-slate-300"
                    type="checkbox"
                    onChange={(e) => onIgnoreRatingChange(e.target.checked)}
                  />
                  Ignorovať hodnotenie
                </label>

                <div className="my-2 border-t" style={{ borderColor: "var(--border)" }} />

                {/* Konfigurovateľné oneskorenie párovania */}
                <div className="px-2 py-2">
                  <label
                    className="mb-1 block text-sm"
                    style={{ color: "var(--text)" }}
                    htmlFor="match-delay"
                  >
                    Oneskorenie párovania: <strong>{matchDelayMs} ms</strong>
                  </label>
                  <input
                    id="match-delay"
                    className="w-full accent-[var(--spruce)]"
                    max={MATCH_DELAY_MAX_MS}
                    min={MATCH_DELAY_MIN_MS}
                    step={50}
                    type="range"
                    value={matchDelayMs}
                    onChange={(e) => onMatchDelayChange(Number(e.target.value))}
                  />
                  <div
                    className="mt-0.5 flex justify-between text-xs"
                    style={{ color: "var(--text-faint)" }}
                  >
                    <span>{MATCH_DELAY_MIN_MS} ms</span>
                    <span
                      className="cursor-pointer underline-offset-2 hover:underline"
                      style={{ color: "var(--text-muted)" }}
                      onClick={() => onMatchDelayChange(MATCH_DELAY_DEFAULT_MS)}
                    >
                      Reset
                    </span>
                    <span>{MATCH_DELAY_MAX_MS} ms</span>
                  </div>
                </div>

                <div className="my-2 border-t" style={{ borderColor: "var(--border)" }} />
                <p className="px-2 text-xs" style={{ color: "var(--text-faint)" }}>v0.4.2</p>
              </div>
            )}
          </div>
        </div>

        {/* Pravá strana – štatistiky */}
        <div className="grid grid-cols-3 gap-2 text-center text-sm sm:min-w-80">
          <Stat label="Riadky" value={stats.total} />
          <Stat label="Spárované" value={stats.matched} />
          <Stat label="Ručne" value={stats.unmatched} />
        </div>
      </div>

      {/* Inline chyba importu — namiesto alert() */}
      {importError && (
        <div
          className="mt-3 flex items-start justify-between gap-2 rounded-md border px-3 py-2 text-sm"
          role="alert"
          style={{
            background: "var(--badge-danger-bg)",
            borderColor: "var(--badge-danger-text)",
            color: "var(--badge-danger-text)"
          }}
        >
          <span>⚠️ {importError}</span>
          <button
            aria-label="Zavrieť chybu"
            className="ml-2 font-bold opacity-70 hover:opacity-100"
            type="button"
            onClick={onClearError}
          >
            ×
          </button>
        </div>
      )}

      {/* Progress bar s aria-live pre screen readery */}
      {matchingProgress !== null && (
        <div className="mt-4">
          <div
            aria-live="polite"
            aria-atomic="true"
            className="mb-1 flex justify-between text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            <span>Prebieha párovanie…</span>
            <span>{matchingProgress}%</span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full"
            style={{ background: "var(--surface-2)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${matchingProgress}%`, background: "var(--spruce)" }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
