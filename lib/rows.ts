import { checkSites, conflictsOf } from "./crosscheck.ts";
import { hasRatingGap } from "./csfd-match.ts";
import { csfdIdFromUrl, csfdSlugTitle } from "./csfd-url.ts";
import { compareTitles, isExtendedTitle, normalizeText } from "./title.ts";
import type { CsfdCandidate, MovieRow, WantedFilm } from "./types.ts";
import { isChanged, pairChange } from "./update-package.ts";

/* Odvodené vlastnosti filmu v zozname: do ktorej fronty patrí a čo sa s ním dá robiť. */

export type View = "decide" | "missing" | "changed" | "paired" | "all";

export function isInView(row: MovieRow, view: View): boolean {
  if (view === "decide") return Boolean(row.needsReview);
  if (view === "missing") return !row.csfdLink && !row.needsReview;
  if (view === "changed") return pairChange(row) !== null;
  if (view === "paired") return Boolean(row.csfdLink) && !row.needsReview;
  return true;
}

export type Counts = Record<View, number> & {
  /** Koľko filmov doplní „Dopárovať“. */
  fill: number;
  /** Koľko filmov je v balíčku pre Filmy: zmenené páry a doplnené odkazy. */
  package: number;
  /** Páry, ktoré ešte nikto neoveril, a z nich nápadne podozrivé. */
  unchecked: number;
  suspicious: number;
};

export function countRows(rows: MovieRow[], withRating: boolean): Counts {
  const count = (test: (row: MovieRow) => boolean) => rows.reduce((sum, row) => sum + Number(test(row)), 0);
  return {
    decide: count((row) => isInView(row, "decide")),
    missing: count((row) => isInView(row, "missing")),
    changed: count((row) => isInView(row, "changed")),
    paired: count((row) => isInView(row, "paired")),
    all: rows.length,
    fill: rowsToFill(rows, withRating).length,
    package: count(isChanged),
    unchecked: count(isUnchecked),
    suspicious: count(isSuspicious)
  };
}

/** Kde začať: najprv nerozhodnuté filmy, potom tie bez páru. */
export function firstView(rows: MovieRow[]): View {
  if (rows.some((row) => isInView(row, "decide"))) return "decide";
  return rows.some((row) => isInView(row, "missing")) ? "missing" : "all";
}

/** Návrhy z ČSFD bez filmu, ktorý je pri riadku už teraz (ten sa ukazuje zvlášť). */
export function splitCandidates(row: MovieRow): { current?: CsfdCandidate; suggestions: CsfdCandidate[] } {
  const currentId = csfdIdFromUrl(row.csfdLink);
  const films = row.candidates ?? [];
  const current = currentId ? films.find((film) => csfdIdFromUrl(film.url) === currentId) : undefined;
  return { current, suggestions: films.filter((film) => film !== current) };
}

/** Čo o filme vieme — podľa toho sa na ČSFD hľadá a overuje. */
export function wantedOf(row: MovieRow): WantedFilm {
  return {
    title: row.title,
    year: row.crossIds?.year ?? row.year,
    otherTitles: row.otherTitles,
    directors: row.directors,
    cast: row.cast,
    minutes: row.minutes,
    refRating: row.refRating,
    csfdId: row.crossIds?.csfd
  };
}

/** Podozrivý ČSFD pár alebo rozpor medzi databázami, ktorý ešte nečaká na rozhodnutie. */
export function isSuspicious(row: MovieRow): boolean {
  return !row.needsReview && (suspicionOf(row) !== null || conflictsOf(row).length > 0);
}

/** Pod touto podobnosťou je adresa na ČSFD zrejme iný film (alebo úplne iný preklad). */
const SLUG_SIMILARITY = 0.65;
const suspicions = new WeakMap<MovieRow, string | null>();

/** Pár z databázy, ktorý ešte nepotvrdila automatika ani používateľ. */
function isUnchecked(row: MovieRow): boolean {
  return Boolean(row.csfdLink) && !row.needsReview && !row.manual && !row.evidence;
}

/** Prečo sa neoverený pár zdá podozrivý už bez otvorenia ČSFD; null = nič nápadné. */
export function suspicionOf(row: MovieRow): string | null {
  if (!isUnchecked(row)) return null;
  let reason = suspicions.get(row);
  if (reason === undefined) {
    reason = findSuspicion(row);
    suspicions.set(row, reason);
  }
  return reason;
}

function findSuspicion(row: MovieRow): string | null {
  const check = checkSites(row).find(({ site }) => site === "csfd");
  if (check?.state === "bad") return `Krížová kontrola: ${check.note}`;
  const slug = csfdSlugTitle(row.csfdLink);
  const titles = [row.title, ...(row.otherTitles ?? [])];
  const isOther = (title: string) => compareTitles(slug, title).similarity < SLUG_SIMILARITY && !isExtendedTitle(slug, title);
  if (slug && titles.every(isOther)) {
    return `Odkaz vedie na „${slug}“`;
  }
  if (hasRatingGap(row.csfdRating, row.refRating)) {
    return `ČSFD ${parseInt(row.csfdRating, 10)} % oproti ${Math.round(row.refRating!)} % na IMDb/TMDb`;
  }
  return null;
}

