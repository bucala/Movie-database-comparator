import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importText } from "../lib/import.ts";
import { isInView, planCheck, rowsToFill, suspicionOf } from "../lib/rows.ts";
import type { MovieRow } from "../lib/types.ts";
import { buildUpdatePackage, pairChange } from "../lib/update-package.ts";

const link = (id: number, slug = "film") => `https://www.csfd.cz/film/${id}-${slug}/`;

function row(change: Partial<MovieRow> = {}, pair: { url?: string; pct?: number } = {}): MovieRow {
  const [loaded] = importText(
    JSON.stringify({
      movies: [{ id: 7, num: 7, title: "Film", year: 2015, tmdbId: 70, _csfdUrl: pair.url, _pctCsfd: pair.pct }]
    })
  ).rows;
  return { ...loaded, ...change };
}

describe("čo sa zmenilo", () => {
  const paired = { url: link(1), pct: 60 };
  const cases: [string, MovieRow, string | null][] = [
    ["nedotknutý pár", row({}, paired), null],
    ["film bez páru", row(), null],
    ["nový pár", row({ csfdLink: link(2) }), "new"],
    ["iný film", row({ csfdLink: link(2) }, paired), "replaced"],
    ["ten istý film s inou adresou", row({ csfdLink: link(1, "novy-nazov") }, paired), null],
    ["nové hodnotenie", row({ csfdRating: "61%" }, paired), "rating"],
    ["stratené hodnotenie nie je zmena", row({ csfdRating: "" }, paired), null],
    ["nerozhodnutý návrh", row({ csfdLink: link(2), needsReview: true }, paired), null],
    ["pár odstránený používateľom", row({ csfdLink: "", csfdRating: "", manual: true }, paired), "removed"],
    ["pár chýba, ale nikto ho neodstránil", row({ csfdLink: "", csfdRating: "" }, paired), null],
    ["potvrdené, že film na ČSFD nie je", row({ manual: true }), null]
  ];
  for (const [name, movie, expected] of cases) it(name, () => assert.equal(pairChange(movie), expected));
});

describe("balíček pre Filmy", () => {
  it("obsahuje iba zmenené filmy, s totožnosťou a pôvodnou hodnotou", () => {
    const changed = row({ csfdLink: link(2), csfdRating: "77%" }, { url: link(1), pct: 48 });
    const update = buildUpdatePackage([changed, row({}, { url: link(3), pct: 50 })], "full", new Date("2026-12-23T10:00:00Z"));
    assert.deepEqual(update, {
      format: "filmy-csfd-update",
      version: 1,
      exportedAt: "2026-12-23T10:00:00.000Z",
      scope: "full",
      checked: 2,
      rows: [
        {
          id: 7,
          num: 7,
          tmdbId: "70",
          title: "Film",
          year: "2015",
          csfdUrl: link(2),
          csfdRating: 77,
          previousCsfdUrl: link(1),
          previousCsfdRating: 48
        }
      ]
    });
  });

  it("doplnené IMDb a RT odkazy idú s filmom, ktorého pár sa nemení", () => {
    const linked = row({ imdbId: "tt0470752", rtId: "m/ex_machina" }, { url: link(1), pct: 48 });
    const [item] = buildUpdatePackage([linked], "full").rows;
    assert.deepEqual([item.imdbUrl, item.previousImdbUrl, item.rtUrl], [
      "https://www.imdb.com/title/tt0470752/",
      "",
      "https://www.rottentomatoes.com/m/ex_machina"
    ]);
    assert.deepEqual([item.csfdUrl, item.csfdRating], [link(1), 48]);
  });

  it("nerozhodnutý pár sa nezmení, ani keď je film v balíčku kvôli odkazom", () => {
    const undecided = row({ csfdLink: link(2), csfdRating: "", needsReview: true, imdbId: "tt0470752" }, { url: link(1), pct: 48 });
    const [item] = buildUpdatePackage([undecided], "full").rows;
    assert.deepEqual([item.csfdUrl, item.csfdRating], [link(1), 48]);
  });

  it("odstránenie páru je výslovné", () => {
    const [item] = buildUpdatePackage([row({ csfdLink: "", csfdRating: "", manual: true }, { url: link(1), pct: 48 })], "partial").rows;
    assert.deepEqual([item.remove, item.csfdUrl, item.csfdRating], [true, "", null]);
  });

  it("neznámu pôvodnú hodnotu si nevymýšľa", () => {
    const [item] = buildUpdatePackage([row({ csfdLink: link(2), source: undefined })], "partial").rows;
    assert.ok(!("previousCsfdUrl" in item));
  });
});

describe("fronty", () => {
  it("každý film je práve v jednej z frontov bez páru, na rozhodnutie a spárované", () => {
    const rows = [row(), row({ needsReview: true }), row({}, { url: link(1) }), row({ needsReview: true }, { url: link(1) }), row({ manual: true })];
    for (const item of rows) {
      const queues = (["missing", "decide", "paired"] as const).filter((view) => isInView(item, view));
      assert.equal(queues.length, 1);
    }
  });

  it("dopárovanie vynechá rozhodnuté filmy a doplní chýbajúce hodnotenie", () => {
    const rows = [row(), row({ manual: true }), row({ needsReview: true }), row({}, { url: link(1), pct: 60 }), row({}, { url: link(1) })];
    assert.deepEqual(rowsToFill(rows, true).map((item) => rows.indexOf(item)), [0, 4]);
    assert.deepEqual(rowsToFill(rows, false).map((item) => rows.indexOf(item)), [0]);
  });

  it("kontrola vynechá overené a používateľom určené páry", () => {
    const pair = { url: link(1), pct: 60 };
    const evidence = [{ field: "id" as const, state: "ok" as const, text: "Potvrdzuje Wikidata" }];
    const plan = planCheck([row({}, pair), row({ manual: true }, pair), row({ evidence }, pair), row({ needsReview: true }, pair), row()]);
    assert.deepEqual([plan.confirmed.length, plan.suspicious.length, plan.unverified.length], [0, 0, 1]);
  });

  it("podozrenie: iný názov v odkaze alebo nezvyčajný rozdiel hodnotení", () => {
    assert.match(suspicionOf(row({ title: "Ex Machina" }, { url: link(372802, "poslove"), pct: 48 }))!, /poslove/);
    assert.match(suspicionOf(row({ title: "Vrána", refRating: 57 }, { url: link(1, "vrana"), pct: 28 }))!, /28 % oproti 57 %/);
    assert.equal(suspicionOf(row({ title: "Vrána", refRating: 57 }, { url: link(1, "vrana"), pct: 40 })), null);
    assert.equal(suspicionOf(row({ title: "Skokan", otherTitles: ["Jumper"] }, { url: link(1, "jumper"), pct: 50 })), null);
  });
});
