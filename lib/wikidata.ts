import { imdbIdFrom, rtIdFrom, SITES } from "./sites.ts";
import type { Site, WikidataFilm } from "./types.ts";

/*
 * Wikidata má pri filme jeho čísla na TMDb, IMDb, ČSFD aj Rotten Tomatoes. Dvoma
 * dotazmi sa tak dá krížovo skontrolovať sto filmov bez jedinej návštevy tých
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

/** Filmy, ktorým patrí aspoň jedno z našich čísel. */
export function buildFindQuery(ids: WikidataIds): string {
  const byId = (Object.keys(VALID) as (keyof WikidataIds)[])
    .filter((site) => ids[site].length)
    .map((site) => `{ VALUES ?id { ${ids[site].map((id) => `"${id}"`).join(" ")} } ?film wdt:${PROPERTY[site]} ?id }`);
  return `SELECT DISTINCT ?film WHERE { ${byId.join(" UNION ")} }`;
}

/**
 * Údaje o filmoch. Vlastnosti idú ako samostatné riadky, ich kombinácie by odpoveď
 * nafúkli. Zoznam filmov je v každej vetve, inak Wikidata prechádza všetky filmy
 * sveta a odpoveď nestihne.
 */
export function buildFactsQuery(films: string[]): string {
  const facts = [
    ...SITES.map((site) => `wdt:${PROPERTY[site]} ?value BIND("${site}" AS ?key)`),
    'wdt:P1476 ?value BIND("original" AS ?key)',
    'rdfs:label ?value FILTER(LANG(?value) IN ("cs", "sk", "en", "mul")) BIND(LANG(?value) AS ?key)',
    'wdt:P57/rdfs:label ?value FILTER(LANG(?value) IN ("en", "mul")) BIND("director" AS ?key)',
    'wdt:P577 ?date BIND(STR(YEAR(?date)) AS ?value) BIND("year" AS ?key)'
  ];
  const branch = `VALUES ?film { ${films.map((id) => `wd:${id}`).join(" ")} } ?film`;
  return `SELECT DISTINCT ?film ?key ?value WHERE {
  ${facts.map((fact) => `{ ${branch} ${fact} }`).join("\n  UNION ")}
}`;
}

type Binding = Record<string, { value?: string }>;

function bindingsOf(json: unknown): Binding[] {
  const rows = (json as { results?: { bindings?: Binding[] } } | null)?.results?.bindings;
  if (!Array.isArray(rows)) throw new Error("Wikidata vrátila nečakanú odpoveď.");
  return rows;
}

/** Čísla nájdených filmov, napríklad „Q83495“. */
export function parseFoundFilms(json: unknown): string[] {
  const ids = bindingsOf(json).map(({ film }) => /\/(Q\d+)$/.exec(film?.value ?? "")?.[1] ?? "");
  return Array.from(new Set(ids.filter(Boolean)));
}

export function parseFacts(json: unknown): WikidataFilm[] {
  const films = new Map<string, Record<string, Set<string>>>();
  for (const { film, key, value } of bindingsOf(json)) {
    if (!film?.value || !key?.value || !value?.value) continue;
    const facts = films.get(film.value) ?? {};
    films.set(film.value, facts);
    (facts[key.value] ??= new Set()).add(value.value.trim());
  }

  return Array.from(films.values(), (facts) => {
    const list = (...keys: string[]) => keys.flatMap((key) => Array.from(facts[key] ?? []));
    const year = list("year").filter((value) => /^\d{4}$/.test(value)).sort()[0];
    return {
      ids: {
        tmdb: list("tmdb").filter((id) => VALID.tmdb.test(id)),
        imdb: list("imdb").map(imdbIdFrom).filter(Boolean),
        csfd: list("csfd").filter((id) => VALID.csfd.test(id)),
        rt: list("rt").map(rtIdFrom).filter(Boolean)
      },
      // Prvý názov vidí používateľ a hľadá sa podľa neho, preto musí byť v latinke.
      titles: Array.from(new Set(list("original", "cs", "sk", "en", "mul")))
        .sort((a, b) => Number(isLatin(b)) - Number(isLatin(a)))
        .slice(0, 6),
      directors: list("director").slice(0, 6),
      ...(year ? { year } : {})
    };
  });
}

const isLatin = (title: string) => /^[\p{Script=Latin}\P{L}]+$/u.test(title);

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
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const films = parseFoundFilms(await ask(buildFindQuery(ids), signal));
  return films.length ? parseFacts(await ask(buildFactsQuery(films), signal)) : [];
}

async function ask(query: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/sparql-query",
      "User-Agent": USER_AGENT
    },
    body: query,
    signal
  });
  if (!response.ok) throw new Error(`Wikidata vrátila HTTP ${response.status}.`);
  return response.json();
}
