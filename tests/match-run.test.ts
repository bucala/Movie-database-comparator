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
function setup(movies: object[], api: Partial<MatchApi>, { delayMs = 3000, withRating = true } = {}) {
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
    settings: () => ({ delayMs, withRating }),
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
    fill: () => rowsToFill(rows, withRating).map((row): Job => ({ id: row.localId, action: row.csfdLink ? "check" : "find" }))
  };
}

const movie = (num: number, title: string, more: object = {}) => ({ id: num, num, title, year: 2015, ...more });

describe("dopárovanie", () => {
  it("zapíše istý pár, nejasný nechá na rozhodnutie a nenájdený označí", async () => {
    const test = setup([movie(1, "Istý"), movie(2, "Nejasný"), movie(3, "Neznámy")], {
      search: async ({ title }) =>
        title === "Istý" ? found(film(10, { title })) : title === "Nejasný" ? found(film(20, { verdict: "maybe" }), film(21, { verdict: "maybe" })) : nothing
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
      { search: async () => found(film(7, { title: "Záskok" })) }
    );
    await test.start(test.fill());
    const row = test.rows()[1];
    assert.equal(row.csfdLink, "");
    assert.equal(row.needsReview, true);
    assert.match(row.candidates![0].evidence.at(-1)!.text, /už má #1/);
  });

  it("Wikidata sa pýta raz na všetky filmy naraz", async () => {
    const test = setup([movie(1, "A", { tmdbId: 11 }), movie(2, "B", { tmdbId: 12 })], {
      wikidata: async () => [inWikidata("11", "500", { titles: ["A original"], directors: ["Jana Nová"] })]
    });
    await test.start(test.fill());
    assert.equal(test.calls.filter((call) => call.what === "wikidata").length, 1);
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

describe("film, ktorého ČSFD číslo pozná Wikidata", () => {
  const matrix = inWikidata("603", "9499", { titles: ["The Matrix"], directors: ["Lana Wachowski"], year: "2015" });
  const wikidata = async () => [matrix];
  const missing = [movie(1, "Matrix", { tmdbId: 603, director: "Lana Wachowski" })];

  it("pár zapíše hneď a na ČSFD otvorí iba jeho stránku kvôli hodnoteniu", async () => {
    const test = setup(missing, { wikidata, film: async () => ({ film: film(9499, { rating: "90%" }), pages: 1 }) });
    const summary = await test.start(test.fill());
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata", "film https://www.csfd.cz/film/9499/"]);
    assert.deepEqual([test.row("Matrix").csfdLink, test.row("Matrix").csfdRating], [link(9499), "90%"]);
    assert.deepEqual([summary.paired, summary.confirmed], [1, 0]);
  });

  it("bez hodnotení ČSFD vôbec nenavštívi", async () => {
    const test = setup(missing, { wikidata }, { withRating: false });
    const summary = await test.start(test.fill());
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata"]);
    assert.equal(test.row("Matrix").csfdLink, "https://www.csfd.cz/film/9499/");
    assert.equal(summary.paired, 1);
  });

  it("pár zostane, aj keď ČSFD odmieta", async () => {
    const test = setup(missing, {
      wikidata,
      film: async () => {
        throw new ApiError("ČSFD teraz nestíha.", { retryAfterMs: 60_000 });
      }
    });
    const summary = await test.start(test.fill());
    assert.deepEqual([summary.end, summary.paired], ["busy", 1]);
    assert.equal(test.row("Matrix").csfdLink, "https://www.csfd.cz/film/9499/");
  });

  it("keď stránka ukáže iný film, pár dá na rozhodnutie", async () => {
    const test = setup(missing, { wikidata, film: async () => ({ film: film(9499, { verdict: "maybe" }), pages: 1 }) });
    const summary = await test.start(test.fill());
    assert.equal(test.row("Matrix").needsReview, true);
    assert.deepEqual([summary.paired, summary.review], [0, 1]);
  });

  it("neplatné číslo neotvára druhý raz a film vyhľadá", async () => {
    let searched: string | undefined = "nehľadalo sa";
    const test = setup([movie(1, "Matrix", { tmdbId: 603 })], {
      wikidata: async () => [{ ...matrix, titles: ["Iný názov"], directors: [] }],
      search: async ({ csfdId }) => {
        searched = csfdId;
        return found(film(10, { title: "Matrix" }));
      }
    });
    await test.start(test.fill());
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata", "film https://www.csfd.cz/film/9499/", "search Matrix"]);
    assert.equal(searched, undefined);
    assert.equal(test.row("Matrix").csfdLink, link(10));
  });

  it("dva filmy v jednej dávke nedostanú ten istý odkaz", async () => {
    const both: WikidataFilm = { ...matrix, ids: { ...matrix.ids, tmdb: ["603", "604"] } };
    const test = setup([movie(1, "Matrix", { tmdbId: 603 }), movie(2, "The Matrix", { tmdbId: 604 })], {
      wikidata: async () => [both]
    }, { withRating: false });
    await test.runner.lookup();
    assert.deepEqual(test.rows().map((row) => Boolean(row.csfdLink)), [true, false]);
  });

  it("bez zhody názvu sa pár z Wikidata sám nezapíše, rozhodne stránka na ČSFD", async () => {
    // Wikidata často nemá český názov, stránka na ČSFD ho má.
    const test = setup([movie(1, "Atentát", { tmdbId: 603, director: "Lana Wachowski" })], {
      wikidata: async () => [{ ...matrix, titles: ["Most Wanted"] }],
      film: async () => ({ film: film(9499, { title: "Atentát", altTitles: ["Most Wanted"] }), pages: 1 })
    });
    await test.runner.lookup();
    assert.equal(test.rows()[0].csfdLink, "", "číslo a réžia samy nestačia");
    const summary = await test.start(test.fill());
    assert.deepEqual([test.rows()[0].csfdLink, summary.paired], [link(9499), 1]);
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata", "film https://www.csfd.cz/film/9499/"]);
  });

  it("cudzí film zostane na rozhodnutie, aj keď sedí réžia", async () => {
    // Pri zlom TMDb čísle prišla s ním do databázy aj réžia cudzieho filmu.
    const test = setup([movie(1, "Predátor: Nebezpečné území", { tmdbId: 603, director: "Lana Wachowski" })], {
      wikidata: async () => [{ ...matrix, titles: ["Jackass: Best and Last"] }],
      film: async () => ({ film: film(9499, { title: "Jackass: Best and Last" }), pages: 1 })
    });
    const summary = await test.start(test.fill());
    const row = test.rows()[0];
    assert.deepEqual([row.csfdLink, row.needsReview, summary.review, summary.paired], ["", true, 1, 0]);
    assert.match(row.candidates![0].evidence.at(-1)!.text, /TMDb číslo/);
  });

  it("kópii dá v krížovej kontrole aj hodnotenie z druhej kópie", async () => {
    const paired = movie(1, "Matrix", { tmdbId: 603, director: "Lana Wachowski", _csfdUrl: link(9499), _pctCsfd: 90 });
    const test = setup([paired, movie(2, "Matrix", { tmdbId: 603 })], { wikidata });
    await test.runner.lookup();
    assert.deepEqual([test.rows()[1].csfdLink, test.rows()[1].csfdRating], [link(9499), "90%"]);
  });
});

describe("zlý pár podľa krížovej kontroly", () => {
  const poslove: WikidataFilm = {
    ids: { tmdb: ["98631"], csfd: ["372802"], imdb: [], rt: [] },
    titles: ["Messengers 2"],
    directors: ["Martin Barnewitz"],
    year: "2009"
  };
  const exMachina: WikidataFilm = {
    ids: { tmdb: ["264660"], csfd: ["351140"], imdb: ["tt0470752"], rt: [] },
    titles: ["Ex Machina"],
    directors: ["Alex Garland"],
    year: "2014"
  };
  const wrong = movie(697, "Ex Machina", {
    tmdbId: 264660, director: "Alex Garland", _csfdUrl: link(372802, "poslove"), _pctCsfd: 48
  });

  it("pripraví správny film bez návštevy ČSFD, pár nechá na používateľa", async () => {
    const test = setup([wrong], { wikidata: async () => [exMachina, poslove] });
    await test.runner.lookup();
    const row = test.row("Ex Machina");
    assert.deepEqual([row.csfdLink, row.csfdRating, row.needsReview], [link(372802, "poslove"), "48%", true]);
    assert.deepEqual(row.candidates!.map(({ url, verdict }) => [url, verdict]), [["https://www.csfd.cz/film/351140/", "sure"]]);
    assert.equal(row.imdbId, "tt0470752");
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata"]);
  });

  it("pri overení otvorí stránku správneho filmu, nehľadá", async () => {
    const test = setup([wrong], {
      wikidata: async () => [exMachina, poslove],
      film: async () => ({ film: film(351140, { rating: "77%" }), pages: 1 })
    });
    await test.start([{ id: test.row("Ex Machina").localId, action: "check" }]);
    assert.deepEqual(test.calls.map((call) => call.what), ["wikidata", "film https://www.csfd.cz/film/351140/"]);
    assert.equal(test.row("Ex Machina").candidates![0].rating, "77%");
    assert.equal(test.row("Ex Machina").csfdLink, link(372802, "poslove"));
  });

  it("keď sa ako náš film volá terajší pár a nie návrh, zlé môže byť TMDb číslo", async () => {
    const jackass: WikidataFilm = {
      ids: { tmdb: ["1612018"], csfd: ["1797358"], imdb: ["tt39217664"], rt: [] },
      titles: ["Jackass: Best and Last"],
      directors: ["Jeff Tremaine"],
      year: "2026"
    };
    const predator = movie(1766, "Predátor: Nebezpečné území", {
      year: 2025, tmdbId: 1612018, director: "Jeff Tremaine", _csfdUrl: link(1483868, "predator-nebezpecne-uzemi"), _pctCsfd: 74
    });
    const test = setup([predator], { wikidata: async () => [jackass] });
    await test.runner.lookup();
    const row = test.rows()[0];
    assert.equal(row.candidates![0].verdict, "maybe");
    assert.match(row.candidates![0].evidence.at(-1)!.text, /TMDb číslo/);
    assert.equal(row.imdbId, undefined, "odkazy cudzieho filmu sa nedoplnia");
    assert.deepEqual(planCheck(test.rows()).suspicious, [row], "istotu môže dať stránka na ČSFD");
  });

  it("český názov na stránke ČSFD pochybnosť odstráni", async () => {
    const mostWanted: WikidataFilm = {
      ids: { tmdb: ["34309"], csfd: ["16515"], imdb: [], rt: [] },
      titles: ["Most Wanted"],
      directors: ["David Hogan"],
      year: "1997"
    };
    const atentat = movie(103, "Atentát", {
      year: 1997, tmdbId: 34309, director: "David Hogan", _csfdUrl: link(331356, "atentat"), _pctCsfd: 70
    });
    const page = film(16515, { title: "Atentát", evidence: [{ field: "title", state: "ok", text: "Názov sedí" }] });
    const test = setup([atentat], { wikidata: async () => [mostWanted], film: async () => ({ film: page, pages: 1 }) });
    await test.runner.lookup();
    assert.equal(test.rows()[0].candidates![0].verdict, "maybe");
    await test.start([{ id: test.rows()[0].localId, action: "check" }]);
    assert.equal(test.rows()[0].candidates![0].verdict, "sure");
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
      search: async ({ title }) => {
        attempts += 1;
        if (attempts === 1) throw new ApiError("ČSFD teraz nestíha.", { retryAfterMs: 90_000 });
        return found(film(attempts, { title }));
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
