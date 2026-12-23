import { csfdIdFromUrl, csfdSlugTitle } from "./csfd-url.ts";
import { commonPeople } from "./people.ts";
import { SITE_NAME, SITES } from "./sites.ts";
import { isSameTitle } from "./title.ts";
import type { CrossIds, ForeignFilm, MovieRow, Site, WikidataFilm } from "./types.ts";

/*
 * Krížová kontrola: čísla filmu na ČSFD, IMDb, TMDb a Rotten Tomatoes musia
 * patriť tomu istému filmu. Hlavné je TMDb číslo, ostatné sa overujú voči nemu.
 */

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
  return [row.title, ...(row.otherTitles ?? [])].some((title) => film.titles.some((other) => isSameTitle(title, other)));
}

const yearsApart = (row: MovieRow, film: WikidataFilm) =>
  row.year && film.year ? Math.abs(Number(row.year) - Number(film.year)) : 0;

/**
 * null = z názvu, réžie a roku sa to nedá povedať. Český názov Wikidata často nemá,
 * preto iný názov sám o sebe nič neznamená. Rok sa líši najviac o jeden.
 */
function isSameFilm(row: MovieRow, film: WikidataFilm): boolean | null {
  const ours = idsOf(row);
  const years = yearsApart(row, film);
  const sameTitle = hasSameTitle(row, film);
  const sameDirector =
    row.directors?.length && film.directors.length ? commonPeople(row.directors, film.directors) > 0 : null;
  /** TMDb číslo aj ČSFD odkaz patria tomuto filmu. */
  const agreed = film.ids.tmdb.includes(ours.tmdb) && film.ids.csfd.includes(ours.csfd);

  if (years > 1) {
    // Keď sa zhodnú obe čísla aj réžia, zlý je iba rok v databáze.
    if (sameDirector && (agreed || (sameTitle && years <= 3))) return true;
    return years === 2 && (sameTitle || sameDirector) ? null : false;
  }
  if (agreed || sameDirector) return true; // réžia môže byť zapísaná inak („Bobby“ a „Robert“ Moresco)
  if (sameDirector === false) return sameTitle ? null : false;
  return sameTitle || null;
}

/** Meno filmu pre používateľa; menovca odlíši réžia. */
function foreignFilm(row: MovieRow, film: WikidataFilm, site: Site): ForeignFilm {
  const ours = idsOf(row);
  const sameTitle = hasSameTitle(row, film) || (site === "csfd" && isSameTitle(csfdSlugTitle(row.csfdLink), row.title));
  const namesake = sameTitle && yearsApart(row, film) <= 1;
  const director = namesake && film.directors[0];
  const [tmdb] = film.ids.tmdb;
  return {
    name: `${film.titles[0] ?? "bez názvu"}${film.year ? ` (${film.year})` : ""}${director ? `, réžia ${director}` : ""}`,
    ...(namesake && tmdb && !film.ids.tmdb.includes(ours.tmdb) ? { tmdb } : {})
  };
}

function merge(a: WikidataFilm, b: WikidataFilm): WikidataFilm {
  const ids = Object.fromEntries(SITES.map((site) => [site, [...a.ids[site], ...b.ids[site]]])) as WikidataFilm["ids"];
  return { ...a, ids, titles: [...a.titles, ...b.titles] };
}

/** Nájde film vo Wikidata a povie, čo k nemu doplniť: čísla, pôvodný názov a réžiu, ak chýba. */
export function crossCheck(
  row: MovieRow,
  films: WikidataFilm[]
): { film: WikidataFilm | null; patch: Partial<MovieRow> & { crossIds: CrossIds } } {
  const ours = idsOf(row);
  const foreign: Record<string, ForeignFilm> = {};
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
      foreign[`${site}:${ours[site]}`] = foreignFilm(row, film, site);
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
  if (known && yearsApart(row, known) > 1) crossIds.year = known.year;

  const checked = { ...row, crossIds };
  // Samotné TMDb číslo nestačí, aj to môže byť zlé. Odkazy sa inak doplnia až s overeným párom.
  const certain = known && (known.ids.csfd.includes(ours.csfd) || hasSameTitle(row, known));
  // Pri spornom páre by sa návrh cez vlastné názvy potvrdil sám sebou.
  const titles = isDisputed(checked) ? [] : (known?.titles ?? []);
  const otherTitles = Array.from(new Set([...(row.otherTitles ?? []), ...titles])).slice(0, 5);
  return {
    film: known,
    patch: {
      crossIds,
      ...(certain ? missingLinks(checked) : {}),
      ...(otherTitles.length ? { otherTitles } : {}),
      ...(!row.directors?.length && known?.directors.length ? { directors: known.directors } : {})
    }
  };
}

