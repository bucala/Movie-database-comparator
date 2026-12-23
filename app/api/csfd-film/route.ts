import { NextResponse } from "next/server";
import { csfdFailure, guardRequest, readJson } from "@/lib/api-guard";
import { readFilm } from "@/lib/csfd-service";
import { isValidCsfdFilmUrl } from "@/lib/csfd-url";
import type { CsfdFilmResponse } from "@/lib/types";
import { parseWanted } from "@/lib/wanted";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** POST { url, film: { title, year… } } → film z ČSFD, hodnotenie a dôvody zhody */
export async function POST(request: Request) {
  const denied = guardRequest(request);
  if (denied) return denied;

  const body = await readJson(request);
  const url = String(body?.url ?? "").trim();
  if (!isValidCsfdFilmUrl(url)) {
    return NextResponse.json({ error: "Zadaj platný odkaz na film na ČSFD." }, { status: 400 });
  }

  try {
    const wanted = parseWanted(body?.film) ?? { title: "", year: "" };
    return NextResponse.json<CsfdFilmResponse>(await readFilm(url, wanted));
  } catch (error) {
    return csfdFailure(error);
  }
}
