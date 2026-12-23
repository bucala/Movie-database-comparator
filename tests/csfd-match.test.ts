import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSearchQueries, decide, hasRatingGap, judgeFilm } from "../lib/csfd-match.ts";
import type { CsfdFilm, WantedFilm } from "../lib/types.ts";

let nextId = 1;
function film(title: string, year: number | null, directors: string[] = [], extra: Partial<CsfdFilm> = {}): CsfdFilm {
  return {
    url: `https://www.csfd.cz/film/${nextId++}-x/`,
    title,
    year: year === null ? null : String(year),
    kind: "film",
    ...(directors.length ? { directors } : {}),
    ...extra
  };
}

function verdict(wanted: WantedFilm, ...films: CsfdFilm[]) {
  const { verdict, candidates } = decide(wanted, films);
  return { verdict, best: candidates[0], candidates };
}

describe("rok nesedí, film áno", () => {
  const wanted: WantedFilm = { title: "Potopa", year: "2024", directors: ["Jana Malá"] };

  it("pri potvrdenej réžii toleruje rozdiel do troch rokov", () => {
    for (const year of [2021, 2022, 2023, 2024, 2025, 2026, 2027]) {
      assert.equal(verdict(wanted, film("Potopa", year, ["Jana Malá"])).verdict, "sure", String(year));
    }
  });

  it("väčší rozdiel ponúkne na potvrdenie namiesto „nenašlo sa“", () => {
    assert.equal(verdict(wanted, film("Potopa", 2010, ["Jana Malá"])).verdict, "maybe");
    assert.equal(verdict({ title: "Potopa", year: "2024" }, film("Potopa", 2010)).verdict, "maybe");
  });

  it("z dvoch verzií toho istého režiséra vyberie tú s bližším rokom", () => {
    const { verdict: v, best } = verdict(
      { title: "Funny Games", year: "2007", directors: ["Michael Haneke"] },
      film("Funny Games", 1997, ["Michael Haneke"]),
      film("Funny Games", 2007, ["Michael Haneke"])
    );
    assert.equal(v, "sure");
    assert.equal(best.year, "2007");
  });
});

describe("rovnaký názov, iný film", () => {
  it("nezapíše film s iným režisérom, aj keď názov a rok sedia", () => {
    const { verdict: v, best } = verdict(
      { title: "Home", year: "2015", directors: ["Tim Johnson"] },
      film("Home", 2015, ["Iný Režisér"])
    );
    assert.equal(v, "maybe");
    assert.ok(best.evidence.some((e) => e.field === "director" && e.state === "bad" && e.text.includes("Iný Režisér")));
  });

  it("medzi menovcami vyberie film so správnou réžiou", () => {
    const { verdict: v, best } = verdict(
      { title: "Venom", year: "2005", directors: ["Jim Gillespie"], cast: ["Agnes Bruckner"] },
      film("Venom", 2018, ["Ruben Fleischer"]),
      film("Venom", 2005, ["Niekto Iný"]),
      film("Venom", 2005, ["Jim Gillespie"])
    );
    assert.equal(v, "sure");
    assert.deepEqual(best.directors, ["Jim Gillespie"]);
  });

  it("výrazne iné hodnotenie bez potvrdenej réžie dá na overenie", () => {
    const wanted: WantedFilm = { title: "Ex Machina", year: "2015", cast: ["Domhnall Gleeson"], refRating: 77 };
    const low = film("Ex Machina", 2015, [], { cast: ["Domhnall Gleeson"], rating: "48%", fromPage: true });
    assert.equal(verdict(wanted, low).verdict, "maybe");
    assert.equal(verdict(wanted, { ...low, rating: "78%" }).verdict, "sure");
    // Keď réžia sedí, ČSFD môže mať vlastný názor na kvalitu filmu.
    assert.equal(verdict({ ...wanted, directors: ["Alex Garland"] }, { ...low, directors: ["Alex Garland"] }).verdict, "sure");
    assert.equal(hasRatingGap("48%", 77), true);
    assert.equal(hasRatingGap("66%", 77), false);
    assert.equal(hasRatingGap(undefined, 77), false);
  });

  it("dva nerozlíšiteľné filmy nechá na používateľa", () => {
    const wanted: WantedFilm = { title: "Dvojník", year: "2020", directors: ["Jana Malá"] };
    const twin = () => film("Dvojník", 2020, ["Jana Malá"]);
    assert.equal(verdict(wanted, twin()).verdict, "sure");
    assert.equal(verdict(wanted, twin(), twin()).verdict, "maybe");
  });
});

