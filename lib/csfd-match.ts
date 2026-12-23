import { csfdIdFromUrl } from "./csfd-url.ts";
import { commonPeople } from "./people.ts";
import { compareTitles, mainTitle, normalizeText, type TitleMatch } from "./title.ts";
import type { CsfdCandidate, CsfdFilm, Evidence, Verdict, WantedFilm } from "./types.ts";

/*
 * Rozhodovanie, či je film na ČSFD naozaj ten istý film ako v databáze.
 *
 * Názov a rok nestačia: rovnaký názov má veľa filmov a rok sa medzi TMDb
 * a ČSFD bežne líši. Rozhoduje preto totožnosť — réžia, herci, dĺžka alebo ID
 * z Wikidata. Skóre iba zoraďuje kandidátov, o zápise rozhoduje verdikt:
 * bez potvrdenej totožnosti sa pár nezapíše sám, ale ponúkne sa na výber.
 */

const SAME_TITLE = 0.95;
const CLOSE_TITLE = 0.8;
/** Keď sú dva filmy takto blízko seba, vyberie používateľ. */
const RIVAL_SCORE_GAP = 8;
/** Bežný rozdiel ČSFD − priemer IMDb/TMDb; mimo neho je pár podozrivý. */
const RATING_GAP_LOW = -25;
const RATING_GAP_HIGH = 22;

type Facts = {
  title: TitleMatch & { name: string };
  /** Rok na ČSFD mínus rok v databáze; null = niektorý nepoznáme. */
  yearDiff: number | null;
  /** respelled = meno nesedí, ale herci áno (iný prepis mena, druhý z dvojice režisérov). */
  director: "same" | "respelled" | "other" | "unknown";
  sharedCast: number | null;
  minutesDiff: number | null;
  sameId: boolean;
};

export function judgeFilm(wanted: WantedFilm, film: CsfdFilm): CsfdCandidate {
  return toCandidate(wanted, film, gatherFacts(wanted, film));
}

/** Zoradí filmy od najpravdepodobnejšieho a rozhodne, či sa prvý môže zapísať sám. */
export function decide(wanted: WantedFilm, films: CsfdFilm[]): { verdict: Verdict; candidates: CsfdCandidate[] } {
  const judged = films
    .map((film) => {
      const facts = gatherFacts(wanted, film);
      return { facts, candidate: toCandidate(wanted, film, facts) };
    })
    .sort((a, b) => rank(b.candidate) - rank(a.candidate));
  const candidates = judged.map((item) => item.candidate);
  const best = judged[0];
  if (!best) return { verdict: "no", candidates };

  const others = judged.slice(1);
  if (best.candidate.verdict === "sure") {
    const rival = others.some(
      ({ candidate }) => candidate.verdict === "sure" && best.candidate.score - candidate.score < RIVAL_SCORE_GAP
    );
    if (rival) best.candidate.verdict = "maybe";
  } else if (!hasIdentity(wanted) && isPlainMatch(best.facts, best.candidate)) {
    // Poznáme iba názov a rok (staré CSV): zapíš len úplnú zhodu bez menovca v blízkych rokoch.
    const namesake = others.some(
      ({ facts }) => facts.title.similarity >= CLOSE_TITLE && Math.abs(facts.yearDiff ?? 0) <= 2
    );
    if (!namesake) best.candidate.verdict = "sure";
  }
  return { verdict: best.candidate.verdict, candidates };
}

/** Pomohla by stránka filmu rozhodnúť viac, než čo už vidno vo výsledkoch hľadania? */
export function pageCouldDecide(wanted: WantedFilm, candidate: CsfdCandidate): boolean {
  if (candidate.fromPage || candidate.verdict === "no") return false;
  const sameTitle = candidate.evidence.some((e) => e.field === "title" && e.state === "ok");
  return hasIdentity(wanted) || !sameTitle;
}

