import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importText } from "../lib/import.ts";
import { ApiError, createRunner, type Job, type MatchApi, type RunProgress, type RunSummary } from "../lib/match-run.ts";
import { planCheck, rowsToFill } from "../lib/rows.ts";
import type { CsfdCandidate, CsfdSearchResponse, MovieRow, WikidataFilm } from "../lib/types.ts";

const link = (id: number, slug = "film") => `https://www.csfd.cz/film/${id}-${slug}/`;

function film(id: number, change: Partial<CsfdCandidate> = {}): CsfdCandidate {
  const verdict = change.verdict ?? "sure";
  return {
    url: link(id),
    title: `Film ${id}`,
    year: "2015",
    kind: "film",
    score: 90,
    rating: "80%",
    verdict,
    evidence: [{ field: "director", state: verdict === "sure" ? "ok" : "bad", text: "Réžia" }],
    ...change
  };
}

const inWikidata = (tmdb: string, csfd: string, change: Partial<WikidataFilm> = {}): WikidataFilm => ({
  ids: { tmdb: [tmdb], csfd: [csfd], imdb: [], rt: [] },
  titles: [],
  directors: [],
  ...change
});

const nothing: CsfdSearchResponse = { verdict: "no", candidates: [], pages: 1 };
const found = (...candidates: CsfdCandidate[]): CsfdSearchResponse => ({
  verdict: candidates[0].verdict,
  candidates,
  pages: 2
});

/** Beh nad vymysleným serverom a hodinami, ktoré posúva iba čakanie. */
function setup(movies: object[], api: Partial<MatchApi>, delayMs = 3000) {
  let rows = importText(JSON.stringify({ version: 2, movies })).rows;
  let clock = 1_000_000;
  const calls: { what: string; at: number }[] = [];
  const progress: (RunProgress | null)[] = [];
  let finished: (summary: RunSummary) => void = () => {};

  const log = <A extends unknown[], R>(what: string, fn: ((...args: A) => Promise<R>) | undefined, fallback: R) =>
    async (...args: A): Promise<R> => {
      calls.push({ what: `${what} ${typeof args[0] === "string" ? args[0] : ((args[0] as { title?: string }).title ?? "")}`.trim(), at: clock });
      return fn ? fn(...args) : fallback;
    };

  const runner = createRunner({
    api: {
      wikidata: log("wikidata", api.wikidata, []),
      search: log("search", api.search, nothing),
      film: log("film", api.film, { film: null, pages: 1 })
    },
    getRows: () => rows,
    patchRows: (patches) => {
      rows = rows.map((row) => (patches.has(row.localId) ? { ...row, ...patches.get(row.localId) } : row));
    },
    settings: () => ({ delayMs, withRating: true }),
    onProgress: (state) => progress.push(state),
    onFinish: (summary) => finished(summary),
    now: () => clock,
    sleep: async (ms, signal) => {
      if (signal.aborted) throw new Error("zastavené");
      clock += ms;
    }
  });

  return {
    runner,
    calls,
    progress,
    row: (title: string) => rows.find((row) => row.title === title) as MovieRow,
    rows: () => rows,
    edit: (title: string, change: Partial<MovieRow>) => {
      rows = rows.map((row) => (row.title === title ? { ...row, ...change } : row));
    },
    start: (jobs: Job[]) =>
      new Promise<RunSummary>((resolve) => {
        finished = resolve;
        runner.add(jobs, "Test");
      }),
    fill: () => rowsToFill(rows, true).map((row): Job => ({ id: row.localId, action: row.csfdLink ? "check" : "find" }))
  };
}

const movie = (num: number, title: string, more: object = {}) => ({ id: num, num, title, year: 2015, ...more });

