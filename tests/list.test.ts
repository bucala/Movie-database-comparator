import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importText } from "../lib/import.ts";
import { listRows, type ListOptions } from "../lib/list.ts";
import { changeNote, countRows, firstView, splitCandidates, STATE_ORDER, stateOf } from "../lib/rows.ts";
import type { CsfdCandidate, MovieRow } from "../lib/types.ts";

const link = (id: number, slug: string) => `https://www.csfd.cz/film/${id}-${slug}/`;
const { rows } = importText(
  JSON.stringify({
    version: 2,
    movies: [
      { id: 10, num: 10, title: "Žítkovské bohyně", year: 2024, director: "Zdeněk Jiráský", tmdbId: 5 },
      { id: 9, num: 9, title: "Matrix", year: 1999, tmdbId: 603, _csfdUrl: link(9499, "matrix"), _pctCsfd: 90 },
      { id: 697, num: 697, title: "Ex Machina", year: 2015, tmdbId: 264660, _csfdUrl: link(372802, "poslove"), _pctCsfd: 48 },
      { id: 3, num: 3, title: "Čarodějky", year: 1996, _csfdUrl: link(1, "carodejky"), _pctCsfd: 61 },
      { id: 4, num: 4, title: "Duna", year: 2021, _csfdUrl: link(2, "duna") }
    ]
  })
);
const titles = (change: Partial<ListOptions>) =>
  listRows(rows, { search: "", filter: "all", sort: "order", descending: false, ...change }).map((row) => row.title);

describe("zoznam filmov", () => {
  it("radí podľa čísla, slovenskej abecedy a prázdne hodnoty dáva vždy na koniec", () => {
    assert.deepEqual(titles({}), ["Čarodějky", "Duna", "Matrix", "Žítkovské bohyně", "Ex Machina"]);
    assert.deepEqual(titles({ sort: "title" }), ["Čarodějky", "Duna", "Ex Machina", "Matrix", "Žítkovské bohyně"]);
    assert.deepEqual(titles({ sort: "rating" }), ["Ex Machina", "Čarodějky", "Matrix", "Žítkovské bohyně", "Duna"]);
    assert.deepEqual(titles({ sort: "rating", descending: true }), [
      "Matrix",
      "Čarodějky",
      "Ex Machina",
      "Žítkovské bohyně",
      "Duna"
    ]);
    assert.deepEqual(titles({ sort: "state" }).slice(0, 2), ["Žítkovské bohyně", "Ex Machina"], "najprv čo treba riešiť");
  });

  it("hľadá bez diakritiky podľa názvu, réžie, roku, čísla aj ID", () => {
    assert.deepEqual(titles({ search: "zitkovske" }), ["Žítkovské bohyně"]);
    assert.deepEqual(titles({ search: "JIRÁSKÝ 2024" }), ["Žítkovské bohyně"]);
    assert.deepEqual(titles({ search: "#9" }), ["Matrix"]);
    assert.deepEqual(titles({ search: "372802" }), ["Ex Machina"]);
    assert.deepEqual(titles({ search: "matrix 2003" }), []);
  });

  it("filtruje podľa hodnotenia a podozrenia", () => {
    assert.deepEqual(titles({ filter: "high" }), ["Matrix"]);
    assert.deepEqual(titles({ filter: "mid" }), ["Čarodějky"]);
    assert.deepEqual(titles({ filter: "low" }), ["Ex Machina"]);
    assert.deepEqual(titles({ filter: "unrated" }), ["Duna"]);
    assert.deepEqual(titles({ filter: "suspicious" }), ["Ex Machina"]);
  });

  it("podozrivý je aj film so zlým rokom, nie však ten, ktorý už čaká na rozhodnutie", () => {
    const [bohyne, matrix, exMachina] = rows;
    const list = [bohyne, { ...matrix, crossIds: { csfd: "9499", year: "2003" } }, { ...exMachina, needsReview: true }];
    const found = listRows(list, { search: "", filter: "suspicious", sort: "order", descending: false });
    assert.deepEqual(found.map((row) => row.title), ["Matrix"]);
  });
});

describe("fronty", () => {
  it("spočíta filmy a otvorí prvú, v ktorej je čo robiť", () => {
    assert.deepEqual(countRows(rows, true), {
      decide: 0,
      missing: 1,
      changed: 0,
      paired: 4,
      all: 5,
      fill: 2,
      package: 0,
      unchecked: 4,
      suspicious: 1
    });
    assert.equal(countRows(rows, false).fill, 1);
    assert.equal(firstView(rows), "missing");
    assert.equal(firstView(rows.map((row, i): MovieRow => ({ ...row, needsReview: i === 0 }))), "decide");
    assert.equal(firstView(rows.filter((row) => row.csfdLink)), "all");
  });

  it("terajší pár neponúka druhýkrát medzi návrhmi", () => {
    const film = (id: number) => ({ url: link(id, "x"), title: "X" }) as CsfdCandidate;
    const exMachina = rows.find((row) => row.title === "Ex Machina")!;
    const split = splitCandidates({ ...exMachina, candidates: [film(342222), film(372802)] });
    assert.equal(split.current?.url, link(372802, "x"));
    assert.deepEqual(split.suggestions.map((item) => item.url), [link(342222, "x")]);
    assert.equal(splitCandidates({ ...rows[0], candidates: [film(1)] }).suggestions.length, 1);
  });
});

describe("stav v tabuľke", () => {
  const [bohyne, matrix, exMachina] = rows;
  const label = (row: MovieRow) => stateOf(row).label;

  it("povie, čo s filmom je, a dôvod uvedie iba tam, kde treba konať", () => {
    assert.ok(rows.every((row) => STATE_ORDER.includes(label(row))));
    assert.deepEqual(stateOf(matrix), { label: "Spárované", tone: "ok" });
    assert.deepEqual(stateOf(exMachina), { label: "Podozrivé", tone: "warn", note: "Odkaz vedie na „poslove“" });
    assert.equal(label({ ...matrix, evidence: [] }), "Overené");
    assert.equal(label({ ...exMachina, manual: true }), "Určené ručne");
    assert.equal(label({ ...exMachina, needsReview: true }), "Rozhodnúť");
    assert.equal(label(bohyne), "Bez ČSFD");
    assert.equal(label({ ...bohyne, status: "not_found" }), "Nenájdené");
    assert.equal(label({ ...bohyne, manual: true }), "Nie je na ČSFD");
    assert.deepEqual(stateOf({ ...bohyne, status: "error", message: "Server neodpovedá." }), {
      label: "Chyba",
      tone: "bad",
      note: "Server neodpovedá."
    });
  });

  it("pri zmene ukáže, čo bolo vo Filmy predtým", () => {
    assert.equal(changeNote(exMachina), null);
    assert.equal(changeNote({ ...bohyne, csfdLink: link(7, "zitkovske-bohyne") }), "Nový pár");
    assert.equal(changeNote({ ...exMachina, csfdLink: link(342222, "ex-machina"), csfdRating: "77%" }), "Predtým: poslove, 48%");
    assert.equal(changeNote({ ...matrix, csfdRating: "91%" }), "Hodnotenie predtým 90%");
    assert.equal(changeNote({ ...exMachina, csfdLink: "", csfdRating: "", manual: true }), "Odstráni sa: poslove, 48%");
  });
});