/** Odkazy, ktoré filmu chýbajú a Wikidata ich pozná. */
export function missingLinks({ imdbId, rtId, crossIds }: MovieRow): Pick<MovieRow, "imdbId" | "rtId"> {
  return {
    ...(!imdbId && crossIds?.imdb ? { imdbId: crossIds.imdb } : {}),
    ...(!rtId && crossIds?.rt ? { rtId: crossIds.rt } : {})
  };
}

export type SiteCheck = {
  site: Site;
  /** Prázdne = odkaz chýba. */
  id: string;
  state: "ok" | "bad" | "unknown" | "missing";
  note: string;
};

/** TMDb číslo menovca, ktorému patrí náš ČSFD odkaz. Ak je to náš film, zlé je naše TMDb číslo. */
function namesakeTmdb({ csfdLink, crossIds }: MovieRow): string | undefined {
  return crossIds?.foreign?.[`csfd:${csfdIdFromUrl(csfdLink)}`]?.tmdb;
}

export function checkSites(row: MovieRow): SiteCheck[] {
  const ours = idsOf(row);
  const theirs = row.crossIds ?? {};
  const ownerOf = (site: Site) => theirs.foreign?.[`${site}:${ours[site]}`];
  return SITES.map((site) => {
    const id = ours[site];
    const result = (state: SiteCheck["state"], note: string): SiteCheck => ({ site, id, state, note });
    if (!id) return result("missing", "odkaz chýba");
    if (site === "csfd" && row.manual) return result("ok", "určené ručne");
    const confirmed = site === "tmdb" && row.manual ? namesakeTmdb(row) : undefined;
    if (confirmed) return result("bad", `film na ČSFD má číslo ${confirmed}`);
    if (theirs[site] === id) return result("ok", "potvrdzuje Wikidata");
    if (site === "csfd" && row.evidence && !row.needsReview) return result("ok", "overené na ČSFD");
    const owner = ownerOf(site);
    if (owner) return result("bad", `${site === "tmdb" ? "číslo" : "odkaz"} patrí filmu ${owner.name}`);
    if (theirs[site]) return result("bad", `Wikidata uvádza iné číslo: ${theirs[site]}`);
    return result("unknown", row.crossIds ? "Wikidata ho nevie potvrdiť" : "zatiaľ neoverené");
  });
}

/** Odkaz na ČSFD patrí podľa krížovej kontroly inému filmu. */
export function isDisputed(row: MovieRow): boolean {
  return checkSites(row).some(({ site, state }) => site === "csfd" && state === "bad");
}

export type Conflict = {
  about: Site | "year";
  /** „IMDb: odkaz patrí filmu Venom (2018)“ */
  text: string;
  /** Čo s tým, ak to párovač nevie opraviť sám. */
  hint?: string;
};

/** Rozpory medzi databázami slovami. */
export function conflictsOf(row: MovieRow): Conflict[] {
  const conflicts = checkSites(row)
    .filter(({ state }) => state === "bad")
    .map(({ site, note }): Conflict => ({ about: site, text: `${SITE_NAME[site]}: ${note}`, hint: hintFor(site, row) }));
  const year = row.crossIds?.year;
  if (year) {
    conflicts.push({ about: "year", text: `Rok: film je z roku ${year}, v databáze je ${row.year}`, hint: "Oprav ho vo Filmy." });
  }
  return conflicts;
}

function hintFor(site: Site, row: MovieRow): string | undefined {
  if (site === "tmdb") return "Vo Filmy skontroluj číslo a rok.";
  const tmdb = site === "csfd" && row.candidates?.[0]?.verdict !== "sure" && namesakeTmdb(row);
  return tmdb ? `Ak je to tvoj film, ponechaj pár a vo Filmy oprav TMDb číslo na ${tmdb}.` : undefined;
}
