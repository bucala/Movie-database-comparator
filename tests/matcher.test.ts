import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importText } from "../lib/import.ts";
import type { MatchApi } from "../lib/match-run.ts";
import { createMatcher, sureSuggestions, type Notice } from "../lib/matcher.ts";
import { duration, films } from "../lib/plural.ts";
import type { CsfdCandidate } from "../lib/types.ts";
import { pairChange } from "../lib/update-package.ts";

const link = (id: number, slug = "film") => `https://www.csfd.cz/film/${id}-${slug}/`;
const candidate = (id: number, change: Partial<CsfdCandidate> = {}): CsfdCandidate => ({
  url: link(id),
  title: `Film ${id}`,
  year: "2015",
  kind: "film",
  score: 90,
  verdict: "sure",
  evidence: [{ field: "director", state: "ok", text: "Réžia sedí" }],
  rating: "77%",
  ...change
});

function setup(movies: object[], api: Partial<MatchApi> = {}) {
  const notices: Notice[] = [];
  const calls: string[] = [];
  const matcher = createMatcher({
    api: {
      wikidata: api.wikidata ?? (async () => []),
      search: async (...args) => {
        calls.push(`search ${args[0].title}`);
        return api.search ? api.search(...args) : { verdict: "no", candidates: [], pages: 1 };
      },
      film: async (...args) => {
        calls.push(`film ${args[0]}`);
        return api.film ? api.film(...args) : { film: candidate(1, { url: args[0], rating: "66%" }), pages: 1 };
      }
    },
    settings: () => ({ delayMs: 3000, withRating: true }),
    notify: (notice) => notices.push(notice),
    now: () => 0,
    sleep: async () => {}
  });
  matcher.load(importText(JSON.stringify({ version: 2, movies })));
  const row = (title: string) => matcher.getState().rows.find((item) => item.title === title)!;
  /** Uvedie film do stavu, v akom ho nechá kontrola párov. */
  const review = async (title: string, ...candidates: CsfdCandidate[]) => {
    const { rows, source } = matcher.getState();
    matcher.load({
      rows: rows.map((item) => (item.title === title ? { ...item, needsReview: true, candidates } : item)),
      label: source!.label,
      scope: source!.scope,
      skipped: 0
    });
  };
  const idle = async () => {
    while (matcher.getState().progress) await new Promise((resolve) => setImmediate(resolve));
  };
  return { matcher, notices, calls, row, review, idle };
}

const EX_MACHINA = { id: 697, num: 697, title: "Ex Machina", year: 2015, _csfdUrl: link(372802, "poslove"), _pctCsfd: 48 };
const NEW_MOVIE = { id: 2, num: 2, title: "Nový", year: 2026 };

