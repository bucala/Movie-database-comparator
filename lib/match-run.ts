import { crossCheck, idsOf, isDisputed, missingLinks } from "./crosscheck.ts";
import { judgeFilm } from "./csfd-match.ts";
import { csfdFilmUrl, csfdIdFromUrl, csfdSlugTitle } from "./csfd-url.ts";
import { filmWithSameCsfd, pairedTwin, wantedOf } from "./rows.ts";
import { isSameTitle } from "./title.ts";
import type {
  CsfdCandidate,
  CsfdFilmResponse,
  CsfdSearchResponse,
  Evidence,
  MovieRow,
  WantedFilm,
  WikidataFilm
} from "./types.ts";
import { WIKIDATA_BATCH, type WikidataIds } from "./wikidata.ts";

/*
 * Beh párovania. Najprv sa opýta Wikidata, ktorá pozná ČSFD číslo väčšiny filmov,
 * a na ČSFD ide až po to, čo ešte chýba. Filmy idú prísne po jednom a po každej
 * návšteve nasleduje pauza; keď ČSFD nestíha, beh počká a skúsi ten istý film znova.
 *
 * Automatika zapisuje pár iba filmu, ktorý žiadny nemá. Existujúci pár nikdy
 * neprepíše — ak nájde lepší, ponúkne ho na rozhodnutie.
 */

export type MatchApi = {
  wikidata(ids: WikidataIds, signal: AbortSignal): Promise<WikidataFilm[]>;
  search(wanted: WantedFilm, withRating: boolean, signal: AbortSignal): Promise<CsfdSearchResponse>;
  film(url: string, wanted: WantedFilm, signal: AbortSignal): Promise<CsfdFilmResponse>;
};

export class ApiError extends Error {
  /** Za koľko ms to skúsiť znova; undefined = čakanie nepomôže. */
  readonly retryAfterMs?: number;
  /** Server odmieta všetko (chýba token), pokračovať nemá zmysel. */
  readonly denied: boolean;

  constructor(message: string, info: { retryAfterMs?: number; denied?: boolean } = {}) {
    super(message);
    this.retryAfterMs = info.retryAfterMs;
    this.denied = info.denied ?? false;
  }
}

/** find = film bez páru · check = overiť terajší pár · search = hľadať znova, aj keď pár má */
export type Job = { id: string; action: "find" | "check" | "search" };

export type RunProgress = {
  label: string;
  done: number;
  total: number;
  /** Film, na ktorom sa práve pracuje. */
  activeId: string | null;
  /** ČSFD nestíha: dokedy sa čaká. */
  waitingUntil: number | null;
  remainingMs: number;
};

export type RunSummary = {
  /** busy = ČSFD dlho odmieta · failing = veľa chýb za sebou · denied = chýba token */
  end: "done" | "stopped" | "busy" | "failing" | "denied";
  paired: number;
  confirmed: number;
  review: number;
  missing: number;
  failed: number;
  lastError?: string;
};

type Outcome = { result: "paired" | "confirmed" | "review" | "missing"; patch: Partial<MovieRow>; pages: number };

const MAX_WAITS = 5;
const MAX_FAILURES = 5;
const KEPT_CANDIDATES = 5;
const SETTLED = { needsReview: undefined, candidates: undefined, status: undefined, message: undefined };

/**
 * Čo sa dá zapísať bez návštevy ČSFD: odkazy do ostatných databáz, chýbajúci pár a pri
 * páre, ktorý patrí inému filmu, správny film na rozhodnutie.
 */
