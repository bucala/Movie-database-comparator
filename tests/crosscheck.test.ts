import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkSites, conflictsOf, crossCheckPatch } from "../lib/crosscheck.ts";
import { importText } from "../lib/import.ts";
import { imdbIdFrom, rtIdFrom, siteUrl } from "../lib/sites.ts";
import type { MovieRow, Site, WikidataFilm } from "../lib/types.ts";

const EX_MACHINA: WikidataFilm = {
  ids: { tmdb: ["264660"], imdb: ["tt0470752"], csfd: ["342222"], rt: ["m/ex_machina"] },
  titles: ["Ex Machina"],
  directors: ["Alex Garland"],
  year: "2014"
};
const POSLOVE: WikidataFilm = {
  ids: { tmdb: ["98631"], imdb: ["tt1111111"], csfd: ["372802"], rt: [] },
  titles: ["Messengers 2", "Poslové 2"],
  directors: ["Martin Barnewitz"],
  year: "2009"
};

function row(change: object = {}): MovieRow {
  const movie = { id: 697, num: 697, title: "Ex Machina", year: 2015, director: "Alex Garland", tmdbId: 264660, ...change };
  return importText(JSON.stringify({ movies: [movie] })).rows[0];
}
const csfd = (id: number, slug = "film") => ({ _csfdUrl: `https://www.csfd.cz/film/${id}-${slug}/`, _pctCsfd: 50 });
const checked = (movie: MovieRow, films: WikidataFilm[]) => ({ ...movie, ...crossCheckPatch(movie, films) });
const states = (movie: MovieRow) => Object.fromEntries(checkSites(movie).map(({ site, state }) => [site, state])) as Record<Site, string>;
const texts = (movie: MovieRow) => conflictsOf(movie).map(({ text }) => text);

