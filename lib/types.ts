export type MatchStatus = "idle" | "loading" | "matched" | "not_found" | "error";

export type CsfdCandidate = {
  title: string;
  year: string | null;
  url: string;
  score: number;
};

export type MovieRow = {
  localId: string;
  orderNumber: string;
  tmdbId: string;
  year: string;
  title: string;
  tmdbLink: string;
  csfdLink: string;
  csfdRating: string;
  status: MatchStatus;
  message?: string;
};

export type CsfdSearchResponse = {
  found: boolean;
  url: string | null;
  title?: string;
  year?: string | null;
  rating?: string;
  score?: number;
  cached?: boolean;
  ambiguous?: boolean;
  candidates?: CsfdCandidate[];
  error?: string;
};

export type StatusFilter = "all" | MatchStatus;

export type RatingFilter = "all" | "none" | "low" | "mid" | "high";

// Konfigurovateľné oneskorenie medzi požiadavkami párovania (ms)
// Min: 500ms (etiketa voči ČSFD), Max: 5000ms
export const MATCH_DELAY_MIN_MS = 500;
export const MATCH_DELAY_MAX_MS = 5000;
export const MATCH_DELAY_DEFAULT_MS = 950;
