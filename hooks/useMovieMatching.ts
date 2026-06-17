"use client";

import { useRef, useState } from "react";
import { wait } from "@/lib/csv";
import type { CsfdSearchResponse, MovieRow } from "@/lib/types";

export function useMovieMatching(
  // Rows sú predávané ako getter funkcia aby sme vždy pracovali
  // s aktuálnym snapshotom — vyhýbame sa stale-closure problému
  getRows: () => MovieRow[],
  updateRow: (localId: string, patch: Partial<MovieRow>) => void,
  apiToken: string,
  ignoreRating: boolean,
  matchDelayMs: number
) {
  const [isMatching, setIsMatching] = useState(false);
  const shouldStopRef = useRef(false);

  async function runMatching() {
    shouldStopRef.current = false;
    setIsMatching(true);

    // Snapshot riadkov na začiatku — iterujeme stabilné pole
    // Manuálne zmeny počas párovania sa prejavia cez updateRow
    const rowsSnapshot = getRows();

    for (const row of rowsSnapshot) {
      if (shouldStopRef.current) break;

      // Vždy čítame aktuálny stav riadku (nie snapshot)
      const current = getRows().find((r) => r.localId === row.localId);
      if (!current || current.csfdLink || !current.title) continue;

      updateRow(row.localId, { status: "loading", message: undefined });

      try {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (apiToken.trim()) headers["x-api-token"] = apiToken.trim();

        const response = await fetch("/api/search-csfd", {
          method: "POST",
          headers,
          body: JSON.stringify({
            title: current.title,
            year: current.year,
            skipRating: ignoreRating
          })
        });

        const payload = (await response.json()) as CsfdSearchResponse;

        if (payload.found && payload.url) {
          updateRow(row.localId, {
            csfdLink: payload.url,
            csfdRating: ignoreRating ? "" : (payload.rating ?? ""),
            status: "matched",
            message: payload.title
              ? `${payload.title}${payload.year ? ` (${payload.year})` : ""}`
              : undefined
          });
        } else {
          updateRow(row.localId, {
            status: "not_found",
            message: payload.error ?? "Zadaj ČSFD link manuálne."
          });
        }
      } catch (error) {
        updateRow(row.localId, {
          status: "error",
          message: error instanceof Error ? error.message : "Vyhľadávanie zlyhalo."
        });
      }

      await wait(matchDelayMs);
    }

    setIsMatching(false);
  }

  function stopMatching() {
    shouldStopRef.current = true;
    setIsMatching(false);
  }

  return { isMatching, runMatching, stopMatching };
}
