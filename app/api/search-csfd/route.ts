import { NextResponse } from "next/server";
import { csfdFailure, guardRequest, readJson } from "@/lib/api-guard";
import { matchFilm } from "@/lib/csfd-service";
import type { CsfdSearchResponse } from "@/lib/types";
import { parseWanted } from "@/lib/wanted";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Stránky ČSFD sa sťahujú s rozostupom, preto treba viac času než zvyčajných 10 s.
export const maxDuration = 60;

/** POST { title, year, directors…, skipRating } → verdikt a kandidáti z ČSFD */
export async function POST(request: Request) {
  const denied = guardRequest(request);
  if (denied) return denied;

  const body = await readJson(request);
  const wanted = parseWanted(body);
  if (!wanted) return NextResponse.json({ error: "Chýba názov filmu." }, { status: 400 });

  try {
    return NextResponse.json<CsfdSearchResponse>(await matchFilm(wanted, body?.skipRating !== true));
  } catch (error) {
    return csfdFailure(error);
  }
}