describe("krížová kontrola", () => {
  it("potvrdí čísla toho istého filmu a doplní chýbajúce", () => {
    const movie = checked(row(csfd(342222)), [EX_MACHINA]);
    assert.deepEqual(states(movie), { csfd: "ok", imdb: "ok", tmdb: "ok", rt: "ok" });
    assert.deepEqual([movie.imdbId, movie.rtId], ["tt0470752", "m/ex_machina"]);
  });

  it("pri zlom páre povie, ktorému filmu odkaz patrí", () => {
    const movie = checked(row(csfd(372802, "poslove")), [EX_MACHINA, POSLOVE]);
    assert.equal(movie.crossIds?.csfd, "342222");
    assert.deepEqual(texts(movie), ["ČSFD: odkaz patrí filmu Messengers 2 (2009)"]);
    assert.equal(movie.imdbId, "tt0470752", "údaje cudzieho filmu sa neprevezmú");
  });

  it("zlý pár spozná aj vtedy, keď správne ČSFD číslo Wikidata nemá", () => {
    const withoutCsfd = { ...EX_MACHINA, ids: { ...EX_MACHINA.ids, csfd: [] } };
    const movie = checked(row(csfd(372802, "poslove")), [withoutCsfd, POSLOVE]);
    assert.equal(states(movie).csfd, "bad");
  });

  it("IMDb iného filmu ohlási, ale sama ho neprepíše", () => {
    const movie = checked(row({ _imdbUrl: "https://www.imdb.com/title/tt1111111/" }), [EX_MACHINA, POSLOVE]);
    assert.equal(movie.imdbId, "tt1111111");
    assert.deepEqual(texts(movie), ["IMDb: odkaz patrí filmu Messengers 2 (2009)"]);
    const unknownFilm = checked(row({ _imdbUrl: "https://www.imdb.com/title/tt7777777/" }), [EX_MACHINA]);
    assert.deepEqual(texts(unknownFilm), ["IMDb: Wikidata uvádza iné číslo: tt0470752"]);
  });

  it("TMDb číslo iného filmu ohlási a nič z neho neprevezme", () => {
    const movie = checked(row({ tmdbId: 98631 }), [POSLOVE]);
    assert.deepEqual(texts(movie), ["TMDb: odkaz patrí filmu Messengers 2 (2009)"]);
    assert.equal(movie.imdbId, undefined);
    assert.equal(movie.crossIds?.csfd, undefined);
  });

  it("film bez TMDb vo Wikidata nájde podľa IMDb alebo ČSFD", () => {
    const withoutTmdb = { ...EX_MACHINA, ids: { ...EX_MACHINA.ids, tmdb: [] } };
    assert.equal(checked(row({ _imdbUrl: "https://www.imdb.com/title/tt0470752/" }), [withoutTmdb]).crossIds?.csfd, "342222");
    const movie = checked(row(csfd(342222)), [withoutTmdb]);
    assert.deepEqual(states(movie), { csfd: "ok", imdb: "ok", tmdb: "unknown", rt: "ok" });
  });

  it("rovnomenný film s iným TMDb číslom ohlási, aj keď naše číslo Wikidata nepozná", () => {
    const trump: WikidataFilm = {
      ids: { tmdb: ["1182047"], imdb: ["tt8368368"], csfd: ["1508558"], rt: [] },
      titles: ["The Apprentice"],
      directors: ["Ali Abbasi"],
      year: "2024"
    };
    const apprentice = { title: "The Apprentice", year: 2024, director: "Carlo Liconti", tmdbId: 1262249, ...csfd(1508558) };
    const movie = checked(row(apprentice), [trump]);
    assert.deepEqual(texts(movie), ["ČSFD: odkaz patrí filmu The Apprentice (2024), réžia Ali Abbasi"]);
    assert.equal(movie.imdbId, undefined, "nič sa z neho neprevezme");
    // Bez TMDb čísla na jednej zo strán sa z rozdielnej réžie nič nevyvodzuje.
    const withoutNumber = { ...trump, ids: { ...trump.ids, tmdb: [] } };
    assert.equal(states(checked(row(apprentice), [withoutNumber])).csfd, "unknown");
  });

  it("dva záznamy toho istého filmu spojí, krátku predlohu nie", () => {
    const base = { titles: ["Whiplash"], directors: ["Damien Chazelle"] };
    const film: WikidataFilm = { ...base, ids: { tmdb: ["244786"], imdb: ["tt2582802"], csfd: [], rt: [] }, year: "2014" };
    const duplicate: WikidataFilm = { ...base, ids: { tmdb: [], imdb: [], csfd: ["355674"], rt: [] }, year: "2014" };
    const short: WikidataFilm = { ...base, ids: { tmdb: ["1"], imdb: ["tt2654430"], csfd: ["1"], rt: [] }, year: "2013" };
    const whiplash = { title: "Whiplash", year: 2014, director: "Damien Chazelle", tmdbId: 244786 };
    assert.equal(states(checked(row({ ...whiplash, ...csfd(355674) }), [film, duplicate])).csfd, "ok");
    const complete = { ...film, ids: { ...film.ids, csfd: ["355674"] } };
    assert.equal(states(checked(row({ ...whiplash, ...csfd(1) }), [complete, short])).csfd, "bad");
  });

  it("neznámy film nehodnotí a rozhodnutie používateľa rešpektuje", () => {
    const unknown = checked(row(csfd(5)), []);
    assert.deepEqual(unknown.crossIds, {});
    assert.deepEqual(states(unknown), { csfd: "unknown", imdb: "missing", tmdb: "unknown", rt: "missing" });
    const manual = { ...checked(row(csfd(372802)), [EX_MACHINA, POSLOVE]), manual: true };
    assert.equal(states(manual).csfd, "ok");
  });
});

describe("odkazy do databáz", () => {
  it("spozná IMDb a Rotten Tomatoes adresu", () => {
    assert.equal(imdbIdFrom("https://www.imdb.com/title/tt0470752/?ref_=fn"), "tt0470752");
    assert.equal(imdbIdFrom("https://m.imdb.com/de/title/tt0470752"), "tt0470752");
    assert.equal(imdbIdFrom("https://www.imdb.com/name/nm0307497/"), "");
    assert.equal(imdbIdFrom("https://evil.com/title/tt0470752/"), "");
    assert.equal(rtIdFrom("https://www.rottentomatoes.com/m/ex_machina/reviews"), "m/ex_machina");
    assert.equal(rtIdFrom("https://www.rottentomatoes.com/tv/dark"), "");
    assert.equal(siteUrl("rt", "m/ex_machina"), "https://www.rottentomatoes.com/m/ex_machina");
  });

  it("zo zálohy Filmy berie IMDb odkaz iba od toho istého filmu", () => {
    const backup = (tmdb: number) =>
      importText(
        JSON.stringify({
          exported: "2026-12-14",
          movies: [{ id: 1129, num: 1129, title: "Záskok", year: 1997, tmdbId: 47292 }],
          liveCache: { "1129": { pct: 70, tmdbUrl: `https://www.themoviedb.org/movie/${tmdb}`, imdbUrl: "https://www.imdb.com/title/tt0120148/" } }
        })
      ).rows[0];
    assert.deepEqual([backup(47292).imdbId, backup(47292).refRating], ["tt0120148", 70]);
    assert.deepEqual([backup(5).imdbId, backup(5).refRating], [undefined, undefined]);
  });
});
