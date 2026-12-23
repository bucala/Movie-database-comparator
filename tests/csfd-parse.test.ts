import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractRating, parseFilmPage, parseSearchPage } from "../lib/csfd-parse.ts";
import { csfdIdFromUrl, csfdSearchUrl, csfdSlugTitle, isValidCsfdFilmUrl, normalizeCsfdUrl } from "../lib/csfd-url.ts";

function result(href: string, title: string, info: string, body = "") {
  return `<article class="article article-poster-50">
    <figure class="article-img"><a href="${href}" title="${title}"><img alt="${title}"></a></figure>
    <div class="article-content"><header class="article-header"><h3 class="film-title-nooverflow">
      <a href="${href}" class="film-title-name">${title}</a>
      <span class="film-title-info">${info}</span></h3></header>${body}</div></article>`;
}

const SEARCH = `<html><head><title>Výsledky vyhledávání: "matrix" | ČSFD.cz</title></head><body>
  <section class="main-box"><div class="box main-movies"><div class="box-content">
    ${result("/film/9499-matrix/prehled/", "Matrix", '<span class="info">(1999)</span>', `
      <p class="film-origins-genres"><span class="info"><span class="info-country">USA</span>, Akční / Sci-Fi</span></p>
      <p class="film-creators">Režie: <a href="/tvurce/3112-lilly-wachowski/">Lilly Wachowski</a>, <a href="/tvurce/3113-lana-wachowski/">Lana Wachowski</a></p>
      <p class="film-creators">Hrají: <a href="/tvurce/46-keanu-reeves/">Keanu Reeves</a></p>`)}
    ${result("/film/137291-trixxx/prehled/", "Trixxx", '<span class="info">(1999)</span>', '<span class="search-name">(Mátrixxx)</span>')}
    ${result("/film/799868-matrix/prehled/", "Matrix", '<span class="info">(2019)</span> <span class="info">(divadelní záznam)</span>')}
    ${result("/film/9499-matrix/komentare/", "Matrix", '<span class="info">(1999)</span>')}
  </div></div></section>
  <section class="main-box"><div class="box main-series"><div class="box-content">
    ${result("/film/72014-matrix/prehled/", "Matrix", '<span class="info">(1993)</span> <span class="info">(seriál)</span>')}
    ${result("/film/327536-cesky-zurnal/134498-matrix-ab/prehled/", "Matrix AB", '<span class="info">(2015)</span> <span class="info">(epizoda)</span>')}
  </div></div></section>
  <section class="main-box"><div class="box main-authors"><article><a href="/tvurce/1-x/">Matrix Novák</a></article></div></section></body></html>`;

const FILM = `<html><head><link rel="canonical" href="https://www.csfd.cz/film/535121-na-spatne-strane/prehled/">
  <script type="application/ld+json">{"@type":"Movie","duration":"PT159M","dateCreated":"2018","director":[{"name":"S. Craig Zahler"}],"actor":[{"name":"Mel Gibson"}]}</script></head>
  <body><div class="film-header-name"><h1> Na špatné straně </h1><ul class="film-names">
    <li><img alt="USA"> Dragged Across Concrete <span class="normal"><a class="more">více</a></span></li>
    <li class="more-names hidden"><img alt="Kanada"> Dragged Across Concrete</li>
    <li class="more-names hidden"><img alt="Slovensko"> Na zlej strane</li></ul></div>
  <div class="film-rating-average"> 72% </div>
  <div class="origin">USA / Kanada <span class="bullet"></span> <span>2018 <span class="bullet"></span></span> 159 min</div>
  <div class="creators"><div><h4>Režie:</h4> <a href="/tvurce/87470-s-craig-zahler/">S. Craig Zahler</a></div>
    <div><h4>Hudba:</h4> <a href="/tvurce/1-jiny/">Jiný Člověk</a></div>
    <div><h4>Hrají:</h4> <a href="/tvurce/1-mel-gibson/">Mel Gibson</a>, <a href="/tvurce/2012-vince-vaughn/">Vince Vaughn</a></div></div>
  </body></html>`;

