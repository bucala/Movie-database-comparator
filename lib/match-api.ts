import { ApiError, type MatchApi } from "./match-run.ts";
import type { CsfdFilmResponse, CsfdSearchResponse, WikidataResponse } from "./types.ts";

const DEFAULT_RETRY_MS = 60_000;

/** Volania vlastného servera z prehliadača. */
export function createMatchApi(getToken: () => string): MatchApi {
  async function post<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
    const token = getToken().trim();
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { "x-api-token": token } : {}) },
      body: JSON.stringify(body),
      signal
    }).catch((error: unknown) => {
      if (signal.aborted) throw error;
      throw new ApiError("Server neodpovedá. Skontroluj pripojenie na internet.");
    });

    type Failure = { error?: string; busy?: boolean; retryAfterMs?: number };
    const data = (await response.json().catch(() => null)) as (T & Failure) | null;
    if (response.ok && data) return data;
    // 504 = ČSFD odpovedala tak pomaly, že server nestihol — aj vtedy pomôže počkať.
    const busy = data?.busy || response.status === 504;
    throw new ApiError(data?.error ?? `Server vrátil chybu ${response.status}.`, {
      denied: response.status === 401,
      ...(busy ? { retryAfterMs: data?.retryAfterMs ?? DEFAULT_RETRY_MS } : {})
    });
  }

  return {
    wikidata: async (ids, signal) => (await post<WikidataResponse>("/api/wikidata", ids, signal)).films,
    search: (wanted, withRating, signal) =>
      post<CsfdSearchResponse>("/api/search-csfd", { ...wanted, skipRating: !withRating }, signal),
    film: (url, wanted, signal) => post<CsfdFilmResponse>("/api/csfd-film", { url, film: wanted }, signal)
  };
}
