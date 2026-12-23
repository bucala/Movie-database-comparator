import { checkSites, crossCheckPatch, idsOf } from "./crosscheck.ts";
import { csfdIdFromUrl } from "./csfd-url.ts";
import { filmWithSameCsfd, pairedTwin, wantedOf } from "./rows.ts";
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
 * Beh párovania. Filmy idú prísne po jednom a po každej návšteve ČSFD nasleduje
 * pauza; keď ČSFD nestíha, beh počká a skúsi ten istý film znova.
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
      csfdRating: (withRating && film.rating) || row.csfdRating,
      evidence: film.evidence
    }
  });

  if (action === "find") {
    const twin = pairedTwin(rows, row);
    if (twin) {
      const { csfdLink, csfdRating } = twin;
      const why: Evidence = { field: "id", state: "ok", text: `Rovnaký film ako #${twin.orderNumber}` };
      return { result: "paired", pages, patch: { ...SETTLED, csfdLink, csfdRating, evidence: [why] } };
    }
  }

  // Pár, ktorému odporuje krížová kontrola, netreba otvárať — rovno sa hľadá správny.
  const disputed = checkSites(row).some((check) => check.site === "csfd" && check.state === "bad");
  if (action === "check" && !disputed) {
    const answer = await api.film(row.csfdLink, wanted, signal);
    pages += answer.pages;
    if (answer.film && (row.manual || isConvincing(answer.film))) return confirm(answer.film);
    if (row.manual) {
      const message = `Odkaz ${row.csfdLink} na ČSFD neexistuje.`;
      const patch = { ...SETTLED, csfdLink: "", csfdRating: "", manual: undefined, status: "error" as const, message };
      return { result: "missing", pages, patch };
    }
    evidence = answer.film?.evidence ?? [{ field: "id", state: "bad", text: "Stránka na ČSFD už neexistuje" }];
  }

  const found = await api.search(wanted, withRating, signal);
  pages += found.pages;
  const candidates = found.candidates.slice(0, KEPT_CANDIDATES);
  const best = candidates[0];
  if (best && found.verdict === "sure") {
    const bestId = csfdIdFromUrl(best.url);
    if (bestId === currentId) return confirm(best);
    const other = filmWithSameCsfd(rows, row, bestId);
    if (other) {
      const text = `Tento odkaz už má #${other.orderNumber} ${other.title}`;
      candidates[0] = { ...best, verdict: "maybe", evidence: [...best.evidence, { field: "id", state: "warn", text }] };
    } else if (!row.csfdLink) {
      return { result: "paired", pages, patch: { ...pairPatch(best, withRating) } };
    }
  }

  if (!row.csfdLink && (!best || found.verdict === "no")) {
    return { result: "missing", pages, patch: { ...SETTLED, candidates, status: "not_found" } };
  }
  const patch = { ...SETTLED, needsReview: true, candidates, ...(evidence ? { evidence } : {}) };
  return { result: "review", pages, patch };
}

/** Zápis vybraného filmu do riadku. */
export function pairPatch(film: CsfdCandidate, withRating: boolean): Partial<MovieRow> {
  return {
    ...SETTLED,
    csfdLink: film.url,
    csfdRating: (withRating && film.rating) || "",
    evidence: film.evidence
  };
}

/** Pár netreba spochybňovať: totožnosť je potvrdená alebo proti nemu nič nehovorí. */
function isConvincing(film: CsfdCandidate): boolean {
  return film.verdict === "sure" || film.evidence.every((e) => e.state === "ok");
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

  const report = (change: Partial<RunProgress>) => {
    if (!progress) return;
    progress = { ...progress, ...change };
    progress.remainingMs = estimateMs(queue, deps.settings().delayMs);
    deps.onProgress(progress);
  };

  function begin(label: string, total: number): AbortSignal {
    abort = new AbortController();
    wikidataDown = false;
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
      deps.patchRows(new Map(rows.map((row) => [row.localId, crossCheckPatch(row, films)])));
    } catch (error) {
      if (signal.aborted || (error instanceof ApiError && error.denied)) throw error;
      wikidataDown = true;
    }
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
          await askWikidata(batch.slice(0, WIKIDATA_BATCH), signal);
        }
        const rows = deps.getRows();
        const row = rows.find((item) => item.localId === job.id);
        // Film mohol medzitým rozhodnúť používateľ.
        if (row && (job.action === "search" || Boolean(row.csfdLink) === (job.action === "check"))) {
          await deps.sleep(Math.max(0, nextVisitAt - deps.now()), signal);
          const { withRating, delayMs } = deps.settings();
          const outcome = await matchRow(row, job.action, { rows, api: deps.api, withRating, signal });
          if (outcome.pages > 0) nextVisitAt = deps.now() + delayMs;
          if (deps.getRows().find((item) => item.localId === job.id) === row) {
            deps.patchRows(new Map([[job.id, outcome.patch]]));
            summary[outcome.result] += 1;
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

  /** Zaradí filmy do radu. Ak už párovanie beží, idú hneď po práve rozrobenom. */
  function add(jobs: Job[], label: string) {
    if (!progress) {
      queue = jobs;
      if (queue.length) void run(label);
      return;
    }
    const ids = new Set(jobs.map((job) => job.id));
    const current = queue.find((job) => job.id === progress?.activeId);
    const waiting = queue.filter((job) => job !== current && !ids.has(job.id));
    queue = [...(current ? [current] : []), ...jobs.filter((job) => job.id !== current?.id), ...waiting];
    report({ total: progress.done + queue.length, ...(jobs.length > 1 ? { label } : {}) });
  }

  return {
    add,

    /** Vyradí čakajúce filmy, napríklad keď používateľ svoje rozhodnutie vrátil. */
    drop(ids: Set<string>) {
      if (!progress) return;
      queue = queue.filter((job) => job.id === progress?.activeId || !ids.has(job.id));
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
