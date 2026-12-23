import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { movieRowsToCsv } from "../lib/csv.ts";
import { importFile, importSentFilm, importText, mergeRows, normalizeRating } from "../lib/import.ts";
import type { MovieRow } from "../lib/types.ts";
import { buildSessionBackup, buildUpdatePackage } from "../lib/update-package.ts";

const MATRIX = {
  id: 9,
  num: 9,
  title: "Matrix",
  year: 1999,
  director: "Lana Wachowski, Lilly Wachowski",
  cast: "Keanu Reeves (Neo), Carrie-Anne Moss (Trinity)",
  duration: "136 min",
  poster_thumb: "https://image.tmdb.org/t/p/w300/matrix.jpg",
  tmdbId: 603,
  _tmdbUrl: "https://www.themoviedb.org/movie/603",
  _csfdUrl: "https://www.csfd.cz/film/9499-matrix/prehled/",
  _pctCsfd: 90,
  _pctImdb: 87,
  _localPath: "D:\\Filmy\\Matrix.mkv"
};
const NEW_MOVIE = { id: 10, num: 10, title: "Nový film", year: 2026, tmdbId: null };

const load = (data: unknown) => importText(JSON.stringify(data));

describe("rozpoznanie súboru", () => {
  it("celá databáza Filmy (data.json)", () => {
    const file = load({ version: 2, updated: "2026-12-14", movies: [MATRIX, NEW_MOVIE], favourites: [9] });
    assert.deepEqual([file.scope, file.rows.length, file.skipped], ["full", 2, 0]);
    assert.equal(file.label, "data.json z Filmy");
  });

  it("aj databáza s jediným filmom je celá databáza", () => {
    assert.equal(load({ version: 2, movies: [MATRIX] }).scope, "full");
  });

  it("záloha Filmy; TMDb hodnotenie berie iba od toho istého filmu", () => {
    const file = load({
      version: 2,
      exported: "2026-12-14",
      movies: [MATRIX, { ...NEW_MOVIE, tmdbId: 5 }],
      liveCache: {
        9: { pct: 81, tmdbUrl: "https://www.themoviedb.org/movie/603" },
        10: { pct: 20, tmdbUrl: "https://www.themoviedb.org/movie/999" }
      }
    });
    assert.equal(file.label, "Záloha z Filmy");
    assert.equal(file.rows[0].refRating, 84);
    assert.equal(file.rows[1].refRating, undefined);
  });

  it("export z Filmy: jeden film, výber a celá databáza", () => {
    const file = (scope: string, rows: object[]) => load({ format: "filmy-csfd-export", version: 1, scope, rows });
    assert.equal(file("single", [MATRIX]).scope, "single");
    assert.equal(file("partial", [MATRIX, NEW_MOVIE]).scope, "partial");
    assert.equal(file("full", [MATRIX, NEW_MOVIE]).scope, "full");
  });

  it("odkaz z detailu vo Filmy prenesie jeden film, ale nie hotovú zmenu páru", () => {
    const link = (data: object) => importSentFilm(JSON.stringify({ version: 1, ...data }));
    assert.equal(link({ format: "filmy-csfd-export", rows: [MATRIX] }).rows[0].title, "Matrix");
    const change = { ...MATRIX, csfdUrl: "https://www.csfd.cz/film/1-zly/", previousCsfdUrl: MATRIX._csfdUrl };
    assert.throws(() => link({ format: "filmy-csfd-update", rows: [change] }), /neobsahuje film z Filmy/);
    assert.throws(() => link({ format: "filmy-csfd-export", rows: [MATRIX, NEW_MOVIE] }), /neobsahuje film z Filmy/);
  });

  it("zoznam filmov z Filmy", () => {
    const file = load({ type: "filmy-movie-list", version: 1, name: "Na víkend", movies: [{ num: 9, title: "Matrix", year: 1999 }] });
    assert.deepEqual([file.scope, file.rows[0].orderNumber, file.rows[0].year], ["single", "9", "1999"]);
  });

  it("CSV z Filmy bez hlavičky, aj s BOM", () => {
    const file = importText(
      "\uFEFF9,603,1999,Matrix,https://www.themoviedb.org/movie/603,https://www.csfd.cz/film/9499-matrix/,90%\n10,,2026,Nový film,,,"
    );
    assert.deepEqual([file.label, file.scope, file.rows.length], ["CSV z Filmy", "partial", 2]);
    assert.equal(file.rows[0].csfdRating, "90%");
    assert.deepEqual(file.rows[0].source, { csfdLink: "https://www.csfd.cz/film/9499-matrix/", csfdRating: "90%" });
    assert.equal(file.rows[1].csfdLink, "");
  });

  it("vlastné CSV s hlavičkou, aj uložené v Exceli so stredníkmi", () => {
    const csv = movieRowsToCsv(load({ movies: [MATRIX, NEW_MOVIE] }).rows);
    assert.equal(importText(csv).rows[0].title, "Matrix");
    const excel = importText(csv.replace(/,/g, ";"));
    assert.deepEqual([excel.label, excel.rows.length, excel.rows[0].tmdbId], ["CSV z párovača", 2, "603"]);
  });

  it("CSV v poradí stĺpcov podľa hlavičky, nie podľa pozície", () => {
    const file = importText("Názov,Rok,TMDb ID\nMatrix,1999,603\nDuna,2021,438631");
    assert.deepEqual([file.rows[1].title, file.rows[1].year, file.rows[1].tmdbId], ["Duna", "2021", "438631"]);
  });

  it("neznámu hlavičku v obvyklom poradí stĺpcov preskočí", () => {
    const file = importText("Č.,ID,Vznik,Film\n9,603,1999,Matrix\n10,438631,2021,Duna");
    assert.deepEqual(file.rows.map((row) => row.title), ["Matrix", "Duna"]);
  });

  it("súbor v UTF-16", async () => {
    const text = "\uFEFF9,603,1999,Vlčí stopa,,,";
    const bytes = new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer);
    const file = await importFile(new File([bytes], "export.csv"));
    assert.equal(file.rows[0].title, "Vlčí stopa");
  });
});

