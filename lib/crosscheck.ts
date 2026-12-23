import { csfdIdFromUrl } from "./csfd-url.ts";
import { commonPeople } from "./people.ts";
import { SITE_NAME, SITES } from "./sites.ts";
import { compareTitles } from "./title.ts";
import type { CrossIds, MovieRow, Site, WikidataFilm } from "./types.ts";

/*
 * Krížová kontrola: čísla filmu na ČSFD, IMDb, TMDb a Rotten Tomatoes musia
 * patriť tomu istému filmu. Hlavné je TMDb číslo, ostatné sa overujú voči nemu.
 */

const CLOSE_TITLE = 0.8;

/** Čísla, ktoré má film pri sebe teraz. */
export function idsOf(row: MovieRow): Record<Site, string> {
  return {
    csfd: csfdIdFromUrl(row.csfdLink),
    imdb: row.imdbId ?? "",
    tmdb: /^\d+$/.test(row.tmdbId) ? row.tmdbId : "",
    rt: row.rtId ?? ""
  };
}

function hasSameTitle(row: MovieRow, film: WikidataFilm): boolean {
  return [row.title, ...(row.otherTitles ?? [])].some((title) =>
    film.titles.some((other) => {
      const { similarity, sibling } = compareTitles(title, other);
      return similarity >= CLOSE_TITLE && !sibling;
    })
  );
}

/** null = z názvu, réžie a roku sa to nedá povedať. */
function isSameFilm(row: MovieRow, film: WikidataFilm): boolean | null {
  const sameTitle = hasSameTitle(row, film);
  const years = row.year && film.year ? Math.abs(Number(row.year) - Number(film.year)) : 0;
  if (row.directors?.length && film.directors.length) {
    if (commonPeople(row.directors, film.directors)) return sameTitle || years <= 1 ? true : null;
    return sameTitle && years <= 2 ? null : false;
  }
  return sameTitle && years <= 2 ? true : null;
}

/** Meno filmu pre používateľa; pri rovnakom názve ho odlíši réžia. */
function nameOf(row: MovieRow, film: WikidataFilm): string {
  const director = hasSameTitle(row, film) && film.directors[0];
  return `${film.titles[0] ?? "bez názvu"}${film.year ? ` (${film.year})` : ""}${director ? `, réžia ${director}` : ""}`;
}

function merge(a: WikidataFilm, b: WikidataFilm): WikidataFilm {
  const ids = Object.fromEntries(SITES.map((site) => [site, [...a.ids[site], ...b.ids[site]]])) as WikidataFilm["ids"];
  return { ...a, ids, titles: [...a.titles, ...b.titles] };
}

/** Čo k filmu doplní Wikidata: čísla, pôvodný názov a réžia, ak chýba. */
export function crossCheckPatch(row: MovieRow, films: WikidataFilm[]): Partial<MovieRow> {
  const ours = idsOf(row);
  const foreign: Record<string, string> = {};
  let known: WikidataFilm | null = null;

  for (const site of ["tmdb", "imdb", "csfd"] as const) {
    if (!ours[site] || known?.ids[site].includes(ours[site])) continue;
    const matches = films.filter((item) => item.ids[site].includes(ours[site]));
    const film = matches.find((item) => isSameFilm(row, item)) ?? matches[0];
    if (!film) continue;
    const same = isSameFilm(row, film);
    // Ten istý film môže mať vo Wikidata dva záznamy; ak však už má iné číslo, je to rozpor.
    const conflicts = known
      ? known.ids[site].length > 0 || !same
      : !same && Boolean(ours.tmdb) && film.ids.tmdb.length > 0 && !film.ids.tmdb.includes(ours.tmdb);
    if (same === false || conflicts) {
      foreign[`${site}:${ours[site]}`] = nameOf(row, film);
    } else if (known) {
      known = merge(known, film);
    } else if (same || site === "tmdb") {
      known = film; // odkaz na IMDb či ČSFD môže byť zlý, preto sám o sebe nestačí
    }
  }

  const crossIds: CrossIds = {};
  for (const site of SITES) {
    const ids = known?.ids[site] ?? [];
    // Dve rôzne čísla pri jednom filme sú nejednoznačné, okrem prípadu, že jedno z nich máme.
    const id = ids.includes(ours[site]) ? ours[site] : new Set(ids).size === 1 ? ids[0] : undefined;
    if (id) crossIds[site] = id;
  }
  if (Object.keys(foreign).length) crossIds.foreign = foreign;

  const titles = Array.from(new Set([...(row.otherTitles ?? []), ...(known?.titles ?? [])]));
  return {
    crossIds,
    ...(!ours.imdb && crossIds.imdb ? { imdbId: crossIds.imdb } : {}),
    ...(!ours.rt && crossIds.rt ? { rtId: crossIds.rt } : {}),
    ...(titles.length ? { otherTitles: titles.slice(0, 5) } : {}),
    ...(!row.directors?.length && known?.directors.length ? { directors: known.directors } : {})
  };
}

export type SiteCheck = {
  site: Site;
  /** Prázdne = odkaz chýba. */
  id: string;
  state: "ok" | "bad" | "unknown" | "missing";
  note: string;
};

export function checkSites(row: MovieRow): SiteCheck[] {
  const ours = idsOf(row);
  const theirs = row.crossIds ?? {};
  return SITES.map((site) => {
    const id = ours[site];
    const result = (state: SiteCheck["state"], note: string): SiteCheck => ({ site, id, state, note });
    if (!id) return result("missing", "odkaz chýba");
    if (site === "csfd" && row.manual) return result("ok", "určené ručne");
    if (theirs[site] === id) return result("ok", "potvrdzuje Wikidata");
    if (site === "csfd" && row.evidence && !row.needsReview) return result("ok", "overené na ČSFD");
    const owner = theirs.foreign?.[`${site}:${id}`];
    if (owner) return result("bad", `odkaz patrí filmu ${owner}`);
    if (theirs[site]) return result("bad", `Wikidata uvádza iné číslo: ${theirs[site]}`);
    return result("unknown", row.crossIds ? "Wikidata ho nevie potvrdiť" : "zatiaľ neoverené");
  });
}

/** Rozpory slovami, napríklad „IMDb: odkaz patrí filmu Venom (2018)“. */
export function conflictsOf(row: MovieRow): (SiteCheck & { text: string })[] {
  return checkSites(row)
    .filter((check) => check.state === "bad")
    .map((check) => ({ ...check, text: `${SITE_NAME[check.site]}: ${check.note}` }));
}
