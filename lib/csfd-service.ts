import { csfdGet } from "./csfd-fetch.ts";
import { buildSearchQueries, decide, hasIdentity, judgeFilm, pageCouldDecide } from "./csfd-match.ts";
import { parseFilmPage, parseSearchPage } from "./csfd-parse.ts";
import { csfdFilmUrl, csfdIdFromUrl, csfdSearchUrl, normalizeCsfdUrl } from "./csfd-url.ts";
import { normalizeText } from "./title.ts";
import { TtlCache } from "./ttl-cache.ts";
import type { CsfdCandidate, CsfdFilm, Verdict, WantedFilm } from "./types.ts";

/*
 * Párovanie jedného filmu s čo najmenším počtom stránok ČSFD:
 *   1. ak ČSFD ID pozná Wikidata, otvorí sa rovno stránka filmu (1 stránka),
 *   2. inak hľadanie podľa názvu a stránka najlepšieho kandidáta (2 stránky),
 *   3. ďalšie dotazy a stránky iba vtedy, keď ešte môžu rozhodnúť.
 * Všetko prečítané sa pamätá deň, takže opakované párovanie ČSFD nezaťaží.
 */

const MAX_SEARCH_PAGES = 3;
const MAX_FILM_PAGES = 2;

const DAY_MS = 24 * 60 * 60 * 1000;
const searchCache = new TtlCache<CsfdFilm[]>(DAY_MS, 1500);
const filmCache = new TtlCache<CsfdFilm>(DAY_MS, 3000);

type Visit = { pages: number };

export type MatchResult = { verdict: Verdict; candidates: CsfdCandidate[]; pages: number };

export async function matchFilm(wanted: WantedFilm, withRating: boolean): Promise<MatchResult> {
  const visit: Visit = { pages: 0 };
  const films = new Map<string, CsfdFilm>();
  const add = (film: CsfdFilm) => {
    const id = csfdIdFromUrl(film.url);
    if (film.fromPage || !films.get(id)?.fromPage) films.set(id, { ...films.get(id), ...film });
  };
  const current = () => decide(wanted, Array.from(films.values()));

  let filmPages = 0;
  /** Otvára stránky vybraných kandidátov, kým je čo rozhodnúť. */
  const openPages = async (pick: (candidates: CsfdCandidate[]) => CsfdCandidate | undefined) => {
    while (filmPages < MAX_FILM_PAGES) {
      const { verdict, candidates } = current();
      const next = verdict === "sure" ? undefined : pick(candidates);
      if (!next) return;
      filmPages += 1;
      add((await loadFilm(next.url, visit)) ?? { ...next, fromPage: true });
    }
  };

  if (wanted.csfdId) {
    const film = await loadFilm(csfdFilmUrl(wanted.csfdId), visit);
    if (film) add(film);
  }

  for (const query of buildSearchQueries(wanted).slice(0, MAX_SEARCH_PAGES)) {
    if (current().verdict === "sure") break;
    (await searchFilms(query, visit)).forEach(add);
    // Sľubného kandidáta over hneď, je to lacnejšie než ďalšie hľadanie.
    await openPages((candidates) =>
      candidates.find((c) => pageCouldDecide(wanted, c) && c.evidence.every((e) => e.state !== "bad"))
    );
    // Bez réžie či hercov ďalšie hľadanie nič nerozhodne — vyberie používateľ.
    const best = current().candidates[0];
    if (best && best.verdict !== "no" && !hasIdentity(wanted)) break;
  }
  await openPages((candidates) => candidates.find((c) => pageCouldDecide(wanted, c)));

  let { verdict, candidates } = current();
  if (verdict === "sure" && withRating && !candidates[0].fromPage) {
    const film = await loadFilm(candidates[0].url, visit);
    if (film) add(film);
    ({ verdict, candidates } = current());
  }
  return { verdict, candidates: candidates.slice(0, 8), pages: visit.pages };
}

/** Jedna stránka filmu porovnaná s filmom z databázy; null = film na ČSFD nie je. */
export async function readFilm(
  url: string,
  wanted: WantedFilm
): Promise<{ film: CsfdCandidate | null; pages: number }> {
  const visit: Visit = { pages: 0 };
  const film = await loadFilm(normalizeCsfdUrl(url), visit);
  return { film: film && judgeFilm(wanted, film), pages: visit.pages };
}

/** Iba pre testy. */
export function clearCsfdCaches() {
  searchCache.clear();
  filmCache.clear();
}

async function searchFilms(query: string, visit: Visit): Promise<CsfdFilm[]> {
  const key = normalizeText(query);
  const cached = searchCache.get(key);
  if (cached) return cached;

  visit.pages += 1;
  const res = await csfdGet(csfdSearchUrl(query));
  if (res.status >= 400) throw new Error(`ČSFD vrátila HTTP ${res.status}.`);

  let films: CsfdFilm[];
  if (/\/film\/\d+/.test(new URL(res.url).pathname)) {
    // Jediný výsledok: ČSFD presmerovala rovno na film.
    const film = parseFilmPage(res.body, res.url);
    films = film ? [rememberFilm(film)] : [];
  } else {
    films = parseSearchPage(res.body);
    if (!films.length && !/hled|hľad/i.test(res.body)) throw new Error("ČSFD vrátila nečakanú stránku.");
  }
  searchCache.set(key, films);
  return films;
}

async function loadFilm(url: string, visit: Visit): Promise<CsfdFilm | null> {
  const cached = filmCache.get(csfdIdFromUrl(url));
  if (cached) return cached;

  visit.pages += 1;
  const res = await csfdGet(url);
  if (res.status === 404 || res.status === 410) return null;
  if (res.status >= 400) throw new Error(`ČSFD vrátila HTTP ${res.status}.`);
  const film = parseFilmPage(res.body, res.url);
  if (!film) throw new Error("Stránku filmu na ČSFD sa nepodarilo prečítať.");
  return rememberFilm(film);
}

function rememberFilm(film: CsfdFilm): CsfdFilm {
  filmCache.set(csfdIdFromUrl(film.url), film);
  return film;
}