export function wikidataPatch(row: MovieRow, films: WikidataFilm[], rows: MovieRow[]): Partial<MovieRow> {
  const { film, patch } = crossCheck(row, films);
  const { csfd } = patch.crossIds;
  if (!film || !csfd || row.manual || row.needsReview) return patch;

  // Porovnáva sa iba s údajmi z databázy; názvy z Wikidata by návrh potvrdili ním samým.
  const checked = { ...row, crossIds: patch.crossIds };
  const title = film.titles.find((name) => isSameTitle(name, row.title)) ?? film.titles[0] ?? "Film bez názvu";
  const found = withDoubt(
    row,
    judgeFilm(wantedOf(checked), {
      url: csfdFilmUrl(csfd),
      title,
      altTitles: film.titles.filter((name) => name !== title),
      year: film.year ?? null,
      directors: film.directors,
      kind: "film"
    })
  );

  if (row.csfdLink) return isDisputed(checked) ? { ...patch, needsReview: true, candidates: [found] } : patch;

  const twin = pairedTwin(rows, row);
  if (twin && csfdIdFromUrl(twin.csfdLink) === csfd) return { ...patch, ...missingLinks(checked), ...twinPatch(twin) };
  if (twin || found.verdict !== "sure" || filmWithSameCsfd(rows, row, csfd)) return patch;
  return { ...patch, ...pairPatch(checked, found, false) };
}

/**
 * Film s iným názvom sa sám nezapíše: réžia a herci v databáze pochádzajú zvyčajne z TMDb,
 * takže pri zlom TMDb čísle by sedeli aj pri cudzom filme. Český názov, ktorý Wikidata
 * často nemá, potom rozhodne stránka na ČSFD.
 *
 * Pri hotovom páre sa nič nezapisuje samo, preto sa spochybní iba návrh proti páru,
 * ktorý sa volá ako náš film.
 */
function withDoubt(row: MovieRow, film: CsfdCandidate): CsfdCandidate {
  const names = [film.title, ...(film.altTitles ?? [])];
  if (film.verdict !== "sure" || names.some((name) => isSameTitle(name, row.title))) return film;
  if (row.csfdLink && !isSameTitle(csfdSlugTitle(row.csfdLink), row.title)) return film;
  const doubt: Evidence = { field: "id", state: "warn", text: "Zlé môže byť aj TMDb číslo" };
  return { ...film, verdict: "maybe", evidence: row.tmdbId ? [...film.evidence, doubt] : film.evidence };
}

/** Ten istý film je v databáze dvakrát a druhá kópia už pár má. */
function twinPatch({ csfdLink, csfdRating, orderNumber }: MovieRow): Partial<MovieRow> {
  const why: Evidence = { field: "id", state: "ok", text: `Rovnaký film ako #${orderNumber}` };
  return { ...SETTLED, csfdLink, csfdRating, evidence: [why] };
}

/** Odhad trvania: hľadanie sú zvyčajne dve stránky ČSFD, overenie páru jedna. */
export function estimateMs(jobs: Job[], delayMs: number): number {
  return jobs.reduce((sum, job) => sum + delayMs + (job.action === "check" ? 2000 : 5000), 0);
}