describe("skutočne nesprávne páry z databázy", () => {
  const cases: [string, WantedFilm, CsfdFilm][] = [
    ["Ex Machina → Poslové", { title: "Ex Machina", year: "2015", directors: ["Alex Garland"] }, film("Poslové", 2015, ["Kriv Stenders"])],
    ["300 → seriál Řím", { title: "300: Bitva u Thermopyl", year: "2007", directors: ["Zack Snyder"] }, film("Řím", 2005, ["Michael Apted"], { kind: "series" })],
    ["Válečník → Osamělý válečník", { title: "Válečník", year: "2011", directors: ["Gavin O'Connor"] }, film("Osamělý válečník", 2010, ["Sngmoo Lee"])],
    ["Kolos → dokument", { title: "Kolos", year: "2017", directors: ["Joe Miale"] }, film("Nákladní kolosy v oblacích", 2016, ["Niekto Iný"])],
    ["Čarodějnice → Bobovy burgery", { title: "Čarodějnice", year: "2016", directors: ["Robert Eggers"] }, film("Bobovy burgery", 2011, [], { kind: "series" })]
  ];
  for (const [name, wanted, wrong] of cases) {
    it(name, () => {
      assert.equal(verdict(wanted, wrong).verdict, "no");
      // To isté platí, aj keď o filme vieme iba názov a rok.
      assert.notEqual(verdict({ title: wanted.title, year: wanted.year }, wrong).verdict, "sure");
    });
  }
});

describe("iný názov, ten istý film", () => {
  const wanted: WantedFilm = {
    title: "Jumper",
    year: "2008",
    directors: ["Doug Liman"],
    cast: ["Hayden Christensen", "Samuel L. Jackson"],
    minutes: 88
  };

  it("spozná ho podľa ďalšieho názvu na ČSFD", () => {
    const { verdict: v, best } = verdict(wanted, film("Skokan", 2008, ["Doug Liman"], { altTitles: ["Jumper"] }));
    assert.equal(v, "sure");
    assert.ok(best.evidence.some((e) => e.text.includes("„Jumper“")));
  });

  it("bez spoločného názvu žiada zhodu réžie, hercov aj dĺžky", () => {
    const page = { cast: ["Hayden Christensen", "Samuel L. Jackson"], fromPage: true };
    assert.equal(verdict(wanted, film("Skokan", 2008, ["Doug Liman"], { ...page, minutes: 88 })).verdict, "sure");
    assert.equal(verdict(wanted, film("Skokan", 2008, ["Doug Liman"], { ...page, minutes: 120 })).verdict, "maybe");
    assert.equal(verdict(wanted, film("Skokan", 2008, ["Doug Liman"])).verdict, "maybe");
  });

  it("nezamení diely natočené naraz", () => {
    const crew = { directors: ["Lana Wachowski"], cast: ["Keanu Reeves", "Laurence Fishburne"] };
    const { verdict: v, best } = verdict(
      { title: "Matrix Reloaded", year: "2003", ...crew },
      film("Matrix Revolutions", 2003, crew.directors, { cast: crew.cast }),
      film("Matrix Reloaded", 2003, crew.directors, { cast: crew.cast })
    );
    assert.equal(v, "sure");
    assert.equal(best.title, "Matrix Reloaded");
    const onlyOther = verdict({ title: "Matrix Reloaded", year: "2003", ...crew }, film("Matrix Revolutions", 2003, crew.directors, { cast: crew.cast }));
    assert.equal(onlyOther.verdict, "maybe");
  });

  it("nezamení film s jeho krátkometrážnou predlohou ani s pokračovaním", () => {
    const whiplash: WantedFilm = { title: "Whiplash", year: "2014", directors: ["Damien Chazelle"], minutes: 107 };
    assert.equal(verdict(whiplash, film("Whiplash", 2013, ["Damien Chazelle"], { minutes: 18, fromPage: true })).verdict, "maybe");
    const sherlock: WantedFilm = { title: "Sherlock Holmes", year: "2009", directors: ["Guy Ritchie"] };
    assert.equal(verdict(sherlock, film("Sherlock Holmes: Hra stínů", 2011, ["Guy Ritchie"])).verdict, "maybe");
  });

  it("uzná iný prepis mena, keď sedia herci", () => {
    const parasite: WantedFilm = { title: "Parazit", year: "2019", directors: ["Bong Joon-ho"], cast: ["Song Kang-ho", "Lee Sun-kyun"] };
    assert.equal(verdict(parasite, film("Parazit", 2019, ["Džun-ho Pong"], { cast: ["Kang-ho Song", "Sun-kyun Lee"] })).verdict, "sure");
  });
});