export type RowState = { label: string; tone: "ok" | "warn" | "bad" | "idle"; note?: string };

/** Poradie pri radení podľa stavu: najprv to, čo na niečo čaká. */
export const STATE_ORDER = [
  "Rozhodnúť",
  "Chyba",
  "Nenájdené",
  "Bez ČSFD",
  "Podozrivé",
  "Neoverené",
  "Spárované",
  "Overené",
  "Určené ručne",
  "Nie je na ČSFD"
];

/** Stav filmu do tabuľky: krátky štítok a prípadne dôvod, prečo si film pozrieť. */
export function stateOf(row: MovieRow): RowState {
  const failure = row.status === "error" ? row.message : undefined;
  if (row.needsReview) return { label: "Rozhodnúť", tone: "warn" };
  if (!row.csfdLink) {
    if (row.manual) return { label: "Nie je na ČSFD", tone: "idle" };
    if (failure) return { label: "Chyba", tone: "bad", note: failure };
    return row.status === "not_found" ? { label: "Nenájdené", tone: "bad" } : { label: "Bez ČSFD", tone: "idle" };
  }
  if (failure) return { label: "Neoverené", tone: "warn", note: failure };
  const suspicion = suspicionOf(row);
  if (suspicion) return { label: "Podozrivé", tone: "warn", note: suspicion };
  if (row.manual) return { label: "Určené ručne", tone: "ok" };
  return { label: row.evidence ? "Overené" : "Spárované", tone: "ok" };
}

/** Čo sa zapíše do Filmy a čo tam bolo predtým; null = bez zmeny. */
export function changeNote(row: MovieRow): string | null {
  const change = pairChange(row);
  if (!change) return null;
  if (change === "new") return "Nový pár";
  const { csfdLink, csfdRating } = row.source!;
  if (change === "rating") return `Hodnotenie predtým ${csfdRating || "chýbalo"}`;
  const before = [csfdSlugTitle(csfdLink) || csfdIdFromUrl(csfdLink), csfdRating].filter(Boolean).join(", ");
  return change === "removed" ? `Odstráni sa: ${before}` : `Predtým: ${before}`;
}

/** Ten istý film uložený v databáze dvakrát — hotový pár sa dá prevziať bez hľadania. */
export function pairedTwin(rows: MovieRow[], row: MovieRow): MovieRow | undefined {
  if (!row.tmdbId) return undefined;
  return rows.find(
    (other) =>
      other !== row &&
      other.tmdbId === row.tmdbId &&
      Boolean(other.csfdLink) &&
      !other.needsReview &&
      normalizeText(other.title) === normalizeText(row.title)
  );
}

/** Iný film, ktorý už má tento ČSFD odkaz. Dva rôzne filmy na jednom odkaze = jeden je zle. */
export function filmWithSameCsfd(rows: MovieRow[], row: MovieRow, csfdId: string): MovieRow | undefined {
  return rows.find((other) => {
    if (other === row || other.localId === row.localId || !other.csfdLink) return false;
    if (csfdIdFromUrl(other.csfdLink) !== csfdId) return false;
    if (other.tmdbId && row.tmdbId) return other.tmdbId !== row.tmdbId;
    return normalizeText(other.title) !== normalizeText(row.title) || other.year !== row.year;
  });
}

/** Filmy na dopárovanie: bez páru a páry bez hodnotenia. Čo rozhodol používateľ, sa nemení. */
export function rowsToFill(rows: MovieRow[], withRating: boolean): MovieRow[] {
  return rows.filter((row) => {
    if (!row.title || row.needsReview) return false;
    return row.csfdLink ? withRating && !row.csfdRating : !row.manual;
  });
}

export type CheckPlan = {
  /** Páry, ktoré potvrdila Wikidata — ČSFD netreba navštíviť. */
  confirmed: MovieRow[];
  /** Rozpor v krížovej kontrole, iný názov v odkaze, nezvyčajný rozdiel hodnotení alebo neistý návrh z Wikidata. */
  suspicious: MovieRow[];
  /** Nič nápadné, ale istotu dá iba stránka na ČSFD. */
  unverified: MovieRow[];
};

/** Neistý návrh z Wikidata, ktorému stránka na ČSFD môže istotu ešte dať. */
function hasUnseenSuggestion(row: MovieRow): boolean {
  const best = row.needsReview ? row.candidates?.[0] : undefined;
  return best?.verdict === "maybe" && !best.fromPage && csfdIdFromUrl(best.url) === row.crossIds?.csfd;
}

/** Rozdelí ešte neoverené páry podľa toho, či a ako naliehavo ich treba pozrieť na ČSFD. */
export function planCheck(rows: MovieRow[]): CheckPlan {
  const plan: CheckPlan = { confirmed: [], suspicious: [], unverified: [] };
  for (const row of rows) {
    if (hasUnseenSuggestion(row)) plan.suspicious.push(row);
    if (!isUnchecked(row)) continue;
    if (row.crossIds?.csfd === csfdIdFromUrl(row.csfdLink)) plan.confirmed.push(row);
    else if (suspicionOf(row)) plan.suspicious.push(row);
    else plan.unverified.push(row);
  }
  return plan;
}
