import { TtlCache } from "./api-guard";
import { csfdGet } from "./csfd-fetch";
import {
  AUTO_MATCH_THRESHOLD,
  buildCsfdSearchUrl,
  buildSearchQueries,
  extractCandidates,
  extractFilmPageCandidate,
  extractRating,
  isAmbiguousCandidates,
  mergeCandidates,
  normalizeCsfdUrl
} from "./csfd-match";
import type { CsfdCandidate } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const searchCache = new TtlCache<SearchResult>(DAY_MS, 1000);
const ratingCache = new TtlCache<string | null>(DAY_MS, 3000);

export type SearchResult = {
  best: CsfdCandidate | null;
  candidates: CsfdCandidate[];
  ambiguous: boolean;
  /** Rating, ak ho máme „zadarmo“ (ČSFD presmerovalo hľadanie priamo na film). */
  rating?: string | null;
};

/**
 * Vyhľadá film na ČSFD. Skúša postupne viac dotazov (názov, hlavný názov,
 * názov + rok) a skončí, keď nájde jednoznačného dostatočne dobrého kandidáta.
 */
export async function searchCsfd(title: string, year: string): Promise<SearchResult & { cached: boolean }> {
  const cacheKey = `${title.toLocaleLowerCase("cs-CZ")}::${year}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return { ...cached, cached: true };

  let merged: CsfdCandidate[] = [];
  let directRating: string | null | undefined;

  for (const query of buildSearchQueries(title, year)) {
    const res = await csfdGet(buildCsfdSearchUrl(query));
    if (res.status >= 400) throw new Error(`ČSFD vrátilo HTTP ${res.status}.`);

    let found: CsfdCandidate[];
    if (/\/film\/\d+/.test(new URL(res.url).pathname)) {
      // Hľadanie presmerovalo rovno na stránku filmu.
      const direct = extractFilmPageCandidate(res.body, res.url, title, year);
      found = direct ? [direct] : [];
      directRating = extractRating(res.body);
      if (direct) ratingCache.set(direct.url, directRating);
    } else {
      found = extractCandidates(res.body, title, year);
    }

    merged = mergeCandidates(merged, found);
    const best = merged[0];
    if (best && best.score >= AUTO_MATCH_THRESHOLD && !isAmbiguousCandidates(merged)) break;
  }

  const result: SearchResult = {
    best: merged[0] ?? null,
    candidates: merged.slice(0, 8),
    ambiguous: isAmbiguousCandidates(merged),
    ...(directRating !== undefined ? { rating: directRating } : {})
  };
  searchCache.set(cacheKey, result);
  return { ...result, cached: false };
}

/** % hodnotenie filmu (napr. „78%“) alebo null, ak ho film nemá. */
export async function fetchCsfdRating(filmUrl: string): Promise<string | null> {
  const url = normalizeCsfdUrl(filmUrl);
  const cached = ratingCache.get(url);
  if (cached !== null) return cached;

  const res = await csfdGet(url);
  if (res.status >= 400) throw new Error(`ČSFD vrátilo HTTP ${res.status}.`);
  const rating = extractRating(res.body);
  if (rating) ratingCache.set(url, rating);
  return rating;
}
