import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { CsfdBusyError, csfdGet, resetCsfdCookies, resetCsfdPace } from "../lib/csfd-fetch.ts";
import { clearCsfdCaches, matchFilm, readFilm } from "../lib/csfd-service.ts";
import { createPacer } from "../lib/pace.ts";
import type { WantedFilm } from "../lib/types.ts";
import { mockHttps, restoreHttps } from "./mock-https.ts";

type Page = { id: number; title: string; year: number; director: string; actors?: string[]; minutes?: number; rating?: number; names?: string[]; type?: string };

const link = (kind: string, name: string) => `<a href="/${kind}/1-x/">${name}</a>`;

function filmHtml(p: Page) {
  return `<link rel="canonical" href="https://www.csfd.cz/film/${p.id}-slug/prehled/">
    <div class="film-header-name"><h1>${p.title}</h1>${p.type ? `<span class="type">(${p.type})</span>` : ""}
    <ul class="film-names">${(p.names ?? []).map((n) => `<li><img> ${n}</li>`).join("")}</ul></div>
    <div class="film-rating-average">${p.rating ? `${p.rating}%` : "?"}</div>
    <div class="origin">USA <span>${p.year}</span> ${p.minutes ?? 100} min</div>
    <div class="creators"><div><h4>Režie:</h4> ${link("tvurce", p.director)}</div>
    <div><h4>Hrají:</h4> ${(p.actors ?? []).map((a) => link("tvurce", a)).join(", ")}</div></div>`;
}

function searchHtml(pages: Page[]) {
  return `<title>Výsledky vyhledávání</title>${pages
    .map(
      (p) => `<article><h3><a href="/film/${p.id}-slug/prehled/" class="film-title-name">${p.title}</a>
        <span class="film-title-info"><span class="info">(${p.year})</span>${p.type ? ` <span class="info">(${p.type})</span>` : ""}</span></h3>
        <p class="film-creators">Režie: ${link("tvurce", p.director)}</p></article>`
    )
    .join("")}`;
}

/** Falošná ČSFD: filmy podľa čísla a výsledky podľa hľadaného textu. */
function fakeCsfd(films: Page[], searches: Record<string, number[]> = {}) {
  return mockHttps((path) => {
    const id = Number(path.match(/^\/film\/(\d+)/)?.[1]);
    if (id) {
      const film = films.find((f) => f.id === id);
      return film ? { status: 200, body: filmHtml(film) } : { status: 404, body: "404" };
    }
    const query = new URLSearchParams(path.split("?")[1]).get("q") ?? "";
    return { status: 200, body: searchHtml((searches[query] ?? []).map((n) => films.find((f) => f.id === n)!)) };
  });
}

beforeEach(() => {
  clearCsfdCaches();
  resetCsfdCookies();
  resetCsfdPace(0);
});
afterEach(restoreHttps);

const venom: WantedFilm = { title: "Venom", year: "2005", directors: ["Jim Gillespie"], minutes: 85 };