describe("ID z Wikidata", () => {
  it("potvrdí film, ktorý sa inak volá, ale nie film s inou réžiou", () => {
    const right = film("Útek z planéty dinosaurov", 2023, ["Scott Beck"], { minutes: 93, fromPage: true });
    const id = right.url.match(/film\/(\d+)/)![1];
    const wanted: WantedFilm = { title: "65", year: "2023", directors: ["Scott Beck"], minutes: 93, csfdId: id };
    assert.equal(verdict(wanted, right).verdict, "sure");
    assert.equal(verdict({ ...wanted, directors: ["Niekto Iný"] }, right).verdict, "maybe");
  });
});

describe("staré CSV — poznáme iba názov a rok", () => {
  it("zapíše len presnú zhodu bez menovca v blízkych rokoch", () => {
    const wanted = { title: "Matrix", year: "1999" };
    assert.equal(verdict(wanted, film("Matrix", 1999), film("Matrix Reloaded", 2003)).verdict, "sure");
    assert.equal(verdict(wanted, film("Matrix", 1999), film("Matrix", 2000)).verdict, "maybe");
    assert.equal(verdict(wanted, film("Matrix", 1998)).verdict, "maybe");
    assert.equal(verdict(wanted, film("Matrix", 1999, [], { kind: "series" })).verdict, "no");
    assert.equal(verdict(wanted).verdict, "no");
  });
});

describe("skóre a dotazy", () => {
  it("zoraďuje podľa zhody a neprekročí 0–100", () => {
    const wanted: WantedFilm = { title: "Potopa", year: "2025", directors: ["Jana Malá"], cast: ["Petr Nový", "Eva Stará"], minutes: 90 };
    const perfect = judgeFilm(wanted, film("Potopa", 2025, ["Jana Malá"], { cast: ["Petr Nový", "Eva Stará"], minutes: 91, fromPage: true }));
    assert.equal(perfect.score, 100);
    const worst = judgeFilm(wanted, film("Úplne iné", 1950, ["Niekto Iný"], { kind: "episode", minutes: 20, fromPage: true }));
    assert.equal(worst.score, 0);
  });

  it("hľadá aj pôvodný názov, názov bez podtitulu a názov s rokom", () => {
    assert.deepEqual(buildSearchQueries({ title: "Duna: Část druhá", year: "2024", otherTitles: ["Dune: Part Two", "デューン"] }), [
      "Duna: Část druhá",
      "Dune: Part Two",
      "Duna",
      "Duna: Část druhá 2024"
    ]);
    assert.deepEqual(buildSearchQueries({ title: "Matrix", year: "", otherTitles: ["MATRIX"] }), ["Matrix"]);
  });
});