describe("odmietnuté súbory", () => {
  const cases: [string, string, RegExp][] = [
    ["nastavenia s kľúčmi", '{"format":"filmy-settings","version":1,"settings":{"tmdb":"tajne"}}', /nastavenia/],
    ["data-live.json", '{"version":2,"liveCache":{"1":{}}}', /data-live/],
    ["export z EMDB", "č.;Obal;Titul;Rok\n1;x;Film;2000", /EMDB/],
    ["neúplný JSON", '{"movies":[{"title"', /nestiahol celý/],
    ["cudzí JSON", '{"format":"iny-program","version":1}', /Neznámy formát/],
    ["novšia verzia", '{"format":"filmy-csfd-export","version":9,"rows":[]}', /novšej verzie/],
    ["CSV s inými stĺpcami", "a,b,c,d\nx,y,z,w", /očakávané stĺpce/],
    ["prázdny súbor", "  ", /prázdny/],
    ["databáza bez filmov", '{"version":2,"movies":[]}', /žiadne filmy/]
  ];
  for (const [name, text, reason] of cases) {
    it(name, () => assert.throws(() => importText(text), reason));
  }

  it("tajný kľúč sa nedostane ani do chyby", () => {
    assert.throws(
      () => importText('{"format":"filmy-settings","version":1,"settings":{"tmdb":"tajne"}}'),
      (error: Error) => !error.message.includes("tajne")
    );
  });
});

describe("údaje o filme", () => {
  it("prevezme totožnosť, pôvodný pár a nič súkromné", () => {
    const [row] = load({ version: 2, movies: [MATRIX] }).rows;
    assert.deepEqual(row.directors, ["Lana Wachowski", "Lilly Wachowski"]);
    assert.deepEqual(row.cast, ["Keanu Reeves", "Carrie-Anne Moss"]);
    assert.equal(row.minutes, 136);
    assert.equal(row.filmyId, "9");
    assert.equal(row.csfdLink, "https://www.csfd.cz/film/9499-matrix/");
    assert.deepEqual(row.source, { csfdLink: row.csfdLink, csfdRating: "90%", imdbId: "", rtId: "" });
    assert.ok(!JSON.stringify(row).includes("Matrix.mkv"));
  });

  it("neplatný odkaz zahodí", () => {
    const [row] = load({
      movies: [{ ...MATRIX, _csfdUrl: "https://evilcsfd.cz/film/1/" }]
    }).rows;
    assert.deepEqual([row.csfdLink, row.csfdRating], ["", ""]);
  });

  it("hodnotenia", () => {
    assert.deepEqual(["78 %", "78", "", "150", "abc", "77,4%"].map(normalizeRating), ["78%", "78%", "", "", "", "77%"]);
  });
});

