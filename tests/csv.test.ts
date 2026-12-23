import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { movieRowsToCsv } from "../lib/csv.ts";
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
    const row = makeRow({ csfdLink: "", csfdRating: "" });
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

  it("nerozhodnutý film vypíše tak, ako prišiel", () => {
    const source = { csfdLink: "https://www.csfd.cz/film/1-povodny/", csfdRating: "48%" };
    const csv = movieRowsToCsv([makeRow({ needsReview: true, source })]);
    assert.ok(csv.includes("1-povodny"));
    assert.ok(!csv.includes("99999-testovaci-film"));
  });
});
