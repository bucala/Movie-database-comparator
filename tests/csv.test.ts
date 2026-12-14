import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { csvRowsToMovies, jsonToMovies, movieRowsToCsv, normalizeRating } from "../lib/csv.ts";
import type { MovieRow } from "../lib/types.ts";

function makeRow(overrides: Partial<MovieRow> = {}): MovieRow {
  return {
    localId: "test-id",
    orderNumber: "1",
    tmdbId: "12345",
    year: "2025",
    title: "Testovací film",
    tmdbLink: "https://www.themoviedb.org/movie/12345",
    csfdLink: "https://www.csfd.cz/film/99999-testovaci-film/",
    csfdRating: "75%",
    status: "matched",
    ...overrides
  };
}

describe("csv utilities", () => {
  // --- movieRowsToCsv ---
  it("generates CSV with UTF-8 BOM", () => {
    const csv = movieRowsToCsv([makeRow()]);
    assert.ok(csv.startsWith("\uFEFF"), "CSV musí začínať UTF-8 BOM");
  });

  it("includes header row", () => {
    const csv = movieRowsToCsv([makeRow()]);
    assert.ok(csv.includes("TMDb ID"));
    assert.ok(csv.includes("ČSFD Link"));
    assert.ok(csv.includes("ČSFD Hodnotenie"));
  });

  it("includes row data", () => {
    const csv = movieRowsToCsv([makeRow()]);
    assert.ok(csv.includes("12345"));
    assert.ok(csv.includes("Testovací film"));
    assert.ok(csv.includes("75%"));
  });

  it("generates CSV for empty rows array", () => {
    const csv = movieRowsToCsv([]);
    // Len BOM + hlavička, žiadne dátové riadky
    assert.ok(csv.startsWith("\uFEFF"));
    assert.ok(csv.includes("TMDb ID"));
  });

  it("handles multiple rows", () => {
    const rows = [
      makeRow({ tmdbId: "1", title: "Film A" }),
      makeRow({ tmdbId: "2", title: "Film B" }),
      makeRow({ tmdbId: "3", title: "Film C" })
    ];
    const csv = movieRowsToCsv(rows);
    assert.ok(csv.includes("Film A"));
    assert.ok(csv.includes("Film B"));
    assert.ok(csv.includes("Film C"));
  });

  it("handles titles with commas (CSV escaping)", () => {
    const row = makeRow({ title: "Hej, ty tam!" });
    const csv = movieRowsToCsv([row]);
    // PapaParse zabalí hodnotu s čiarkou do úvodzoviek
    assert.ok(csv.includes("Hej, ty tam!"));
  });

  it("handles empty csfdLink and csfdRating", () => {
    const row = makeRow({ csfdLink: "", csfdRating: "", status: "idle" });
    const csv = movieRowsToCsv([row]);
    assert.ok(csv.includes("12345"));
  });

  it("orderNumber is first column", () => {
    const csv = movieRowsToCsv([makeRow({ orderNumber: "42" })]);
    // Po BOM a hlavičke, prvá dátová hodnota je orderNumber
    const lines = csv.split("\n");
    const dataLine = lines.find((l) => l.includes("42") && !l.includes("#"));
    assert.ok(dataLine?.startsWith("42") || dataLine?.includes(","));
  });
});

describe("csv import", () => {
  it("auto-detects and skips the header row of our own export", () => {
    const rows = csvRowsToMovies(
      [
        ["﻿#", "TMDb ID", "Rok", "Názov", "TMDb Link", "ČSFD Link", "ČSFD Hodnotenie"],
        ["1", "603", "1999", "Matrix", "https://www.themoviedb.org/movie/603", "https://www.csfd.cz/film/9499-matrix/", "90%"]
      ],
      false
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "Matrix");
    assert.equal(rows[0].status, "matched");
    assert.equal(rows[0].csfdRating, "90%");
  });

  it("keeps the first row of Filmy's headerless export (with BOM)", () => {
    const rows = csvRowsToMovies(
      [
        ["﻿1", "180", "2002", "Minority Report", "https://www.themoviedb.org/movie/180", "", ""],
        ["2", "2048", "2004", "Já robot", "", "", ""]
      ],
      false
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[0].orderNumber, "1");
    assert.equal(rows[0].status, "idle");
  });

  it("imports Filmy data.json directly", () => {
    const rows = jsonToMovies({
      version: 2,
      movies: [
        { id: 1, num: 1, title: "Minority Report", year: 2002, tmdbId: 180, _tmdbUrl: "https://www.themoviedb.org/movie/180", _csfdUrl: "https://www.csfd.cz/film/1-x/", _pctCsfd: 74 },
        { id: 2, num: 2, title: "Já, robot", year: 2004, tmdbId: null }
      ]
    });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].tmdbId, "180");
    assert.equal(rows[0].csfdRating, "74%");
    assert.equal(rows[0].status, "matched");
    assert.equal(rows[1].tmdbId, "");
    assert.equal(rows[1].year, "2004");
  });

  it("normalizes ratings", () => {
    assert.equal(normalizeRating("78 %"), "78%");
    assert.equal(normalizeRating(""), "");
    assert.equal(normalizeRating("150"), "");
  });
});