describe("rozhodnutia", () => {
  it("výber filmu zapíše pár a dá sa vrátiť", async () => {
    const { matcher, notices, row, review, calls } = setup([EX_MACHINA]);
    await review("Ex Machina", candidate(342222));
    const before = row("Ex Machina");
    matcher.pick(before, before.candidates![0]);

    const after = row("Ex Machina");
    assert.deepEqual([after.csfdLink, after.csfdRating, after.manual, after.needsReview], [link(342222), "77%", true, undefined]);
    assert.equal(pairChange(after), "replaced");
    assert.deepEqual(calls, [], "hodnotenie už poznáme, ČSFD netreba");

    notices.at(-1)!.action!.run();
    assert.deepEqual(row("Ex Machina"), before);
  });

  it("výber z výsledkov hľadania dočíta hodnotenie jednou stránkou", async () => {
    const { matcher, row, review, calls, idle } = setup([EX_MACHINA]);
    await review("Ex Machina", candidate(342222, { rating: undefined }));
    matcher.pick(row("Ex Machina"), row("Ex Machina").candidates![0]);
    await idle();
    assert.equal(row("Ex Machina").csfdRating, "66%");
    assert.deepEqual(calls, [`film ${link(342222)}`]);
  });

  it("ponechanie páru nič nemení a do balíčka nejde", async () => {
    const { matcher, row, review } = setup([EX_MACHINA]);
    await review("Ex Machina", candidate(342222));
    matcher.keep(row("Ex Machina"));
    assert.equal(row("Ex Machina").csfdLink, link(372802, "poslove"));
    assert.equal(pairChange(row("Ex Machina")), null);
  });

  it("„nie je na ČSFD“ odstráni zlý pár; pôvodný sa dá vrátiť", () => {
    const { matcher, row } = setup([EX_MACHINA]);
    matcher.dismiss(row("Ex Machina"));
    assert.equal(pairChange(row("Ex Machina")), "removed");
    matcher.revert(row("Ex Machina"));
    assert.equal(row("Ex Machina").csfdLink, link(372802, "poslove"));
    assert.equal(row("Ex Machina").csfdRating, "48%");
    assert.equal(pairChange(row("Ex Machina")), null);
  });

  it("vložený odkaz overí na ČSFD, neplatný odmietne", async () => {
    const { matcher, row, calls, idle } = setup([NEW_MOVIE]);
    assert.equal(matcher.setLink(row("Nový"), "https://www.imdb.com/title/tt1/"), false);
    assert.equal(matcher.setLink(row("Nový"), ` ${link(55)}prehled/ `), true);
    await idle();
    assert.deepEqual([row("Nový").csfdLink, row("Nový").csfdRating, row("Nový").manual], [link(55), "66%", true]);
    assert.deepEqual(calls, [`film ${link(55)}`]);
  });

  it("hromadne prijme iba návrhy s potvrdenou totožnosťou a vráti ich naraz", async () => {
    const { matcher, notices, row, review } = setup([EX_MACHINA, NEW_MOVIE]);
    await review("Ex Machina", candidate(342222));
    await review("Nový", candidate(5, { verdict: "maybe" }));
    assert.equal(sureSuggestions(matcher.getState().rows).length, 1);
    matcher.acceptSuggestions();
    assert.equal(row("Ex Machina").csfdLink, link(342222));
    assert.equal(row("Nový").needsReview, true);
    notices.at(-1)!.action!.run();
    assert.equal(row("Ex Machina").needsReview, true);
  });

  it("vrátenie zruší aj čakajúce načítanie hodnotenia", async () => {
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    const { matcher, notices, row, review, calls, idle } = setup([EX_MACHINA, NEW_MOVIE], {
      search: async () => {
        await slow;
        return { verdict: "no", candidates: [], pages: 1 };
      }
    });
    await review("Ex Machina", candidate(342222, { rating: undefined }));
    matcher.searchAgain(row("Nový"));
    matcher.pick(row("Ex Machina"), row("Ex Machina").candidates![0]);
    notices.at(-1)!.action!.run();
    release();
    await idle();
    assert.deepEqual(calls, ["search Nový"]);
  });
});

describe("rozhodnutia počas behu", () => {
  it("film, ktorý podľa používateľa na ČSFD nie je, už nehľadá", async () => {
    const { matcher, row, calls, idle } = setup([EX_MACHINA, NEW_MOVIE, { id: 3, num: 3, title: "Tretí", year: 2020 }], {
      search: async () => {
        matcher.dismiss(row("Tretí"));
        return { verdict: "no", candidates: [], pages: 1 };
      }
    });
    matcher.fill();
    await idle();
    assert.deepEqual(calls, ["search Nový"]);
    assert.deepEqual([row("Tretí").csfdLink, row("Tretí").manual], ["", true]);
  });

  it("filmu, ktorý sa práve overuje, dočíta hodnotenie vybraného návrhu", async () => {
    let picked = false;
    const { matcher, row, review, calls, idle } = setup([EX_MACHINA], {
      film: async (url) => {
        if (!picked) {
          picked = true;
          matcher.pick(row("Ex Machina"), candidate(342222, { rating: undefined }));
        }
        return { film: candidate(1, { url, rating: "66%" }), pages: 1 };
      }
    });
    await review("Ex Machina", candidate(342222, { rating: undefined }));
    matcher.verify(row("Ex Machina"));
    await idle();
    assert.deepEqual(calls, [`film ${link(372802, "poslove")}`, `film ${link(342222)}`]);
    assert.deepEqual([row("Ex Machina").csfdLink, row("Ex Machina").csfdRating], [link(342222), "66%"]);
  });

  it("úprava hodnotenia čakajúce párovanie nezruší", async () => {
    const { matcher, row, calls, idle } = setup([NEW_MOVIE, { id: 3, num: 3, title: "Tretí", year: 2020 }], {
      search: async () => {
        matcher.setRating(row("Tretí"), "50");
        return { verdict: "no", candidates: [], pages: 1 };
      }
    });
    matcher.fill();
    await idle();
    assert.deepEqual(calls, ["search Nový", "search Tretí"]);
  });
});

