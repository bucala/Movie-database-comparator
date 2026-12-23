import { NextResponse } from "next/server";
import { guardRequest, readJson } from "@/lib/api-guard";
import type { WikidataResponse } from "@/lib/types";
import { cleanWikidataIds, lookupWikidata } from "@/lib/wikidata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** POST { tmdb: ["603"], imdb: ["tt0133093"], csfd: ["9499"] } → filmy s číslami vo všetkých databázach */
export async function POST(request: Request) {
  const denied = guardRequest(request);
  if (denied) return denied;

  const ids = cleanWikidataIds(await readJson(request));
  try {
    return NextResponse.json<WikidataResponse>({ films: await lookupWikidata(ids) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wikidata je nedostupná.";
    return NextResponse.json<WikidataResponse>({ films: [], error: message }, { status: 502 });
  }
}
