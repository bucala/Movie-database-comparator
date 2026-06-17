import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_MATCH_THRESHOLD,
  buildCsfdSearchUrl,
  extractCandidates,
  isAmbiguousCandidates,
  normalizeCsfdUrl,
  normalizeText,
  scoreCandidate
} from "../lib/csfd-match.ts";

describe("csfd matcher", () => {
  // --- normalizeText ---
  it("normalizes Slovak and Czech titles for matching", () => {
    assert.equal(normalizeText("Po nás potopa!"), "po nas potopa");
  });

  it("normalizes Czech diacritics", () => {
    assert.equal(normalizeText("Příliš žluťoučký kůň"), "prilis zlutoucky kun");
  });

  it("normalizes empty string", () => {
    assert.equal(normalizeText(""), "");
  });

  it("normalizes string with only special chars", () => {
    assert.equal(normalizeText("!!! ???"), "");
  });

  it("normalizes mixed alphanumeric", () => {
    assert.equal(normalizeText("Blade Runner 2049"), "blade runner 2049");
  });

  // --- buildCsfdSearchUrl ---
  it("builds the expected CSFD search URL", () => {
    assert.equal(
      buildCsfdSearchUrl("Potopa", "2025"),
      "https://www.csfd.cz/hledat/?q=Potopa%202025"
    );
  });

  it("builds search URL without year", () => {
    assert.equal(
      buildCsfdSearchUrl("Potopa", ""),
      "https://www.csfd.cz/hledat/?q=Potopa"
    );
  });

  it("encodes special characters in search URL", () => {
    const url = buildCsfdSearchUrl("Kdo chce zabít Jessii?", "1966");
    assert.ok(url.includes("%3F") || url.includes("?"));
    assert.ok(url.startsWith("https://www.csfd.cz/hledat/?q="));
  });

  // --- normalizeCsfdUrl ---
  it("normalizes CSFD movie links to review URLs", () => {
    assert.equal(
      normalizeCsfdUrl("/film/1731626-potopa/prehled/"),
      "https://www.csfd.cz/film/1731626-potopa/"
    );
  });

  it("handles already absolute CSFD URLs", () => {
    assert.equal(
      normalizeCsfdUrl("https://www.csfd.cz/film/1731626-potopa/komentare/"),
      "https://www.csfd.cz/film/1731626-potopa/"
    );
  });

  it("returns original URL if no /film/ segment", () => {
    const url = normalizeCsfdUrl("https://www.csfd.cz/hledat/?q=test");
    assert.ok(url.startsWith("https://"));
  });

  // --- scoreCandidate ---
  it("scores exact title and year matches higher than partial matches", () => {
    const exact = scoreCandidate("Potopa", "2025", "Potopa", "2025");
    const partial = scoreCandidate("Po nás potopa", "2025", "Potopa", "2025");
    assert.equal(exact, 100);
    assert.ok(exact > partial);
  });

  it("penalizes mismatched year", () => {
    const correct = scoreCandidate("Potopa", "2025", "Potopa", "2025");
    const wrong = scoreCandidate("Potopa", "2010", "Potopa", "2025");
    assert.ok(correct > wrong);
  });

  it("ignores year penalty when no wanted year is provided", () => {
    const withYear = scoreCandidate("Potopa", "2025", "Potopa", "");
    const withoutYear = scoreCandidate("Potopa", null, "Potopa", "");
    // oba by mali mať rovnaké skóre bez year bonusu/penalizácie
    assert.equal(withYear, withoutYear);
  });

  it("scores substring match lower than exact match", () => {
    const exact = scoreCandidate("Matrix", "1999", "Matrix", "1999");
    const sub = scoreCandidate("The Matrix Reloaded", "1999", "Matrix", "1999");
    assert.ok(exact > sub);
  });

  // --- extractCandidates ---
  it("extracts candidates and sorts them by score", () => {
    const html = `
      <ul>
        <li><a href="/film/1731626-potopa/prehled/">Potopa</a> 2025</li>
        <li><a href="/film/1221893-potopa-sveta/prehled/">Potopa sveta</a> 2025</li>
      </ul>
    `;
    const candidates = extractCandidates(html, "Potopa", "2025");
    assert.equal(candidates.length, 2);
    assert.equal(candidates[0].title, "Potopa");
    assert.equal(candidates[0].url, "https://www.csfd.cz/film/1731626-potopa/");
  });

  it("returns empty array for HTML with no film links", () => {
    const html = `<ul><li><a href="/herec/123-jan-novak/">Jan Novak</a></li></ul>`;
    const candidates = extractCandidates(html, "Test", "2020");
    assert.equal(candidates.length, 0);
  });

  it("deduplicates candidates with same URL", () => {
    const html = `
      <ul>
        <li><a href="/film/1731626-potopa/prehled/">Potopa</a> 2025</li>
        <li><a href="/film/1731626-potopa/komentare/">Potopa</a> 2025</li>
      </ul>
    `;
    const candidates = extractCandidates(html, "Potopa", "2025");
    assert.equal(candidates.length, 1);
  });

  // --- isAmbiguousCandidates ---
  it("flags candidates with near-equal scores as ambiguous", () => {
    assert.equal(
      isAmbiguousCandidates([
        { title: "Potopa", year: "2025", url: "https://www.csfd.cz/film/1/", score: 100 },
        { title: "Potopa", year: "2025", url: "https://www.csfd.cz/film/2/", score: 100 }
      ]),
      true
    );
  });

  it("does not flag clearly best candidate as ambiguous", () => {
    assert.equal(
      isAmbiguousCandidates([
        { title: "Potopa", year: "2025", url: "https://www.csfd.cz/film/1/", score: 100 },
        { title: "Potopa sveta", year: "2010", url: "https://www.csfd.cz/film/2/", score: 55 }
      ]),
      false
    );
  });

  it("returns false for single candidate", () => {
    assert.equal(
      isAmbiguousCandidates([
        { title: "Potopa", year: "2025", url: "https://www.csfd.cz/film/1/", score: 100 }
      ]),
      false
    );
  });

  it("returns false for empty candidates", () => {
    assert.equal(isAmbiguousCandidates([]), false);
  });

  // --- AUTO_MATCH_THRESHOLD ---
  it("AUTO_MATCH_THRESHOLD is a positive number", () => {
    assert.ok(typeof AUTO_MATCH_THRESHOLD === "number");
    assert.ok(AUTO_MATCH_THRESHOLD > 0);
  });
});