describe("kontrola celej databázy", () => {
  it("prijatý návrh z Wikidata pri čítaní hodnotenia ešte porovná so stránkou ČSFD", async () => {
    const { matcher, row, review, idle } = setup([EX_MACHINA, NEW_MOVIE], {
      film: async (url) => ({
        film: candidate(1, url === link(5) ? { url } : { url, verdict: "no", evidence: [{ field: "title", state: "bad", text: "Iný názov" }] }),
        pages: 1
      })
    });
    await review("Ex Machina", candidate(342222, { rating: undefined }));
    await review("Nový", candidate(5, { rating: undefined }));
    matcher.acceptSuggestions();
    await idle();
    assert.deepEqual([row("Nový").csfdRating, row("Nový").needsReview], ["77%", undefined]);
    assert.equal(row("Ex Machina").needsReview, true);
  });

  it("najprv sa opýta Wikidata a až potom ponúkne, čo treba pozrieť na ČSFD", async () => {
    const { matcher, calls, idle } = setup(
      [
        { ...EX_MACHINA, tmdbId: 264660 },
        { id: 1, num: 1, title: "Matrix", year: 1999, tmdbId: 603, _csfdUrl: link(9499, "matrix"), _pctCsfd: 90 },
        { id: 3, num: 3, title: "Duna", year: 2021, tmdbId: 438631, _csfdUrl: link(3, "duna"), _pctCsfd: 80 }
      ],
      {
        wikidata: async () => [
          { ids: { tmdb: ["603"], csfd: ["9499"], imdb: ["tt0133093"], rt: ["m/matrix"] }, titles: [], directors: [] },
          { ids: { tmdb: ["264660"], csfd: ["342222"], imdb: ["tt0470752"], rt: [] }, titles: ["Deus ex machina"], directors: [] }
        ],
        film: async (url) => ({ film: candidate(1, { url, fromPage: true }), pages: 1 })
      }
    );
    const offer = await matcher.crossCheck();
    assert.deepEqual([offer?.confirmed, offer?.wrong, offer?.suspicious.count, offer?.all.count], [1, 1, 1, 2]);
    // Ex Machina: iný názov aj iný ČSFD pár, jej IMDb odkaz preto počká na overenie.
    assert.deepEqual([offer?.filled, offer?.conflicts], [{ csfd: 0, imdb: 1, rt: 1 }, 0]);
    assert.deepEqual(calls, [], "ponuka ČSFD nezaťaží");
    assert.equal(sureSuggestions(matcher.getState().rows).length, 0, "bez názvu a réžie je návrh neistý");

    matcher.check(true);
    await idle();
    assert.deepEqual(calls, ["film https://www.csfd.cz/film/342222/"]);
    assert.equal(sureSuggestions(matcher.getState().rows).length, 1);

    matcher.check(false);
    await idle();
    assert.deepEqual(calls.slice(1), [`film ${link(3, "duna")}`], "overené a čakajúce páry sa druhý raz neotvárajú");
  });
});

describe("texty", () => {
  it("skloňovanie a trvanie", () => {
    assert.deepEqual([0, 1, 3, 5].map(films), ["0 filmov", "1 film", "3 filmy", "5 filmov"]);
    assert.deepEqual([20_000, 720_000, 7_800_000, 7_100_000].map(duration), [
      "menej ako minúta",
      "asi 12 min",
      "asi 2 h 10 min",
      "asi 2 h"
    ]);
  });
});
