import { imdbIdFrom, rtIdFrom } from "./sites.ts";
import type { Site, WikidataFilm } from "./types.ts";

/*
 * Wikidata má pri filme jeho čísla na TMDb, IMDb, ČSFD aj Rotten Tomatoes. Jedným
 * dotazom sa tak dá krížovo skontrolovať sto filmov bez jedinej návštevy tých
 * stránok. Film sa hľadá podľa všetkých čísel, ktoré máme — preto vieme povedať
 * aj to, ktorému inému filmu patrí zlý odkaz.
 */

const ENDPOINT = "https://query.wikidata.org/sparql";
const USER_AGENT = "film-id-lookup/1.0 (low-volume, non-commercial)";
const TIMEOUT_MS = 25_000;
export const WIKIDATA_BATCH = 100;

export type WikidataIds = { tmdb: string[]; imdb: string[]; csfd: string[] };

const PROPERTY: Record<Site, string> = { tmdb: "P4947", imdb: "P345", csfd: "P2529", rt: "P1258" };
const VALID: Record<keyof WikidataIds, RegExp> = { tmdb: /^\d{1,9}$/, imdb: /^tt\d{6,10}$/, csfd: /^\d{1,9}$/ };

/** Vlastnosti idú ako samostatné riadky; ich kombinácie by odpoveď nafúkli. */
export function buildWikidataQuery(ids: WikidataIds): string {
  const byId = (Object.keys(VALID) as (keyof WikidataIds)[])
    .filter((site) => ids[site].length)
    .map((site) => `{ VALUES ?id { ${ids[site].map((id) => `"${id}"`).join(" ")} } ?film wdt:${PROPERTY[site]} ?id }`);
  const values = (Object.keys(PROPERTY) as Site[]).map(
    (site) => `{ ?film wdt:${PROPERTY[site]} ?value BIND("${site}" AS ?key) }`
  );
  return `SELECT DISTINCT ?film ?key ?value WHERE {
  { SELECT DISTINCT ?film WHERE { ${byId.join(" UNION ")} } }
  ${values.join("\n  UNION ")}
  UNION { ?film wdt:P1476 ?value BIND("original" AS ?key) }
  UNION { ?film rdfs:label ?value FILTER(LANG(?value) IN ("cs", "sk", "en", "mul")) BIND("title" AS ?key) }
  UNION { ?film wdt:P57/rdfs:label ?value FILTER(LANG(?value) IN ("en", "mul")) BIND("director" AS ?key) }
  UNION { ?film wdt:P577 ?date BIND(STR(YEAR(?date)) AS ?value) BIND("year" AS ?key) }
}`;
}

export function parseWikidataResult(json: unknown): WikidataFilm[] {
  type Cell = { value?: string };
  const rows = (json as { results?: { bindings?: Record<string, Cell>[] } } | null)?.results?.bindings;
  if (!Array.isArray(rows)) throw new Error("Wikidata vrátila nečakanú odpoveď.");

  const films = new Map<string, Record<string, Set<string>>>();
  for (const { film, key, value } of rows) {
    if (!film?.value || !key?.value || !value?.value) continue;
    const facts = films.get(film.value) ?? {};
    films.set(film.value, facts);
    (facts[key.value] ??= new Set()).add(value.value.trim());
  }

  return Array.from(films.values(), (facts) => {
    const list = (key: string) => Array.from(facts[key] ?? []);
    const year = list("year").filter((value) => /^\d{4}$/.test(value)).sort()[0];
    return {
      ids: {
        tmdb: list("tmdb").filter((id) => VALID.tmdb.test(id)),
        imdb: list("imdb").map(imdbIdFrom).filter(Boolean),
        csfd: list("csfd").filter((id) => VALID.csfd.test(id)),
        rt: list("rt").map(rtIdFrom).filter(Boolean)
      },
      titles: Array.from(new Set([...list("original"), ...list("title")])).slice(0, 6),
      directors: list("director").slice(0, 6),
      ...(year ? { year } : {})
    };
  });
}

/** Prijme čokoľvek od klienta, do dotazu pustí iba platné čísla. */
export function cleanWikidataIds(input: Record<string, unknown> | null): WikidataIds {
  const clean = (site: keyof WikidataIds) => {
    const list: unknown = input?.[site];
    const ids = Array.isArray(list) ? list.map(String).filter((id) => VALID[site].test(id)) : [];
    return Array.from(new Set(ids)).slice(0, WIKIDATA_BATCH);
  };
  return { tmdb: clean("tmdb"), imdb: clean("imdb"), csfd: clean("csfd") };
}

export async function lookupWikidata(ids: WikidataIds): Promise<WikidataFilm[]> {
  if (!ids.tmdb.length && !ids.imdb.length && !ids.csfd.length) return [];
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/sparql-query",
      "User-Agent": USER_AGENT
    },
    body: buildWikidataQuery(ids),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`Wikidata vrátila HTTP ${response.status}.`);
  return parseWikidataResult(await response.json());
}