export async function matchRow(
  row: MovieRow,
  action: Job["action"],
  context: { rows: MovieRow[]; api: MatchApi; withRating: boolean; signal: AbortSignal }
): Promise<Outcome> {
  const { rows, api, withRating, signal } = context;
  const wanted = wantedOf(row);
  const currentId = csfdIdFromUrl(row.csfdLink);
  let pages = 0;
  let evidence: Evidence[] | undefined;

  const confirm = (film: CsfdCandidate): Outcome => ({
    result: "confirmed",
    pages,
    patch: {
      ...SETTLED,
      ...linksOf(row, film),
      // Odkaz z Wikidata je iba číslo, so stránkou poznáme aj názov v adrese.
      csfdLink: csfdSlugTitle(row.csfdLink) ? row.csfdLink : film.url,
      csfdRating: (withRating && film.rating) || row.csfdRating,
      evidence: film.evidence
    }
  });

  const open = async (url: string) => {
    const answer = await api.film(url, wanted, signal);
    pages += answer.pages;
    // Číslo z Wikidata už neplatí, hľadanie by tú istú stránku otváralo znova.
    if (!answer.film && csfdIdFromUrl(url) === wanted.csfdId) wanted.csfdId = undefined;
    return answer.film;
  };

  const twin = action === "find" ? pairedTwin(rows, row) : undefined;
  if (twin) return { result: "paired", pages, patch: twinPatch(twin) };

  // Pár, ktorému odporuje krížová kontrola, netreba otvárať — rovno ide na rad správny film.
  if (action === "check" && !isDisputed(row)) {
    const film = await open(row.csfdLink);
    if (film && (row.manual || isConvincing(film))) return confirm(film);
    if (row.manual) {
      const message = `Odkaz ${row.csfdLink} na ČSFD neexistuje.`;
      const patch = { ...SETTLED, csfdLink: "", csfdRating: "", manual: undefined, status: "error" as const, message };
      return { result: "missing", pages, patch };
    }
    evidence = film?.evidence ?? [{ field: "id", state: "bad", text: "Stránka na ČSFD už neexistuje" }];
  }

  // Film, ktorého číslo pozná Wikidata, netreba hľadať, stačí jeho stránka.
  const isKnown = action !== "search" && wanted.csfdId && wanted.csfdId !== currentId;
  const known = isKnown ? await open(csfdFilmUrl(wanted.csfdId!)) : null;
  let films = known ? [known] : [];
  if (!known) {
    const answer = await api.search(wanted, withRating, signal);
    pages += answer.pages;
    films = answer.candidates;
  }

  const isCurrent = (film: CsfdCandidate) => csfdIdFromUrl(film.url) === currentId;
  const candidates = films.slice(0, KEPT_CANDIDATES).map((film) => (isCurrent(film) ? film : withDoubt(row, film)));
  const best = candidates[0];
  if (best?.verdict === "sure") {
    if (isCurrent(best)) return confirm(best);
    const other = filmWithSameCsfd(rows, row, csfdIdFromUrl(best.url));
    if (other) {
      const text = `Tento odkaz už má #${other.orderNumber} ${other.title}`;
      candidates[0] = { ...best, verdict: "maybe", evidence: [...best.evidence, { field: "id", state: "warn", text }] };
    } else if (!row.csfdLink) {
      return { result: "paired", pages, patch: pairPatch(row, best, withRating) };
    }
  }

  if (!row.csfdLink && (!best || best.verdict === "no")) {
    return { result: "missing", pages, patch: { ...SETTLED, candidates, status: "not_found" } };
  }
  const patch = { ...SETTLED, needsReview: true, candidates, ...(evidence ? { evidence } : {}) };
  return { result: "review", pages, patch };
}

/** Odkazy do ostatných databáz, ak je to naozaj ten film, ktorý našla krížová kontrola. */
function linksOf(row: MovieRow, film: CsfdCandidate): Partial<MovieRow> {
  const csfd = row.crossIds?.csfd;
  const isSame = csfd ? csfd === csfdIdFromUrl(film.url) : film.verdict === "sure";
  return isSame ? missingLinks(row) : {};
}

/** Zápis vybraného filmu. */
export function pairPatch(row: MovieRow, film: CsfdCandidate, withRating: boolean): Partial<MovieRow> {
  return {
    ...SETTLED,
    ...linksOf(row, film),
    csfdLink: film.url,
    csfdRating: (withRating && film.rating) || "",
    evidence: film.evidence
  };
}

/** Pár netreba spochybňovať: totožnosť je potvrdená alebo proti nemu nič nehovorí. */
function isConvincing(film: CsfdCandidate): boolean {
  return film.verdict === "sure" || film.evidence.every((e) => e.state === "ok");
}

/** Čo filmu ešte chýba. Medzitým ho mohol rozhodnúť používateľ alebo mu pár doplnila Wikidata. */
function nextStep(action: Job["action"], row: MovieRow, withRating: boolean): Job["action"] | null {
  if (action === "search") return action;
  if (action === "check") return row.csfdLink ? action : null;
  if (!row.csfdLink) return row.manual ? null : action;
  return withRating && !row.csfdRating ? "check" : null;
}

