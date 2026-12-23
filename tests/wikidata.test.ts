import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseWanted } from "../lib/wanted.ts";
import { buildFactsQuery, buildFindQuery, cleanWikidataIds, parseFacts, parseFoundFilms } from "../lib/wikidata.ts";

describe("Wikidata", () => {
  it("pýta sa naraz podľa všetkých čísel, ktoré máme", () => {
    const query = buildFindQuery({ tmdb: ["603", "604"], imdb: ["tt0133093"], csfd: [] });
    assert.match(query, /VALUES \?id \{ "603" "604" \} \?film wdt:P4947 \?id/);
    assert.match(query, /VALUES \?id \{ "tt0133093" \} \?film wdt:P345 \?id/);
    assert.doesNotMatch(query, /P2529|VALUES \?id \{\s*\}/);
  });

  it("údaje číta iba o nájdených filmoch — bez toho v každej vetve Wikidata nestihne odpovedať", () => {
    const query = buildFactsQuery(["Q83495", "Q1"]);
    const branches = query.split("UNION");
    assert.ok(branches.length >= 8);
    for (const branch of branches) assert.match(branch, /\{ VALUES \?film \{ wd:Q83495 wd:Q1 \} \?film /);
    for (const property of ["P4947", "P345", "P2529", "P1258"]) assert.match(query, new RegExp(`wdt:${property} \\?value`));
  });

  it("nájdený film berie iba raz", () => {
    const found = (value: string) => ({ film: { value } });
    const bindings = [found("http://www.wikidata.org/entity/Q83495"), found("http://www.wikidata.org/entity/Q83495"), found("x")];
    assert.deepEqual(parseFoundFilms({ results: { bindings } }), ["Q83495"]);
    assert.throws(() => parseFoundFilms("<html>"));
  });

  it("do dotazu pustí iba platné čísla", () => {
    assert.deepEqual(cleanWikidataIds({ tmdb: [603, "603", '1" } DROP'], imdb: ["tt0133093", "nm0000001"], csfd: "9499" }), {
      tmdb: ["603"],
      imdb: ["tt0133093"],
      csfd: []
    });
    assert.deepEqual(cleanWikidataIds(null), { tmdb: [], imdb: [], csfd: [] });
    const many = Array.from({ length: 500 }, (_, i) => String(i));
    assert.equal(cleanWikidataIds({ tmdb: many }).tmdb.length, 100);
  });

  it("poskladá film z riadkov odpovede", () => {
    const fact = (film: string, key: string, value: string) => ({
      film: { value: `http://www.wikidata.org/entity/${film}` },
      key: { value: key },
      value: { value }
    });
    const films = parseFacts({
      results: {
        bindings: [
          fact("Q83495", "tmdb", "603"),
          fact("Q83495", "imdb", "tt0133093"),
          fact("Q83495", "csfd", "9499"),
          fact("Q83495", "rt", "m/matrix"),
          fact("Q83495", "sk", "Matrix"),
          fact("Q83495", "original", "The Matrix"),
          fact("Q83495", "year", "2003"),
          fact("Q83495", "year", "1999"),
          fact("Q83495", "director", "Lana Wachowski"),
          fact("Q1", "rt", "tv/serial"),
          fact("Q1", "original", "Чернобыль"),
          fact("Q1", "en", "Chernobyl: Abyss")
        ]
      }
    });
    assert.deepEqual(films[0], {
      ids: { tmdb: ["603"], imdb: ["tt0133093"], csfd: ["9499"], rt: ["m/matrix"] },
      titles: ["The Matrix", "Matrix"],
      directors: ["Lana Wachowski"],
      year: "1999"
    });
    assert.deepEqual(films[1].ids.rt, [], "seriál nie je film");
    assert.equal(films[1].titles[0], "Chernobyl: Abyss", "používateľ vidí názov v latinke");
    assert.throws(() => parseFacts({ error: "x" }));
  });
});

describe("údaje o hľadanom filme od klienta", () => {
  it("prijme iba zmysluplné hodnoty", () => {
    assert.deepEqual(
      parseWanted({ title: " Matrix ", year: 1999, directors: ["Lana Wachowski", 5, null], cast: "x", minutes: "136", refRating: 85.5, csfdId: "9499" }),
      { title: "Matrix", year: "1999", otherTitles: [], directors: ["Lana Wachowski", "5"], cast: [], minutes: 136, refRating: 85.5, csfdId: "9499" }
    );
    assert.deepEqual(parseWanted({ title: "X", year: "20", minutes: -1, refRating: 900, csfdId: "1; DROP" }), {
      title: "X", year: "", otherTitles: [], directors: [], cast: []
    });
    assert.equal(parseWanted({ year: 1999 }), null);
    assert.equal(parseWanted(null), null);
  });
});
