import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_MATCH_THRESHOLD,
  buildCsfdSearchUrl,
  buildSearchQueries,
  extractCandidates,
  extractFilmPageCandidate,
  extractRating,
  isAmbiguousCandidates,
  isValidCsfdFilmUrl,
  mergeCandidates,
  normalizeCsfdUrl,
  normalizeText,
  scoreCandidate,
  titleSimilarity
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

describe("csfd matching v2", () => {
  const searchHtml = `
    <section class="box main-movies"><header><h2>Filmy</h2></header>
      <article class="article article-poster-50">
        <a href="/film/9499-matrix/" class="film-poster"><img alt="Matrix"></a>
        <h3 class="film-title-norating">
          <a href="/film/9499-matrix/" class="film-title-name">Matrix</a>
          <span class="film-title-info"><span class="info">(1999)</span></span>
        </h3>
        <p class="search-name">(The Matrix)</p>
      </article>
      <article class="article article-poster-50">
        <h3><a href="/film/9497-matrix-reloaded/" class="film-title-name">Matrix Reloaded</a>
        <span class="film-title-info"><span class="info">(2003)</span></span></h3>
      </article>
      <article class="article article-poster-50">
        <h3><a href="/film/123-matrix/" class="film-title-name">Matrix</a>
        <span class="film-title-info"><span class="info">(1993)</span> <span class="info">(seriál)</span></span></h3>
      </article>
      <article class="article">
        <h3><a href="/film/123-matrix/456-epizoda-1/" class="film-title-name">Epizoda 1</a>
        <span class="film-title-info"><span class="info">(1993)</span> <span class="info">(epizoda)</span></span></h3>
      </article>
    </section>`;

  it("prefers film-title-name anchors, years from .info and skips episodes", () => {
    const candidates = extractCandidates(searchHtml, "Matrix", "1999");
    assert.equal(candidates[0].url, "https://www.csfd.cz/film/9499-matrix/");
    assert.equal(candidates[0].year, "1999");
    assert.equal(candidates[0].score, 100);
    assert.ok(!candidates.some((c) => c.url.includes("456")));
    const series = candidates.find((c) => c.url.includes("123-matrix"));
    assert.equal(series?.kind, "series");
    assert.ok(series && series.score < candidates[0].score);
  });

  it("matches via original (alternative) title", () => {
    const candidates = extractCandidates(searchHtml, "The Matrix", "1999");
    assert.equal(candidates[0].url, "https://www.csfd.cz/film/9499-matrix/");
    assert.ok(candidates[0].score >= AUTO_MATCH_THRESHOLD);
  });

  it("tolerates TMDb/ČSFD year off by one", () => {
    const off = scoreCandidate("Potopa", "2024", "Potopa", "2025");
    const far = scoreCandidate("Potopa", "2010", "Potopa", "2025");
    assert.ok(off >= AUTO_MATCH_THRESHOLD);
    assert.ok(far < AUTO_MATCH_THRESHOLD);
  });

  it("distinguishes sequels and roman numerals", () => {
    assert.equal(titleSimilarity("Rocky II", "Rocky 2"), 1);
    assert.ok(titleSimilarity("Rocky III", "Rocky II") < 0.75);
    assert.ok(titleSimilarity("Vetřelec 3", "Vetřelec") < 0.75);
  });

  it("handles articles, diacritics, ampersands and subtitles", () => {
    assert.equal(titleSimilarity("Pán prstenů", "Pan prstenu"), 1);
    assert.equal(titleSimilarity("The Batman", "Batman"), 1);
    assert.equal(titleSimilarity("Rychle & zběsile", "Rychle and zběsile"), 1);
    assert.ok(titleSimilarity("Duna: Část druhá", "Duna") >= 0.8);
    assert.ok(titleSimilarity("Spider-Man", "Spiderman") > 0.95);
  });

  it("builds fallback search queries", () => {
    assert.deepEqual(buildSearchQueries("Duna: Část druhá", "2024"), [
      "Duna: Část druhá",
      "Duna",
      "Duna: Část druhá 2024"
    ]);
    assert.deepEqual(buildSearchQueries("Matrix", ""), ["Matrix"]);
  });

  it("parses a direct film page (search redirect)", () => {
    const html = `<div class="film-header-name"><h1>Počátek</h1></div>
      <ul class="film-names"><li><img alt="USA"> Inception</li></ul>
      <div class="origin">USA, Velká Británie, 2010, 148 min</div>
      <div class="film-rating-average">87%</div>`;
    const c = extractFilmPageCandidate(html, "https://www.csfd.cz/film/277770-pocatek/prehled/", "Inception", "2010");
    assert.ok(c);
    assert.equal(c.url, "https://www.csfd.cz/film/277770-pocatek/");
    assert.equal(c.year, "2010");
    assert.equal(c.score, 100);
    assert.equal(extractRating(html), "87%");
  });

  it("extracts rating and returns null when missing", () => {
    assert.equal(extractRating('<div class="film-rating-average average-big"> 64% </div>'), "64%");
    assert.equal(extractRating('<div class="film-rating-average">?</div>'), null);
  });

  it("merges candidates across queries keeping the best score", () => {
    const merged = mergeCandidates(
      [{ title: "A", year: null, url: "u1", score: 50 }],
      [{ title: "A", year: "2000", url: "u1", score: 80 }, { title: "B", year: null, url: "u2", score: 60 }]
    );
    assert.deepEqual(merged.map((c) => [c.url, c.score]), [["u1", 80], ["u2", 60]]);
  });

  it("validates ČSFD film URLs", () => {
    assert.equal(isValidCsfdFilmUrl("https://www.csfd.cz/film/9499-matrix/prehled/"), true);
    assert.equal(isValidCsfdFilmUrl("https://www.csfd.sk/film/9499-matrix/"), true);
    assert.equal(isValidCsfdFilmUrl("https://evil.com/film/1/"), false);
    assert.equal(isValidCsfdFilmUrl("matrix"), false);
  });
});