describe("párovanie s čo najmenším počtom stránok ČSFD", () => {
  it("s ID z Wikidata stačí jedna stránka", async () => {
    const calls = fakeCsfd([{ id: 7, title: "Venom", year: 2005, director: "Jim Gillespie", minutes: 87, rating: 44 }]);
    const result = await matchFilm({ ...venom, csfdId: "7" }, true);
    assert.equal(result.verdict, "sure");
    assert.equal(result.candidates[0].rating, "44%");
    assert.equal(result.pages, 1);
    assert.equal(calls.length, 1);
  });

  it("bez neho jedno hľadanie a jedna stránka; druhýkrát už nič", async () => {
    const films: Page[] = [
      { id: 1, title: "Venom", year: 2018, director: "Ruben Fleischer", rating: 63 },
      { id: 2, title: "Venom", year: 2005, director: "Jim Gillespie", minutes: 87, rating: 44 }
    ];
    const calls = fakeCsfd(films, { Venom: [1, 2] });
    const first = await matchFilm(venom, true);
    assert.equal(first.verdict, "sure");
    assert.equal(first.candidates[0].url, "https://www.csfd.cz/film/2-slug/");
    assert.equal(first.candidates[0].rating, "44%");
    assert.equal(first.pages, 2);

    const again = await matchFilm(venom, true);
    assert.equal(again.pages, 0);
    assert.equal(calls.length, 2);
  });

  it("bez hodnotenia ušetrí aj stránku filmu", async () => {
    fakeCsfd([{ id: 2, title: "Venom", year: 2005, director: "Jim Gillespie" }], { Venom: [2] });
    assert.equal((await matchFilm(venom, false)).pages, 1);
  });

  it("zlé ID z Wikidata neprijme a film nájde hľadaním", async () => {
    fakeCsfd(
      [
        { id: 5, title: "Úplne iný film", year: 1990, director: "Niekto Iný" },
        { id: 2, title: "Venom", year: 2005, director: "Jim Gillespie", minutes: 87 }
      ],
      { Venom: [2] }
    );
    const result = await matchFilm({ ...venom, csfdId: "5" }, true);
    assert.equal(result.verdict, "sure");
    assert.equal(result.candidates[0].url, "https://www.csfd.cz/film/2-slug/");
  });

  it("iný preklad názvu overí na stránke filmu", async () => {
    fakeCsfd(
      [{ id: 9, title: "Skokan", year: 2008, director: "Doug Liman", minutes: 88, names: ["Jumper"], rating: 58 }],
      { Jumper: [9] }
    );
    const result = await matchFilm({ title: "Jumper", year: "2008", directors: ["Doug Liman"] }, true);
    assert.equal(result.verdict, "sure");
    assert.equal(result.pages, 2);
  });

  it("menovca s inou réžiou nezapíše a skúsi aj pôvodný názov", async () => {
    const calls = fakeCsfd(
      [
        { id: 1, title: "Kořist", year: 2016, director: "Niekto Iný", rating: 40 },
        { id: 2, title: "Kořist", year: 2016, director: "Dick Maas", rating: 55, names: ["Prooi"] }
      ],
      { "Kořist": [1], Prooi: [2] }
    );
    const wanted: WantedFilm = { title: "Kořist", year: "2016", directors: ["Dick Maas"], otherTitles: ["Prooi"] };
    const result = await matchFilm(wanted, true);
    assert.equal(result.verdict, "sure");
    assert.equal(result.candidates[0].rating, "55%");
    assert.deepEqual(calls.map((c) => decodeURIComponent(c.path)), ["/hledat/?q=Kořist", "/hledat/?q=Prooi", "/film/2-slug/"]);
  });

  it("keď film na ČSFD nie je, skončí po troch hľadaniach", async () => {
    const calls = fakeCsfd([]);
    const result = await matchFilm({ title: "Neznámy: film", year: "2020", otherTitles: ["Unknown", "Obscure"] }, true);
    assert.equal(result.verdict, "no");
    assert.deepEqual(result.candidates, []);
    assert.equal(calls.length, 3);
  });

  it("neznámu stránku nehlási ako „nenašlo sa“", async () => {
    mockHttps(() => ({ status: 200, body: "<h1>Prebieha údržba</h1>" }));
    await assert.rejects(() => matchFilm(venom, true), /nečakanú stránku/);
  });
});

describe("kontrola jedného odkazu", () => {
  it("vráti hodnotenie a dôvody, prečo film nesedí", async () => {
    fakeCsfd([{ id: 372802, title: "Poslové", year: 2015, director: "Niekto Iný", rating: 48 }]);
    const { film } = await readFilm("https://www.csfd.cz/film/372802-poslove/prehled/", {
      title: "Ex Machina",
      year: "2015",
      directors: ["Alex Garland"]
    });
    assert.equal(film?.verdict, "no");
    assert.equal(film?.rating, "48%");
    assert.ok(film?.evidence.some((e) => e.field === "director" && e.state === "bad"));
  });

  it("zmazaný film vráti ako null", async () => {
    fakeCsfd([]);
    assert.equal((await readFilm("https://www.csfd.cz/film/1-x/", { title: "", year: "" })).film, null);
  });
});

describe("ohľaduplnosť voči ČSFD", () => {
  it("požiadavky idú po jednej a s rozostupom", async () => {
    let time = 0;
    const log: string[] = [];
    const pacer = createPacer(2000, {
      now: () => time,
      sleep: async (ms) => {
        time += ms;
      }
    });
    const task = (name: string) => async () => {
      log.push(`${name} začiatok ${time}`);
      await Promise.resolve();
      time += 500;
      log.push(`${name} koniec ${time}`);
    };
    await Promise.all([pacer.run(task("a")), pacer.run(task("b")), pacer.run(task("c"))]);
    assert.deepEqual(log, ["a začiatok 0", "a koniec 500", "b začiatok 2500", "b koniec 3000", "c začiatok 5000", "c koniec 5500"]);
  });

  it("po preťažení počká, koľko ČSFD žiada, a dovtedy na ňu nič nepošle", async () => {
    const calls = mockHttps(() => ({ status: 503, body: "", headers: { "retry-after": "300" } }));
    await assert.rejects(
      () => csfdGet("https://www.csfd.cz/film/1-x/"),
      (error: unknown) => error instanceof CsfdBusyError && error.retryAfterMs === 300_000
    );
    await assert.rejects(
      () => csfdGet("https://www.csfd.cz/film/2-x/"),
      (error: unknown) => error instanceof CsfdBusyError && error.retryAfterMs > 290_000
    );
    assert.equal(calls.length, 1);
  });

  it("odmietnutie (403, 429) bez udaného času znamená aspoň minútu pauzy", async () => {
    for (const status of [403, 429]) {
      resetCsfdPace(0);
      mockHttps(() => ({ status, body: "" }));
      await assert.rejects(
        () => matchFilm(venom, true),
        (error: unknown) => error instanceof CsfdBusyError && error.retryAfterMs === 60_000
      );
      restoreHttps();
    }
  });
});