describe("výsledky hľadania na ČSFD", () => {
  it("prečíta názov, rok, typ, réžiu, hercov a ďalší názov", () => {
    const films = parseSearchPage(SEARCH);
    assert.deepEqual(films.map((f) => [f.url, f.year, f.kind]), [
      ["https://www.csfd.cz/film/9499-matrix/", "1999", "film"],
      ["https://www.csfd.cz/film/137291-trixxx/", "1999", "film"],
      ["https://www.csfd.cz/film/799868-matrix/", "2019", "other"],
      ["https://www.csfd.cz/film/72014-matrix/", "1993", "series"]
    ]);
    assert.deepEqual(films[0].directors, ["Lilly Wachowski", "Lana Wachowski"]);
    assert.deepEqual(films[0].cast, ["Keanu Reeves"]);
    assert.deepEqual(films[1].altTitles, ["Mátrixxx"]);
    assert.equal(films[1].directors, undefined);
  });

  it("vystačí si aj s jednoduchým zoznamom odkazov a prázdnou stránkou", () => {
    const films = parseSearchPage('<ul><li><a href="/film/1731626-potopa/prehled/">Potopa</a> 2025</li></ul>');
    assert.deepEqual(films, [{ url: "https://www.csfd.cz/film/1731626-potopa/", title: "Potopa", year: "2025", kind: "film" }]);
    assert.deepEqual(parseSearchPage('<a href="/tvurce/123-jan-novak/">Jan Novák</a>'), []);
  });
});

describe("stránka filmu na ČSFD", () => {
  it("prečíta všetko potrebné na overenie totožnosti", () => {
    assert.deepEqual(parseFilmPage(FILM, "https://www.csfd.cz/film/535121/"), {
      url: "https://www.csfd.cz/film/535121-na-spatne-strane/",
      title: "Na špatné straně",
      year: "2018",
      kind: "film",
      altTitles: ["Dragged Across Concrete", "Na zlej strane"],
      directors: ["S. Craig Zahler"],
      cast: ["Mel Gibson", "Vince Vaughn"],
      minutes: 159,
      rating: "72%",
      fromPage: true
    });
  });

  it("pri zmene vzhľadu použije štruktúrované údaje", () => {
    const film = parseFilmPage(FILM.replace(/<div class="(origin|creators)">[\s\S]*?<\/div>\s*(?=<div|<\/body)/g, ""), "https://www.csfd.cz/film/535121/");
    assert.equal(film?.year, "2018");
    assert.equal(film?.minutes, 159);
    assert.deepEqual(film?.directors, ["S. Craig Zahler"]);
  });

  it("hodnotenie číta iba ako platné percentá", () => {
    assert.equal(extractRating('<div class="film-rating-average average-big"> 64% </div>'), "64%");
    assert.equal(extractRating('<div class="film-rating-average">?</div>'), null);
    assert.equal(parseFilmPage("<html><body>nič</body></html>", "https://www.csfd.cz/film/1/"), null);
  });
});

describe("adresy ČSFD", () => {
  it("skráti odkaz na film a zachová epizódu", () => {
    assert.equal(normalizeCsfdUrl("/film/1731626-potopa/prehled/"), "https://www.csfd.cz/film/1731626-potopa/");
    assert.equal(normalizeCsfdUrl("https://www.csfd.cz/film/1731626-potopa/komentare/"), "https://www.csfd.cz/film/1731626-potopa/");
    assert.equal(normalizeCsfdUrl("https://www.csfd.sk/film/9499-matrix/recenzie/"), "https://www.csfd.cz/film/9499-matrix/");
    assert.equal(
      normalizeCsfdUrl("https://www.csfd.cz/film/327536-cesky-zurnal/134498-matrix-ab/prehled/"),
      "https://www.csfd.cz/film/327536-cesky-zurnal/134498-matrix-ab/"
    );
    assert.equal(normalizeCsfdUrl("https://www.csfd.cz/hledat/?q=test"), "https://www.csfd.cz/hledat/?q=test");
  });

  it("vytiahne číslo a názov z adresy", () => {
    assert.equal(csfdIdFromUrl("https://www.csfd.cz/film/372802-poslove/prehled/"), "372802");
    assert.equal(csfdIdFromUrl("https://www.csfd.cz/film/9499/"), "9499");
    assert.equal(csfdIdFromUrl("https://www.csfd.cz/film/327536-cesky-zurnal/134498-matrix-ab/"), "134498");
    assert.equal(csfdIdFromUrl(""), "");
    assert.equal(csfdSlugTitle("https://www.csfd.cz/film/264660-ex-machina/prehled/"), "ex machina");
  });

  it("overí odkaz a zakóduje hľadanie", () => {
    assert.equal(isValidCsfdFilmUrl("https://www.csfd.cz/film/9499-matrix/prehled/"), true);
    assert.equal(isValidCsfdFilmUrl("https://www.csfd.sk/film/9499-matrix/"), true);
    assert.equal(isValidCsfdFilmUrl("https://evil.com/film/1/"), false);
    assert.equal(isValidCsfdFilmUrl("https://evilcsfd.cz/film/1/"), false);
    assert.equal(isValidCsfdFilmUrl("http://www.csfd.cz/film/1/"), false);
    assert.equal(isValidCsfdFilmUrl("matrix"), false);
    assert.equal(csfdSearchUrl("Kdo chce zabít Jessii?"), "https://www.csfd.cz/hledat/?q=Kdo%20chce%20zab%C3%ADt%20Jessii%3F");
  });
});