describe("rozpracovaná práca", () => {
  const candidate = {
    url: "https://www.csfd.cz/film/342222-ex-machina/",
    title: "Ex Machina",
    year: "2014",
    kind: "film",
    score: 91,
    verdict: "sure",
    evidence: [{ field: "director", state: "ok", text: "Réžia sedí" }]
  };

  it("záloha sa načíta späť bez straty", () => {
    const { rows } = load({ movies: [MATRIX, NEW_MOVIE] });
    Object.assign(rows[0], { needsReview: true, candidates: [candidate], evidence: candidate.evidence, imdbId: "tt0133093", rtId: "m/matrix", crossIds: { csfd: "9499", imdb: "tt0133093", foreign: { "csfd:1": { name: "Iný (1999)", tmdb: "5" } } } });
    Object.assign(rows[1], { status: "not_found", manual: true });
    const file = load(buildSessionBackup(rows, "data.json z Filmy", "full"));
    assert.deepEqual([file.label, file.scope], ["data.json z Filmy", "full"]);
    const withoutIds = (list: MovieRow[]) => JSON.parse(JSON.stringify(list.map((row) => ({ ...row, localId: "" }))));
    assert.deepEqual(withoutIds(file.rows), withoutIds(rows));
  });

  it("práca uložená staršou verziou sa obnoví; návrhy bez dôvodov sa zahodia", () => {
    const old = {
      fileName: "export.csv",
      rows: [
        { orderNumber: "9", tmdbId: "603", year: "1999", title: "Matrix", csfdLink: candidate.url, csfdRating: "77%", status: "matched",
          needsReview: true, candidates: [{ url: candidate.url, title: "Ex Machina", score: 60 }] },
        { orderNumber: "10", title: "Nový film", year: "2026", csfdLink: "", status: "loading" }
      ]
    };
    const { rows } = load(old);
    assert.equal(rows[0].needsReview, true);
    assert.deepEqual(rows[0].candidates, []);
    assert.equal(rows[1].status, undefined);
  });

  it("aktualizačný balíček sa dá otvoriť a upraviť", () => {
    const { rows } = load({ movies: [MATRIX, NEW_MOVIE] });
    rows[0].csfdLink = candidate.url;
    rows[0].csfdRating = "77%";
    const update = buildUpdatePackage(rows, "partial");
    const file = load(update);
    assert.deepEqual([file.label, file.scope, file.rows.length], ["Aktualizačný balíček", "single", 1]);
    assert.deepEqual(buildUpdatePackage(file.rows, file.scope).rows, update.rows);
  });
});

describe("pridanie ďalšieho súboru", () => {
  it("doplní nové filmy a nechá rozhodnutia", () => {
    const current = load({ movies: [MATRIX, NEW_MOVIE] }).rows;
    current[1].csfdLink = "https://www.csfd.cz/film/55-novy-film/";
    current[1].manual = true;
    const merged = mergeRows(
      current,
      load({ movies: [NEW_MOVIE, { id: 11, num: 11, title: "Tretí", year: 2025 }] }).rows
    );
    assert.deepEqual(merged.map((row) => row.title), ["Matrix", "Nový film", "Tretí"]);
    assert.equal(merged[1].csfdLink, "https://www.csfd.cz/film/55-novy-film/");
    assert.equal(merged[1].localId, current[1].localId);
  });

  it("nerozhodnutým filmom prevezme novšie hodnoty z databázy", () => {
    const current = load({ movies: [MATRIX] }).rows;
    current[0].evidence = [{ field: "id", state: "ok", text: "Potvrdzuje Wikidata" }];
    const [row] = mergeRows(current, load({ movies: [{ ...MATRIX, _csfdUrl: "https://www.csfd.cz/film/1-iny/", _pctCsfd: 40 }] }).rows);
    assert.equal(row.csfdLink, "https://www.csfd.cz/film/1-iny/");
    assert.equal(row.evidence, undefined, "dôvody patrili starému páru");
  });

  it("rovnaké číslo s iným filmom nespojí", () => {
    const merged = mergeRows(load({ movies: [MATRIX] }).rows, load({ movies: [{ num: 9, title: "Iný", year: 2000, tmdbId: 1 }] }).rows);
    assert.equal(merged.length, 2);
  });
});
