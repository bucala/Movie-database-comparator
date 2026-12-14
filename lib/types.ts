export type MatchStatus = "idle" | "loading" | "matched" | "not_found" | "error";

export type CsfdKind = "film" | "tv_film" | "series" | "episode" | "other";

export type CsfdCandidate = {
  title: string;
  year: string | null;
  url: string;
  score: number;
  kind?: CsfdKind;
  altTitles?: string[];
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
  /** Skóre automatického priradenia (0–100). */
  matchScore?: number;
  /** Automatické priradenie je nejednoznačné — treba overiť. */
  needsReview?: boolean;
  /** Najlepší kandidáti z posledného hľadania (na ručný výber). */
  candidates?: CsfdCandidate[];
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
  needsReview?: boolean;
  candidates?: CsfdCandidate[];
  error?: string;
  /** ČSFD blokuje požiadavky (bot-ochrana) — klient by mal spomaliť. */
  blocked?: boolean;
};

export type CsfdRatingResponse = {
  rating: string | null;
  url?: string;
  error?: string;
  blocked?: boolean;
};

export type StatusFilter = "all" | MatchStatus | "review";

export type RatingFilter = "all" | "none" | "low" | "mid" | "high";

// Konfigurovateľné oneskorenie medzi požiadavkami párovania (ms)
// Min: 500ms (etiketa voči ČSFD), Max: 5000ms
export const MATCH_DELAY_MIN_MS = 500;
export const MATCH_DELAY_MAX_MS = 5000;
export const MATCH_DELAY_DEFAULT_MS = 900;
