import { NextResponse } from "next/server";
import { guardRequest } from "@/lib/api-guard";
import { CsfdBlockedError } from "@/lib/csfd-fetch";
import { isValidCsfdFilmUrl, normalizeCsfdUrl } from "@/lib/csfd-match";
import { fetchCsfdRating } from "@/lib/csfd-service";
import type { CsfdRatingResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

/** POST { url } → { rating: "78%" | null } */
export async function POST(request: Request) {
  const denied = guardRequest(request);
  if (denied) return denied;

  let url = "";
  try {
    const body = (await request.json()) as { url?: string };
    url = String(body.url ?? "").trim();
  } catch {
    return NextResponse.json({ rating: null, error: "Neplatné JSON telo." }, { status: 400 });
  }

  if (!isValidCsfdFilmUrl(url)) {
    return NextResponse.json<CsfdRatingResponse>(
      { rating: null, error: "Zadaj platný odkaz na film na ČSFD." },
      { status: 400 }
    );
  }

  try {
    const normalized = normalizeCsfdUrl(url.replace("csfd.sk", "csfd.cz"));
    const rating = await fetchCsfdRating(normalized);
    return NextResponse.json<CsfdRatingResponse>({ rating, url: normalized });
  } catch (error) {
    const blocked = error instanceof CsfdBlockedError;
    return NextResponse.json<CsfdRatingResponse>(
      { rating: null, error: error instanceof Error ? error.message : "Neznáma chyba.", blocked },
      { status: blocked ? 503 : 502 }
    );
  }
}