describe("dopárovanie", () => {
  it("zapíše istý pár, nejasný nechá na rozhodnutie a nenájdený označí", async () => {
    const test = setup([movie(1, "Istý"), movie(2, "Nejasný"), movie(3, "Neznámy")], {
      search: async ({ title }) =>
        title === "Istý" ? found(film(10)) : title === "Nejasný" ? found(film(20, { verdict: "maybe" }), film(21, { verdict: "maybe" })) : nothing
    });
    const summary = await test.start(test.fill());

    assert.equal(test.row("Istý").csfdLink, link(10));
    assert.equal(test.row("Istý").csfdRating, "80%");
    assert.ok(test.row("Istý").evidence);

    assert.equal(test.row("Nejasný").csfdLink, "", "nejasný pár sa nesmie zapísať");
    assert.equal(test.row("Nejasný").needsReview, true);
    assert.equal(test.row("Nejasný").candidates?.length, 2);

    assert.equal(test.row("Neznámy").status, "not_found");
    assert.deepEqual([summary.end, summary.paired, summary.review, summary.missing], ["done", 1, 1, 1]);
  });

  it("existujúcich párov sa nedotkne", async () => {
    const test = setup([movie(1, "Hotový", { _csfdUrl: link(5), _pctCsfd: 70 }), movie(2, "Bez páru")], {
      search: async () => found(film(10))
    });
    await test.start(test.fill());
    assert.equal(test.row("Hotový").csfdLink, link(5));
    assert.deepEqual(test.calls.map((call) => call.what), ["search Bez páru"]);
  });

  it("kópii filmu doplní pár z druhej kópie bez návštevy ČSFD", async () => {
    const test = setup(
      [movie(1, "Matrix", { tmdbId: 603, _csfdUrl: link(9499), _pctCsfd: 90 }), movie(2, "Matrix", { tmdbId: 603 })],
      {}
    );
    await test.start(test.fill());
    assert.equal(test.rows()[1].csfdLink, link(9499));
    assert.equal(test.rows()[1].csfdRating, "90%");
    assert.ok(test.calls.every((call) => call.what === "wikidata"));
  });

  it("odkaz, ktorý už má iný film, sám nezapíše", async () => {
    const test = setup(
      [movie(1, "Záskok", { tmdbId: 1, _csfdUrl: link(7), _pctCsfd: 50 }), movie(2, "Záskok", { tmdbId: 2, year: 1997 })],
      { search: async () => found(film(7)) }
    );
    await test.start(test.fill());
    const row = test.rows()[1];
    assert.equal(row.csfdLink, "");
    assert.equal(row.needsReview, true);
    assert.match(row.candidates![0].evidence.at(-1)!.text, /už má #1/);
  });

  it("Wikidata sa pýta raz na všetky filmy a jej ČSFD číslo pošle do hľadania", async () => {
    const wanted: (string | undefined)[] = [];
    const test = setup([movie(1, "A", { tmdbId: 11 }), movie(2, "B", { tmdbId: 12 })], {
      wikidata: async () => [inWikidata("11", "500", { titles: ["A original"], directors: ["Jana Nová"] })],
      search: async (film_) => {
        wanted.push(film_.csfdId);
        return nothing;
      }
    });
    await test.start(test.fill());
    assert.equal(test.calls.filter((call) => call.what === "wikidata").length, 1);
    assert.deepEqual(wanted, ["500", undefined]);
    assert.deepEqual(test.row("A").directors, ["Jana Nová"]);
    assert.deepEqual(test.row("B").crossIds, {}, "neznámy film sa druhý raz nepýta");
  });

  it("bez Wikidata pokračuje ďalej", async () => {
    const test = setup([movie(1, "A", { tmdbId: 11 }), movie(2, "B", { tmdbId: 12 })], {
      wikidata: async () => {
        throw new ApiError("Wikidata vrátila HTTP 502.");
      },
      search: async () => found(film(10))
    });
    const summary = await test.start(test.fill());
    assert.equal(test.calls.filter((call) => call.what === "wikidata").length, 1);
    assert.equal(summary.end, "done");
    assert.equal(test.row("A").crossIds, undefined, "nabudúce sa opýta znova");
  });
});

describe("kontrola párov", () => {
  const check = (test: ReturnType<typeof setup>, title: string) =>
    test.start([{ id: test.row(title).localId, action: "check" }]);

  it("lepší film iba navrhne, starý pár zostane", async () => {
    const test = setup([movie(697, "Ex Machina", { _csfdUrl: link(372802, "poslove"), _pctCsfd: 48 })], {
      film: async () => ({ film: film(372802, { verdict: "no" }), pages: 1 }),
      search: async () => found(film(342222, { rating: "77%" }))
    });
    const summary = await check(test, "Ex Machina");
    const row = test.row("Ex Machina");
    assert.equal(row.csfdLink, link(372802, "poslove"));
    assert.equal(row.csfdRating, "48%");
    assert.equal(row.needsReview, true);
    assert.equal(row.candidates![0].url, link(342222));
    assert.equal(row.evidence![0].state, "bad", "vidno, čo na starom páre nesedí");
    assert.equal(summary.review, 1);
  });

  it("dobrý pár potvrdí jednou stránkou a obnoví hodnotenie", async () => {
    const test = setup([movie(1, "Matrix", { _csfdUrl: link(9499), _pctCsfd: 90 })], {
      film: async () => ({ film: film(9499, { rating: "91%" }), pages: 1 })
    });
    await check(test, "Matrix");
    assert.equal(test.row("Matrix").csfdRating, "91%");
    assert.equal(test.row("Matrix").needsReview, undefined);
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata", `film ${link(9499)}`]);
  });

  it("staré hodnotenie nezmaže, keď ho ČSFD neukáže", async () => {
    const test = setup([movie(1, "Matrix", { _csfdUrl: link(9499), _pctCsfd: 90 })], {
      film: async () => ({ film: film(9499, { rating: undefined }), pages: 1 })
    });
    await check(test, "Matrix");
    assert.equal(test.row("Matrix").csfdRating, "90%");
  });

  it("pár určený používateľom nespochybní, iba doplní hodnotenie", async () => {
    const test = setup([movie(1, "Matrix", { _csfdUrl: link(9499) })], {
      film: async () => ({ film: film(9499, { verdict: "no", rating: "66%" }), pages: 1 })
    });
    test.edit("Matrix", { manual: true });
    await check(test, "Matrix");
    assert.equal(test.row("Matrix").csfdRating, "66%");
    assert.equal(test.row("Matrix").needsReview, undefined);
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata", `film ${link(9499)}`]);
  });

  it("vložený odkaz na neexistujúcu stránku odstráni a povie to", async () => {
    const test = setup([movie(1, "Matrix")], {});
    test.edit("Matrix", { manual: true, csfdLink: link(1) });
    await check(test, "Matrix");
    assert.equal(test.row("Matrix").csfdLink, "");
    assert.equal(test.row("Matrix").manual, undefined);
    assert.match(test.row("Matrix").message!, /neexistuje/);
  });

  it("páry rozdelí podľa Wikidata a podozrivosti", async () => {
    const test = setup(
      [
        movie(1, "Matrix", { tmdbId: 603, _csfdUrl: link(9499, "matrix"), _pctCsfd: 90 }),
        movie(2, "Ex Machina", { tmdbId: 264660, _csfdUrl: link(372802, "poslove"), _pctCsfd: 48 }),
        movie(3, "Skokan", { _csfdUrl: link(3, "uplne-iny-film"), _pctCsfd: 60 }),
        movie(4, "Duna", { _csfdUrl: link(4, "duna"), _pctCsfd: 80 })
      ],
      {
        wikidata: async () => [inWikidata("603", "9499"), inWikidata("264660", "342222")]
      }
    );
    assert.deepEqual(await test.runner.lookup(), { finished: true, available: true });
    const plan = planCheck(test.rows());
    assert.deepEqual(plan.confirmed.map((row) => row.title), ["Matrix"]);
    assert.deepEqual(plan.suspicious.map((row) => row.title), ["Ex Machina", "Skokan"]);
    assert.deepEqual(plan.unverified.map((row) => row.title), ["Duna"]);
    assert.equal(test.progress.at(-1), null);
  });
});

describe("ohľad na ČSFD", () => {
  it("medzi filmami dodrží pauzu; film z pamäte pauzu nepotrebuje", async () => {
    let pages = 2;
    const test = setup([movie(1, "A"), movie(2, "B"), movie(3, "C")], {
      search: async () => {
        const answer = { ...found(film(Math.random() * 1e6 | 0)), pages };
        pages = 0;
        return answer;
      }
    });
    await test.start(test.fill());
    const [a, b, c] = test.calls.map((call) => call.at);
    assert.equal(b - a, 3000);
    assert.equal(c - b, 0);
  });

  it("pri preťažení počká a skúsi ten istý film znova", async () => {
    let attempts = 0;
    const test = setup([movie(1, "A"), movie(2, "B")], {
      search: async () => {
        attempts += 1;
        if (attempts === 1) throw new ApiError("ČSFD teraz nestíha.", { retryAfterMs: 90_000 });
        return found(film(attempts));
      }
    });
    const summary = await test.start(test.fill());
    assert.deepEqual(test.calls.map((call) => call.what), ["search A", "search A", "search B"]);
    assert.ok(test.calls[1].at - test.calls[0].at >= 90_000);
    assert.ok(test.progress.some((state) => state?.waitingUntil));
    assert.equal(summary.paired, 2);
    assert.equal(test.row("A").status, undefined);
  });

  it("keď ČSFD odmieta stále, prestane", async () => {
    const test = setup([movie(1, "A"), movie(2, "B")], {
      search: async () => {
        throw new ApiError("ČSFD teraz nestíha.", { retryAfterMs: 60_000 });
      }
    });
    const summary = await test.start(test.fill());
    assert.equal(summary.end, "busy");
    assert.equal(test.calls.length, 6);
    assert.equal(test.row("B").status, undefined, "nedotknuté filmy zostanú na neskôr");
  });

  it("po piatich chybách za sebou sa zastaví", async () => {
    const test = setup(Array.from({ length: 9 }, (_, i) => movie(i + 1, `Film ${i}`)), {
      search: async () => {
        throw new ApiError("ČSFD vrátila nečakanú stránku.");
      }
    });
    const summary = await test.start(test.fill());
    assert.deepEqual([summary.end, summary.failed, test.calls.length], ["failing", 5, 5]);
    assert.equal(test.row("Film 0").message, "ČSFD vrátila nečakanú stránku.");
  });

  it("bez platného tokenu skončí hneď", async () => {
    const test = setup([movie(1, "A"), movie(2, "B")], {
      search: async () => {
        throw new ApiError("Endpoint je chránený.", { denied: true });
      }
    });
    const summary = await test.start(test.fill());
    assert.deepEqual([summary.end, test.calls.length], ["denied", 1]);
    assert.equal(test.row("A").status, undefined);
  });
});

describe("zásahy používateľa počas behu", () => {
  it("zastavenie nechá rozrobený film bez zmeny", async () => {
    const test = setup([movie(1, "A"), movie(2, "B")], {
      search: async (_wanted, _rating, signal) => {
        test.runner.stop();
        assert.ok(signal.aborted);
        throw new Error("zrušené");
      }
    });
    const summary = await test.start(test.fill());
    assert.deepEqual([summary.end, summary.failed, test.calls.length], ["stopped", 0, 1]);
    assert.equal(test.row("A").status, undefined);
    assert.equal(test.progress.at(-1), null);
  });

  it("rozhodnutie urobené medzitým má prednosť pred výsledkom hľadania", async () => {
    const test = setup([movie(1, "A")], {
      search: async () => {
        test.edit("A", { csfdLink: link(77), manual: true });
        return found(film(10));
      }
    });
    await test.start(test.fill());
    assert.equal(test.row("A").csfdLink, link(77));
  });

  it("jednotlivý film pridaný počas behu ide hneď po aktuálnom", async () => {
    let added = false;
    const test = setup([movie(1, "A"), movie(2, "B"), movie(3, "C")], {
      search: async () => {
        if (!added) {
          added = true;
          test.runner.add([{ id: test.row("C").localId, action: "search" }], "Jeden film");
        }
        return nothing;
      }
    });
    await test.start(test.fill());
    assert.deepEqual(test.calls.map((call) => call.what), ["search A", "search C", "search B"]);
    assert.ok(test.progress.every((state) => !state || (state.total === 3 && state.label === "Test")));
  });
});