export type RunnerDeps = {
  api: MatchApi;
  getRows(): MovieRow[];
  /** Zapíše zmeny naraz; kľúčom je localId. */
  patchRows(patches: Map<string, Partial<MovieRow>>): void;
  settings(): { delayMs: number; withRating: boolean };
  onProgress(progress: RunProgress | null): void;
  onFinish(summary: RunSummary): void;
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
};

export type Runner = ReturnType<typeof createRunner>;

export function createRunner(deps: RunnerDeps) {
  let queue: Job[] = [];
  let abort: AbortController | null = null;
  let progress: RunProgress | null = null;
  let nextVisitAt = 0;
  /** Wikidata nemusí odpovedať; v tomto behu sa už potom neskúša. */
  let wikidataDown = false;
  /** Filmy, ktorým v tomto behu doplnila pár Wikidata. */
  let filled = new Set<string>();

  const report = (change: Partial<RunProgress>) => {
    if (!progress) return;
    progress = { ...progress, ...change };
    progress.remainingMs = estimateMs(queue, deps.settings().delayMs);
    deps.onProgress(progress);
  };

  function begin(label: string, total: number): AbortSignal {
    abort = new AbortController();
    wikidataDown = false;
    filled = new Set();
    progress = { label, done: 0, total, activeId: null, waitingUntil: null, remainingMs: 0 };
    report({});
    return abort.signal;
  }

  function finish() {
    abort = null;
    progress = null;
    deps.onProgress(null);
  }

  const needsWikidata = (row: MovieRow | undefined): row is MovieRow =>
    Boolean(row && !row.crossIds && Object.values(idsOf(row)).some(Boolean));

  async function askWikidata(rows: MovieRow[], signal: AbortSignal) {
    if (!rows.length || wikidataDown) return;
    try {
      const ids = rows.map(idsOf);
      const list = (site: keyof WikidataIds) => ids.map((item) => item[site]).filter(Boolean);
      const films = await deps.api.wikidata({ tmdb: list("tmdb"), imdb: list("imdb"), csfd: list("csfd") }, signal);
      applyWikidata(new Set(rows.map((row) => row.localId)), films);
    } catch (error) {
      if (signal.aborted || (error instanceof ApiError && error.denied)) throw error;
      wikidataDown = true;
    }
  }

  function applyWikidata(asked: Set<string>, films: WikidataFilm[]) {
    let rows = deps.getRows(); // používateľ mohol medzitým niečo zmeniť
    const patches = new Map<string, Partial<MovieRow>>();
    for (const row of rows.filter(({ localId }) => asked.has(localId))) {
      const patch = wikidataPatch(row, films, rows);
      patches.set(row.localId, patch);
      if (!patch.csfdLink) continue;
      filled.add(row.localId);
      // Ďalší film v dávke musí vedieť, že tento odkaz je už obsadený.
      rows = rows.map((item) => (item === row ? { ...row, ...patch } : item));
    }
    deps.patchRows(patches);
  }

  async function run(label: string) {
    const signal = begin(label, queue.length);
    const summary: RunSummary = { end: "done", paired: 0, confirmed: 0, review: 0, missing: 0, failed: 0 };
    let waits = 0;
    let failures = 0;

    while (queue.length && !signal.aborted) {
      const job = queue[0];
      const byId = new Map(deps.getRows().map((row) => [row.localId, row]));
      report({ activeId: job.id });

      try {
        if (needsWikidata(byId.get(job.id))) {
          const batch = queue.map((item) => byId.get(item.id)).filter(needsWikidata);
          const before = filled.size;
          await askWikidata(batch.slice(0, WIKIDATA_BATCH), signal);
          summary.paired += filled.size - before;
        }
        const rows = deps.getRows();
        const row = rows.find((item) => item.localId === job.id);
        const { withRating, delayMs } = deps.settings();
        const action = row && nextStep(job.action, row, withRating);
        if (row && action) {
          await deps.sleep(Math.max(0, nextVisitAt - deps.now()), signal);
          const outcome = await matchRow(row, action, { rows, api: deps.api, withRating, signal });
          if (outcome.pages > 0) nextVisitAt = deps.now() + delayMs;
          if (deps.getRows().find((item) => item.localId === job.id) === row) {
            deps.patchRows(new Map([[job.id, outcome.patch]]));
            // Pár z Wikidata je už započítaný; tu sa iba dočítalo hodnotenie.
            const counted = filled.has(job.id);
            if (counted && outcome.result !== "confirmed") summary.paired -= 1;
            if (!counted || outcome.result !== "confirmed") summary[outcome.result] += 1;
          }
        }
        waits = 0;
        failures = 0;
      } catch (error) {
        if (signal.aborted) break;
        summary.lastError = error instanceof Error ? error.message : "Neznáma chyba.";
        nextVisitAt = deps.now() + deps.settings().delayMs;

        if (error instanceof ApiError && error.denied) {
          summary.end = "denied";
          break;
        }
        if (error instanceof ApiError && error.retryAfterMs) {
          waits += 1;
          if (waits > MAX_WAITS) {
            summary.end = "busy";
            break;
          }
          report({ waitingUntil: deps.now() + error.retryAfterMs });
          await deps.sleep(error.retryAfterMs, signal).catch(() => undefined);
          report({ waitingUntil: null });
          continue; // ten istý film znova
        }
        summary.failed += 1;
        deps.patchRows(new Map([[job.id, { status: "error", message: summary.lastError }]]));
        failures += 1;
        if (failures >= MAX_FAILURES) {
          summary.end = "failing";
          break;
        }
      }
      queue = queue.filter((item) => item !== job);
      report({ done: progress!.done + 1 });
    }

    if (signal.aborted) summary.end = "stopped";
    queue = [];
    finish();
    deps.onFinish(summary);
  }

  /** Práve rozrobený film a tie, ktoré čakajú. */
  function splitQueue(): [Job[], Job[]] {
    const started = progress?.activeId ? 1 : 0;
    return [queue.slice(0, started), queue.slice(started)];
  }

  /** Zaradí filmy do radu. Ak už párovanie beží, idú hneď po práve rozrobenom. */
  function add(jobs: Job[], label: string) {
    if (!progress) {
      queue = jobs;
      if (queue.length) void run(label);
      return;
    }
    const ids = new Set(jobs.map((job) => job.id));
    const [current, waiting] = splitQueue();
    queue = [...current, ...jobs, ...waiting.filter((job) => !ids.has(job.id))];
    report({ total: progress.done + queue.length, ...(jobs.length > 1 ? { label } : {}) });
  }

  return {
    add,

    /** Vyradí čakajúce filmy, o ktorých už rozhodol používateľ. */
    drop(ids: Set<string>) {
      if (!progress) return;
      const [current, waiting] = splitQueue();
      queue = [...current, ...waiting.filter((job) => !ids.has(job.id))];
      report({ total: progress.done + queue.length });
    },

    /** Krížová kontrola všetkých filmov, ktoré ju ešte nemajú. ČSFD sa pritom nenavštívi. */
    async lookup(): Promise<{ finished: boolean; available: boolean }> {
      const rows = deps.getRows().filter(needsWikidata);
      if (!rows.length || progress) return { finished: !progress, available: true };
      const signal = begin("Krížová kontrola", rows.length);
      try {
        for (let from = 0; from < rows.length && !wikidataDown && !signal.aborted; from += WIKIDATA_BATCH) {
          await askWikidata(rows.slice(from, from + WIKIDATA_BATCH), signal);
          report({ done: Math.min(rows.length, from + WIKIDATA_BATCH) });
        }
      } catch {
        wikidataDown = true;
      }
      const result = { finished: !signal.aborted, available: !wikidataDown };
      const waiting = signal.aborted ? [] : queue; // čo používateľ medzitým pridal
      finish();
      add(waiting, "Párovanie");
      return result;
    },

    stop() {
      abort?.abort();
    }
  };
}
