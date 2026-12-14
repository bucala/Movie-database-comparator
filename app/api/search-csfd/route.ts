import { NextResponse } from "next/server";
import { guardRequest } from "@/lib/api-guard";
import { CsfdBlockedError } from "@/lib/csfd-fetch";
import { AUTO_MATCH_THRESHOLD } from "@/lib/csfd-match";
import { fetchCsfdRating, searchCsfd } from "@/lib/csfd-service";
import type { CsfdSearchResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// PoW + až 3 vyhľadávania + hodnotenie sa nemusia zmestiť do 10 s
export const maxDuration = 30;

const MAX_TITLE_LENGTH = 200;
const YEAR_RE = /^(18[89]\d|19\d{2}|20\d{2})$/;

type SearchRequest = {
  title?: string;
  year?: string | number;
  skipRating?: boolean;
};

export async function POST(request: Request) {
  const denied = guardRequest(request);
  if (denied) return denied;

  let body: SearchRequest;
  try {
    body = (await request.json()) as SearchRequest;
  } catch {
    return NextResponse.json({ found: false, url: null, error: "Neplatné JSON telo." }, { status: 400 });
  }

  const title = String(body.title ?? "").trim().slice(0, MAX_TITLE_LENGTH);
  const rawYear = String(body.year ?? "").trim().slice(0, 4);
  const year = YEAR_RE.test(rawYear) ? rawYear : "";
  const skipRating = body.skipRating === true;

  if (!title) {
    return NextResponse.json({ found: false, url: null, error: "Chýba názov filmu." }, { status: 400 });
  }

  try {
    const result = await searchCsfd(title, year);
    const best = result.best;

    if (!best || best.score < AUTO_MATCH_THRESHOLD) {
      const payload: CsfdSearchResponse = {
        found: false,
        url: null,
        cached: result.cached,
        ambiguous: result.ambiguous,
        candidates: result.candidates
      };
      return NextResponse.json(payload);
    }

    let rating: string | null = null;
    if (!skipRating) {
      try {
        rating = result.rating !== undefined ? result.rating : await fetchCsfdRating(best.url);
      } catch {
        // Hodnotenie je bonus — chyba pri ňom nesmie zhodiť spárovanie.
        rating = null;
      }
    }

    const payload: CsfdSearchResponse = {
      found: true,
      url: best.url,
      title: best.title,
      year: best.year,
      score: best.score,
      cached: result.cached,
      ambiguous: result.ambiguous,
      needsReview: result.ambiguous,
      ...(rating ? { rating } : {}),
      candidates: result.candidates
    };
    return NextResponse.json(payload);
  } catch (error) {
    const blocked = error instanceof CsfdBlockedError;
    const message = error instanceof Error ? error.message : "Neznáma chyba.";
    return NextResponse.json(
      { found: false, url: null, error: message, blocked },
      { status: blocked ? 503 : 502 }
    );
  }
}