/** Čo hľadať na ČSFD, od najsľubnejšieho dotazu. */
export function buildSearchQueries(wanted: Pick<WantedFilm, "title" | "year" | "otherTitles">): string[] {
  const title = wanted.title.trim();
  const queries = [title, ...(wanted.otherTitles ?? []), mainTitle(title)];
  // Pri veľa menovcoch sa hľadaný film nemusí zmestiť na prvú stránku výsledkov.
  if (wanted.year) queries.push(`${title} ${wanted.year}`);

  const seen = new Set<string>();
  return queries.filter((query) => {
    const key = normalizeText(query);
    if (!/[\p{Script=Latin}\p{N}]/u.test(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Poznáme o filme niečo, čím sa dá overiť viac než názov a rok? */
export function hasIdentity(wanted: WantedFilm): boolean {
  return Boolean(wanted.directors?.length || wanted.cast?.length || wanted.minutes || wanted.csfdId);
}

/** Podozrivo veľký rozdiel hodnotení, napr. ČSFD 48 % oproti 77 % na IMDb/TMDb. */
export function hasRatingGap(csfdRating: string | undefined, refRating: number | undefined): boolean {
  const csfd = parseInt(csfdRating ?? "", 10);
  if (!Number.isFinite(csfd) || !refRating) return false;
  const gap = csfd - refRating;
  return gap < RATING_GAP_LOW || gap > RATING_GAP_HIGH;
}

function gatherFacts(wanted: WantedFilm, film: CsfdFilm): Facts {
  const title = bestTitleMatch(wanted, film);
  const years = [Number(film.year), Number(wanted.year)];
  const yearDiff = film.year && wanted.year && years.every(Number.isFinite) ? years[0] - years[1] : null;
  const sharedCast = wanted.cast?.length && film.cast?.length ? commonPeople(wanted.cast, film.cast) : null;

  let director: Facts["director"] = "unknown";
  if (wanted.directors?.length && film.directors?.length) {
    if (commonPeople(wanted.directors, film.directors)) director = "same";
    else {
      const sameFilm = title.similarity >= SAME_TITLE && Math.abs(yearDiff ?? 0) <= 1 && (sharedCast ?? 0) >= 2;
      director = sameFilm ? "respelled" : "other";
    }
  }
  return {
    title,
    yearDiff,
    director,
    sharedCast,
    minutesDiff: wanted.minutes && film.minutes ? Math.abs(wanted.minutes - film.minutes) : null,
    sameId: Boolean(wanted.csfdId) && wanted.csfdId === csfdIdFromUrl(film.url)
  };
}

function bestTitleMatch(wanted: WantedFilm, film: CsfdFilm): Facts["title"] {
  let best: Facts["title"] = { similarity: 0, sibling: false, partial: false, name: film.title };
  for (const name of [film.title, ...(film.altTitles ?? [])]) {
    for (const wantedName of [wanted.title, ...(wanted.otherTitles ?? [])]) {
      const match = compareTitles(name, wantedName);
      if (match.similarity > best.similarity) best = { ...match, name };
    }
  }
  return best;
}

function toCandidate(wanted: WantedFilm, film: CsfdFilm, facts: Facts): CsfdCandidate {
  return {
    ...film,
    score: scoreOf(film, facts),
    verdict: verdictOf(wanted, film, facts),
    evidence: evidenceOf(wanted, film, facts)
  };
}

function rank(candidate: CsfdCandidate): number {
  return { sure: 2000, maybe: 1000, no: 0 }[candidate.verdict] + candidate.score;
}

function scoreOf(film: CsfdFilm, facts: Facts): number {
  const years = facts.yearDiff === null ? null : Math.abs(facts.yearDiff);
  let score = 40 * facts.title.similarity;
  score += years === null ? 4 : ([18, 14, 9, 4][years] ?? (years <= 5 ? -6 : -18));
  score += { same: 28, respelled: 10, unknown: 0, other: -28 }[facts.director];
  if (facts.sharedCast) score += facts.sharedCast >= 2 ? 8 : 5;
  else if (facts.sharedCast === 0 && film.fromPage) score -= 10;
  if (facts.minutesDiff !== null) score += facts.minutesDiff <= 3 ? 6 : facts.minutesDiff > 25 ? -12 : 0;
  if (facts.sameId) score += 25;
  score -= { film: 0, tv_film: 2, other: 8, series: 25, episode: 40 }[film.kind];
  return Math.max(0, Math.min(100, Math.round(score)));
}

function verdictOf(wanted: WantedFilm, film: CsfdFilm, facts: Facts): Verdict {
  const { title, director, sameId } = facts;
  const years = facts.yearDiff === null ? 0 : Math.abs(facts.yearDiff);
  const sharedCast = facts.sharedCast ?? 0;
  const sameLength = facts.minutesDiff !== null && facts.minutesDiff <= 3;
  const sameTitle = title.similarity >= SAME_TITLE;
  // Zhoda iba bez podtitulu („Sherlock Holmes“ × „Sherlock Holmes: Hra stínů“) platí len v tom istom čase.
  const closeTitle = title.similarity >= CLOSE_TITLE && !title.sibling && (!title.partial || years <= 1);

  const confirmed =
    (director === "same" && closeTitle && years <= 3) ||
    // Úplne iný preklad názvu („Jumper“ × „Skokan“): musí sedieť všetko ostatné.
    (director === "same" && !title.sibling && years <= 1 && sharedCast >= 2 && sameLength) ||
    (director === "unknown" && sameTitle && years <= 1 && (sharedCast >= 1 || sameLength)) ||
    director === "respelled" ||
    (sameId && closeTitle && years <= 1) ||
    (sameId && director !== "other" && years <= 3 && (closeTitle || director === "same" || sharedCast >= 1 || sameLength));

  if (confirmed) {
    const contradicts =
      film.kind === "series" ||
      film.kind === "episode" ||
      (facts.minutesDiff !== null && facts.minutesDiff > 25) ||
      (director !== "same" && hasRatingGap(film.rating, wanted.refRating));
    return contradicts ? "maybe" : "sure";
  }

  if (sameId) return "maybe";
  if (film.kind === "series" && director !== "same") return "no";
  if (director === "other") return sameTitle && years <= 1 ? "maybe" : "no";
  if (sameTitle || (director === "same" && years <= 3)) return "maybe";
  return title.similarity >= CLOSE_TITLE && !title.sibling && years <= 5 ? "maybe" : "no";
}

function isPlainMatch(facts: Facts, candidate: CsfdCandidate): boolean {
  return (
    candidate.verdict === "maybe" &&
    facts.title.similarity >= SAME_TITLE &&
    facts.yearDiff === 0 &&
    (candidate.kind === "film" || candidate.kind === "tv_film")
  );
}

function evidenceOf(wanted: WantedFilm, film: CsfdFilm, facts: Facts): Evidence[] {
  const list: Evidence[] = [];
  const add = (field: Evidence["field"], state: Evidence["state"], text: string) => list.push({ field, state, text });

  const { title } = facts;
  if (title.similarity >= SAME_TITLE) {
    add("title", "ok", title.name === film.title ? "Názov sedí" : `Sedí názov „${title.name}“`);
  } else if (title.sibling) add("title", "bad", "Zrejme iný diel");
  else if (title.partial) add("title", "warn", "Líši sa podtitul");
  else if (title.similarity >= CLOSE_TITLE) add("title", "ok", "Názov takmer sedí");
  else add("title", facts.director === "same" || facts.sameId ? "warn" : "bad", "Iný názov");

  if (facts.yearDiff !== null) {
    const years = Math.abs(facts.yearDiff);
    if (years === 0) add("year", "ok", "Rok sedí");
    else if (years === 1) add("year", "ok", `Rok o 1 vedľa (${film.year})`);
    else add("year", years <= 3 ? "warn" : "bad", `Iný rok: ${film.year}`);
  }

  const directors = film.directors?.slice(0, 2).join(", ");
  if (facts.director === "same") add("director", "ok", "Réžia sedí");
  else if (facts.director === "respelled") add("director", "warn", `Réžia uvedená inak: ${directors}`);
  else if (facts.director === "other") add("director", "bad", `Iná réžia: ${directors}`);

  if (facts.sharedCast) add("cast", "ok", "Herci sedia");
  else if (facts.sharedCast === 0 && film.fromPage) add("cast", "bad", "Iní herci");

  if (facts.minutesDiff !== null) {
    if (facts.minutesDiff <= 3) add("minutes", "ok", "Dĺžka sedí");
    else if (facts.minutesDiff > 10) {
      add("minutes", facts.minutesDiff > 25 ? "bad" : "warn", `Iná dĺžka: ${film.minutes} min`);
    }
  }

  if (film.kind === "series" || film.kind === "episode") add("kind", "bad", "Seriál");
  if (facts.sameId) add("id", "ok", "Potvrdzuje Wikidata");
  if (hasRatingGap(film.rating, wanted.refRating)) {
    add("rating", "warn", `ČSFD ${parseInt(film.rating!, 10)} % oproti ${Math.round(wanted.refRating!)} % na IMDb/TMDb`);
  }
  return list;
}
