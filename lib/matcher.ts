import { conflictsOf } from "./crosscheck.ts";
import { csfdIdFromUrl, isValidCsfdFilmUrl, normalizeCsfdUrl } from "./csfd-url.ts";
import type { SourceScope } from "./formats.ts";
import { mergeRows, normalizeRating, type ImportedFile } from "./import.ts";
import {
  createRunner,
  estimateMs,
  pairPatch,
  type Job,
  type MatchApi,
  type RunProgress,
  type RunSummary
} from "./match-run.ts";
import { films, plural } from "./plural.ts";
import { planCheck, rowsToFill } from "./rows.ts";
import { imdbIdFrom, rtIdFrom } from "./sites.ts";
import type { CsfdCandidate, MovieRow } from "./types.ts";

/*
 * Celý stav párovača mimo Reactu: zoznam filmov, beh párovania a rozhodnutia
 * používateľa. Každé rozhodnutie sa dá vrátiť.
 */

export type Source = { label: string; scope: SourceScope };

export type MatcherState = {
  rows: MovieRow[];
  /** Čo je nahraté; null = zatiaľ nič. */
  source: Source | null;
  progress: RunProgress | null;
};

export type Notice = {
  text: string;
  error?: boolean;
  action?: { label: string; run: () => void };
  /** Kam sa pozrieť ďalej. */
  goTo?: "decide" | "settings";
};

export type CheckOffer = {
  /** ČSFD páry, ktoré potvrdila Wikidata. */
  confirmed: number;
  /** Doplnené odkazy. */
  filled: { csfd: number; imdb: number; rt: number };
  /** Zlé ČSFD páry, ku ktorým je správny film pripravený na rozhodnutie. */
  wrong: number;
  /** Filmy s iným rozporom medzi databázami. */
  conflicts: number;
  suspicious: { count: number; ms: number };
  all: { count: number; ms: number };
  wikidataAvailable: boolean;
};

export type MatcherDeps = {
  api: MatchApi;
  settings(): { delayMs: number; withRating: boolean };
  notify(notice: Notice): void;
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
};

const CLEAR_PAIR = { csfdLink: "", csfdRating: "", evidence: undefined };
const DECIDED = { needsReview: undefined, candidates: undefined, status: undefined, message: undefined };

export type Matcher = ReturnType<typeof createMatcher>;

