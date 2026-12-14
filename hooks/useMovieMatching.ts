"use client";

import { useRef, useState } from "react";
import { wait } from "@/lib/csv";
import type { CsfdCandidate, CsfdRatingResponse, CsfdSearchResponse, MovieRow } from "@/lib/types";

/** Po toľkých chybách za sebou sa párovanie samo zastaví (ČSFD blokuje / výpadok). */
const MAX_CONSECUTIVE_FAILURES = 5;
const RETRY_DELAYS_MS = [4000, 12000];

export type MatchProgress = { done: number; total: number; label: string };

type ApiResult<T> = { ok: boolean; status: number; data: T };

async function postJson<T>(url: string, body: unknown, apiToken: string): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiToken.trim()) headers["x-api-token"] = apiToken.trim();

  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
    let data: T;
    try {
      data = (await response.json()) as T;
    } catch {
      data = { error: `Server vrátil HTTP ${response.status}.` } as T;
    }
    // 429 = náš rate-limit, 503 = ČSFD bot-ochrana → chvíľu počkaj a skús znova
    if ((response.status === 429 || response.status === 503) && attempt < RETRY_DELAYS_MS.length) {
      const retryAfter = Number(response.headers.get("retry-after"));
      await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : RETRY_DELAYS_MS[attempt]);
      continue;
    }
    return { ok: response.ok, status: response.status, data };
  }
}

function candidateLabel(c: { title?: string; year?: string | null }) {
  return c.title ? `${c.title}${c.year ? ` (${c.year})` : ""}` : undefined;
}

export function useMovieMatching(
  getRows: () => MovieRow[],
  updateRow: (localId: string, patch: Partial<MovieRow>) => void,
  apiToken: string,
  ignoreRating: boolean,
  matchDelayMs: number,
  notify: (message: string) => void
) {
  const [isMatching, setIsMatching] = useState(false);
  const [progress, setProgress] = useState<MatchProgress | null>(null);
  const runIdRef = useRef(0);

  async function searchRow(row: MovieRow): Promise<boolean> {
    updateRow(row.localId, { status: "loading", message: undefined });
    try {
      const { ok, data } = await postJson<CsfdSearchResponse>(
        "/api/search-csfd",
        { title: row.title, year: row.year, skipRating: ignoreRating },
        apiToken
      );

      if (!ok) {
        updateRow(row.localId, { status: "error", message: data.error ?? "Vyhľadávanie zlyhalo." });
        return false;
      }

      if (data.found && data.url) {
        updateRow(row.localId, {
          csfdLink: data.url,
          csfdRating: ignoreRating ? row.csfdRating : (data.rating ?? ""),
          status: "matched",
          matchScore: data.score,
          needsReview: Boolean(data.needsReview),
          candidates: data.candidates,
          message: candidateLabel(data)
        });
      } else {
        updateRow(row.localId, {
          status: "not_found",
          matchScore: undefined,
          needsReview: false,
          candidates: data.candidates,
          message: data.candidates?.length
            ? "Vyber správneho kandidáta alebo vlož odkaz."
            : "Na ČSFD sa nič nenašlo — vlož odkaz ručne."
        });
      }
      return true;
    } catch (error) {
      updateRow(row.localId, {
        status: "error",
        message: error instanceof Error ? error.message : "Vyhľadávanie zlyhalo."
      });
      return false;
    }
  }

  async function ratingForRow(localId: string, url: string): Promise<boolean> {
    try {
      const { ok, data } = await postJson<CsfdRatingResponse>("/api/csfd-rating", { url }, apiToken);
      if (!ok) {
        updateRow(localId, { message: data.error ?? "Hodnotenie sa nepodarilo načítať." });
        return false;
      }
      updateRow(localId, { csfdRating: data.rating ?? "" });
      return true;
    } catch (error) {
      updateRow(localId, { message: error instanceof Error ? error.message : "Hodnotenie zlyhalo." });
      return false;
    }
  }

  /**
   * onlyUnmatched = „Dopárovať“: hľadá iba riadky bez odkazu a pri riadkoch
   * s odkazom, ale bez hodnotenia, dočíta iba hodnotenie.
   */
  async function runMatching(onlyUnmatched = false) {
    const runId = ++runIdRef.current;
    setIsMatching(true);

    const queue = getRows().filter((row) => {
      if (!row.title) return false;
      if (!onlyUnmatched) return true;
      return !row.csfdLink || (!ignoreRating && !row.csfdRating);
    });

    setProgress({ done: 0, total: queue.length, label: onlyUnmatched ? "Dopárovanie" : "Párovanie" });
    let failures = 0;
    let matched = 0;

    for (let i = 0; i < queue.length; i += 1) {
      if (runIdRef.current !== runId) return;
      const current = getRows().find((r) => r.localId === queue[i].localId);
      if (!current) continue;

      let success: boolean;
      if (onlyUnmatched && current.csfdLink) {
        success = await ratingForRow(current.localId, current.csfdLink);
      } else {
        success = await searchRow(current);
      }
      if (runIdRef.current !== runId) return;

      if (success) {
        failures = 0;
        matched += 1;
      } else if (++failures >= MAX_CONSECUTIVE_FAILURES) {
        notify(`Párovanie zastavené po ${failures} chybách za sebou. Skontroluj pripojenie / ČSFD a skús „Dopárovať“.`);
        break;
      }

      setProgress({ done: i + 1, total: queue.length, label: onlyUnmatched ? "Dopárovanie" : "Párovanie" });
      if (i < queue.length - 1) await wait(matchDelayMs);
    }

    if (runIdRef.current === runId) {
      setIsMatching(false);
      setProgress(null);
      if (queue.length) notify(`Hotovo — spracovaných ${matched} z ${queue.length} filmov.`);
      else notify("Nie je čo dopárovať.");
    }
  }

  function stopMatching() {
    runIdRef.current += 1;
    setIsMatching(false);
    setProgress(null);
    // Riadok, ktorý práve bežal, vráť do pôvodného stavu
    for (const row of getRows()) {
      if (row.status === "loading") updateRow(row.localId, { status: row.csfdLink ? "matched" : "idle" });
    }
  }

  /** Znova vyhľadá jeden riadok. */
  async function rematchRow(localId: string) {
    const row = getRows().find((r) => r.localId === localId);
    if (row) await searchRow(row);
  }

  /** Ručný výber kandidáta (z ponuky pri riadku). */
  async function pickCandidate(localId: string, candidate: CsfdCandidate) {
    updateRow(localId, {
      csfdLink: candidate.url,
      csfdRating: "",
      status: "matched",
      needsReview: false,
      matchScore: candidate.score,
      message: `${candidateLabel(candidate)} · vybrané ručne`
    });
    if (!ignoreRating) await ratingForRow(localId, candidate.url);
  }

  async function fetchRating(localId: string) {
    const row = getRows().find((r) => r.localId === localId);
    if (row?.csfdLink) await ratingForRow(localId, row.csfdLink);
  }

  return { isMatching, progress, runMatching, stopMatching, rematchRow, pickCandidate, fetchRating };
}