export function createMatcher(deps: MatcherDeps) {
  let state: MatcherState = { rows: [], source: null, progress: null };
  const listeners = new Set<() => void>();
  let undoLast: (() => void) | null = null;
  /** Doplnenie hodnotenia po výbere filmu sa ohlasovať nemusí. */
  let announce = false;

  function set(change: Partial<MatcherState>) {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function patchRows(patches: Map<string, Partial<MovieRow>>) {
    set({ rows: state.rows.map((row) => (patches.has(row.localId) ? { ...row, ...patches.get(row.localId) } : row)) });
  }

  const runner = createRunner({
    api: deps.api,
    getRows: () => state.rows,
    patchRows,
    settings: deps.settings,
    onProgress: (progress) => set({ progress }),
    onFinish: (summary) => {
      if (announce || !["done", "stopped"].includes(summary.end)) deps.notify(describeRun(summary));
      announce = false;
    },
    now: deps.now,
    sleep: deps.sleep
  });

  function run(jobs: Job[], label: string) {
    announce = true;
    runner.add(jobs, label);
  }

  /** Rozhodnutie používateľa nad jedným alebo viacerými filmami. */
  function decide(rows: MovieRow[], change: (row: MovieRow) => Partial<MovieRow>, text: string) {
    const ids = new Set(rows.map((row) => row.localId));
    const before = new Map(state.rows.filter((row) => ids.has(row.localId)).map((row) => [row.localId, row]));
    if (!before.size) return;
    const patches = new Map([...before].map(([id, row]) => [id, change(row)]));
    // Kto rozhodol o páre, nepotrebuje jeho kontrolu, ktorá ešte len čaká.
    runner.drop(new Set([...patches].filter(([, patch]) => "manual" in patch || "csfdLink" in patch).map(([id]) => id)));
    patchRows(patches);

    const undo = () => {
      if (undoLast !== undo) return;
      undoLast = null;
      runner.drop(ids);
      set({ rows: state.rows.map((row) => before.get(row.localId) ?? row) });
      deps.notify({ text: "Vrátené späť." });
    };
    undoLast = undo;
    deps.notify({ text, action: { label: "Vrátiť", run: undo } });
  }

  /** Vybraným filmom, ktorým ho hľadanie neukázalo, dočíta hodnotenie. */
  function loadRatings(rows: MovieRow[]) {
    if (!deps.settings().withRating) return;
    const jobs = rows.map((row): Job => ({ id: row.localId, action: "check" }));
    if (jobs.length) runner.add(jobs, "Načítavam hodnotenie");
  }

  /** Nahradí celý zoznam (alebo ho vyprázdni) a zastaví, čo práve beží. */
  function replace(rows: MovieRow[], source: Source | null) {
    announce = false;
    undoLast = null;
    runner.stop();
    set({ rows, source });
  }

  /** Doterajší pár je správny. */
  function keep(row: MovieRow) {
    decide([row], () => ({ ...DECIDED, manual: true }), `${row.title}: pár zostáva`);
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    load: (file: ImportedFile) => replace(file.rows, { label: file.label, scope: file.scope }),
    clear: () => replace([], null),

    /** Pridá filmy k rozrobenej práci. */
    append(file: ImportedFile) {
      const label = file.scope === "full" ? file.label : (state.source?.label ?? file.label);
      const scope = file.scope === "full" || state.source?.scope === "full" ? "full" : "partial";
      set({ rows: mergeRows(state.rows, file.rows), source: { label, scope } });
    },

    // ── Beh ─────────────────────────────────────────────────────────

    /** Nájde páry filmom, ktoré ich nemajú; existujúce páry nemení. */
    fill() {
      const jobs = rowsToFill(state.rows, deps.settings().withRating).map(
        (row): Job => ({ id: row.localId, action: row.csfdLink ? "check" : "find" })
      );
      if (jobs.length) run(jobs, "Dopárovanie");
    },

    /** Porovná odkazy medzi databázami a povie, koľko párov treba ešte pozrieť na ČSFD. */
    async crossCheck(): Promise<CheckOffer | null> {
      const count = (key: "csfdLink" | "imdbId" | "rtId" | "needsReview") => state.rows.filter((row) => row[key]).length;
      const totals = () => ({ csfd: count("csfdLink"), imdb: count("imdbId"), rt: count("rtId"), wrong: count("needsReview") });
      const before = totals();
      const { finished, available } = await runner.lookup();
      if (!finished) return null;
      const after = totals();
      const plan = planCheck(state.rows);
      const evidence = [{ field: "id" as const, state: "ok" as const, text: "Potvrdzuje Wikidata" }];
      patchRows(new Map(plan.confirmed.map((row) => [row.localId, { evidence }])));
      const offer = (count: number) => {
        const jobs = Array.from({ length: count }, (): Job => ({ id: "", action: "check" }));
        return { count, ms: estimateMs(jobs, deps.settings().delayMs) };
      };
      return {
        confirmed: plan.confirmed.length,
        filled: { csfd: after.csfd - before.csfd, imdb: after.imdb - before.imdb, rt: after.rt - before.rt },
        wrong: after.wrong - before.wrong,
        conflicts: state.rows.filter((row) => !row.needsReview && conflictsOf(row).length).length,
        suspicious: offer(plan.suspicious.length),
        all: offer(plan.suspicious.length + plan.unverified.length),
        wikidataAvailable: available
      };
    },

    /** Overí páry na ČSFD, podozrivé prvé. */
    check(onlySuspicious: boolean) {
      const plan = planCheck(state.rows);
      const rows = onlySuspicious ? plan.suspicious : [...plan.suspicious, ...plan.unverified];
      run(rows.map((row) => ({ id: row.localId, action: "check" })), "Kontrola párov");
    },

    /** Jeden film: overí pár, alebo ho nájde. */
    verify(row: MovieRow) {
      const find = row.manual ? "search" : "find"; // „nie je na ČSFD“ si používateľ práve rozmyslel
      run([{ id: row.localId, action: row.csfdLink ? "check" : find }], row.title);
    },

    searchAgain(row: MovieRow) {
      run([{ id: row.localId, action: "search" }], row.title);
    },

    stop: () => runner.stop(),

    // ── Rozhodnutia ─────────────────────────────────────────────────

    pick(row: MovieRow, film: CsfdCandidate) {
      const { withRating } = deps.settings();
      const name = `${film.title}${film.year ? ` (${film.year})` : ""}`;
      decide([row], () => ({ ...pairPatch(row, film, withRating), manual: true }), `${row.title} → ${name}`);
      if (!film.rating) loadRatings([row]);
    },

    keep,

    /** Film na ČSFD nie je; prípadný zlý pár sa odstráni. */
    dismiss(row: MovieRow) {
      decide([row], () => ({ ...DECIDED, ...CLEAR_PAIR, manual: true }), `${row.title}: bez ČSFD`);
    },

    /** Zahodí zmenu a vráti pár z nahratého súboru. */
    revert(row: MovieRow) {
      const { csfdLink, csfdRating } = row.source ?? CLEAR_PAIR;
      decide([row], () => ({ ...DECIDED, ...CLEAR_PAIR, csfdLink, csfdRating, manual: undefined }), `${row.title}: pôvodný pár`);
    },

    /** Odkaz vložený používateľom; databázu spozná podľa adresy. Vráti false, ak to nie je film. */
    setLink(row: MovieRow, url: string): boolean {
      const imdbId = imdbIdFrom(url);
      const rtId = rtIdFrom(url);
      if (imdbId || rtId) {
        decide([row], () => (imdbId ? { imdbId } : { rtId }), `${row.title}: ${imdbId ? "IMDb" : "Rotten Tomatoes"} odkaz`);
        return true;
      }
      if (!isValidCsfdFilmUrl(url)) return false;
      const csfdLink = normalizeCsfdUrl(url.trim());
      if (csfdIdFromUrl(csfdLink) === csfdIdFromUrl(row.csfdLink)) {
        keep(row);
        return true;
      }
      decide([row], () => ({ ...DECIDED, ...CLEAR_PAIR, csfdLink, manual: true }), `${row.title}: vložený odkaz`);
      runner.add([{ id: row.localId, action: "check" }], "Overujem odkaz");
      return true;
    },

    /** Nahradí IMDb číslo tým, ktoré k filmu uvádza Wikidata. */
    fixImdb(row: MovieRow) {
      decide([row], () => ({ imdbId: row.crossIds?.imdb }), `${row.title}: opravený IMDb odkaz`);
    },

    setRating(row: MovieRow, value: string) {
      const csfdRating = normalizeRating(value);
      if (csfdRating === row.csfdRating) return;
      decide([row], () => ({ csfdRating }), `${row.title}: hodnotenie ${csfdRating || "zmazané"}`);
    },

    /**
     * Naraz prijme všetky návrhy s potvrdenou totožnosťou. Návrh z Wikidata sa pri čítaní
     * hodnotenia ešte porovná so stránkou ČSFD, preto sa nepovažuje za určený ručne.
     */
    acceptSuggestions() {
      const rows = sureSuggestions(state.rows);
      const { withRating } = deps.settings();
      decide(
        rows,
        (row) => {
          const [film] = row.candidates!;
          return { ...pairPatch(row, film, withRating), ...(film.fromPage ? { manual: true } : {}) };
        },
        `Použité návrhy: ${films(rows.length)}`
      );
      loadRatings(rows.filter((row) => !row.candidates![0].rating));
    },

    undo: () => undoLast?.()
  };
}

/** Čakajúce návrhy, pri ktorých réžia či iné údaje potvrdili ten istý film. */
export function sureSuggestions(rows: MovieRow[]): MovieRow[] {
  return rows.filter((row) => row.needsReview && row.candidates?.[0]?.verdict === "sure");
}

function describeRun(run: RunSummary): Notice {
  const parts = [
    run.paired && plural(run.paired, "spárovaný", "spárované", "spárovaných"),
    run.confirmed && plural(run.confirmed, "potvrdený", "potvrdené", "potvrdených"),
    run.review && `${run.review} na rozhodnutie`,
    run.missing && plural(run.missing, "sa nenašiel", "sa nenašli", "sa nenašlo"),
    run.failed && plural(run.failed, "chyba", "chyby", "chýb")
  ].filter(Boolean);
  const result = parts.join(", ");
  const goTo = run.review ? ("decide" as const) : undefined;

  switch (run.end) {
    case "done":
      return { text: `Hotovo: ${result || "nič nové"}.`, goTo };
    case "stopped":
      return { text: `Zastavené${result ? `: ${result}` : ""}. Hotové zostalo uložené.`, goTo };
    case "busy":
      return { text: "ČSFD dlhšie odmieta požiadavky, preto párovanie skončilo. Skús pokračovať neskôr.", error: true, goTo };
    case "denied":
      return { text: run.lastError ?? "Server odmietol prístup.", error: true, goTo: "settings" };
    case "failing":
      return { text: `Zastavené po opakovaných chybách: ${run.lastError}`, error: true, goTo };
  }
}
