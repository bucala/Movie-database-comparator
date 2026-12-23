import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { commonPeople, samePerson, splitPeople } from "../lib/people.ts";
import { compareTitles, isExtendedTitle, mainTitle, normalizeText, titleSimilarity } from "../lib/title.ts";

describe("názvy filmov", () => {
  it("normalizuje diakritiku, interpunkciu aj nelatinkové písmo", () => {
    assert.equal(normalizeText("Po nás potopa!"), "po nas potopa");
    assert.equal(normalizeText("Příliš žluťoučký kůň"), "prilis zlutoucky kun");
    assert.equal(normalizeText("Blade Runner 2049"), "blade runner 2049");
    assert.equal(normalizeText("Ægir & Łódź"), "aegir lodz");
    assert.equal(normalizeText("ゴジラ-1.0"), "コシラ 1 0");
    assert.equal(normalizeText("Bláznivá střela 2 a ½"), "blazniva strela 2 a 1 2");
    assert.equal(normalizeText("[REC]²"), "rec 2");
    assert.equal(normalizeText("!!! ???"), "");
    assert.equal(normalizeText(""), "");
  });

  it("spozná názov s podtitulom navyše, iný diel a cudzí film nie", () => {
    const pairs: [string, string, boolean][] = [
      ["Ad Astra", "ad astra osudova mise", true],
      ["Star Trek: Vzpoura", "star trek ix vzpoura", true],
      ["Jackass 4", "jackass 4 5", false],
      ["Star Trek", "star trek ii khanuv hnev", false],
      ["Kolos", "nakladni kolosy v oblacich", false],
      ["Venom", "venom live in london", false]
    ];
    for (const [title, slug, expected] of pairs) assert.equal(isExtendedTitle(slug, title), expected, title);
  });

  it("nerozlišuje členy, diakritiku, & a spojovníky", () => {
    assert.equal(titleSimilarity("Pán prstenů", "Pan prstenu"), 1);
    assert.equal(titleSimilarity("The Batman", "Batman"), 1);
    assert.equal(titleSimilarity("Rychle & zběsile", "Rychle and zběsile"), 1);
    assert.ok(titleSimilarity("Spider-Man", "Spiderman") > 0.95);
  });

  it("rozlišuje diely série vrátane rímskych číslic a slovného poradia", () => {
    assert.equal(titleSimilarity("Rocky II", "Rocky 2"), 1);
    assert.ok(titleSimilarity("Rebel Moon: Část druhá – Jizvonoška", "Rebel Moon: Druhá část - Jizvonoška") > 0.9);
    for (const [a, b] of [
      ["Rocky III", "Rocky II"],
      ["Vetřelec 3", "Vetřelec"],
      ["Duna: Část druhá", "Duna"],
      ["Harry Potter a Relikvie smrti – část 1", "Harry Potter a Relikvie smrti – část 2"],
      ["Pán prstenů: Společenstvo prstenu", "Pán prstenů: Dvě věže"]
    ]) {
      const match = compareTitles(a, b);
      assert.equal(match.sibling, true, `${a} × ${b}`);
      assert.ok(match.similarity < 0.75, `${a} × ${b}`);
    }
  });

  it("pozná zhodu bez podtitulu", () => {
    assert.equal(mainTitle("Argo: Nebezpečný útek"), "Argo");
    const match = compareTitles("Argo: Nebezpečný útek", "Argo");
    assert.equal(match.partial, true);
    assert.ok(match.similarity >= 0.8);
  });

  it("krátky názov v dlhom nie je zhoda", () => {
    assert.ok(titleSimilarity("Nákladní kolosy v oblacích", "Kolos") < 0.5);
    assert.ok(titleSimilarity("Osamělý válečník", "Válečník") < 0.7);
    assert.ok(titleSimilarity("Bobovy burgery", "Čarodějnice") < 0.3);
  });
});

describe("mená tvorcov", () => {
  it("spozná rovnakého človeka v českom a anglickom prepise", () => {
    for (const [a, b] of [
      ["Andrej Zvjagincev", "Andrey Zvyagintsev"],
      ["Hajao Mijazaki", "Hayao Miyazaki"],
      ["Takaši Jamazaki", "Takashi Yamazaki"],
      ["Joseph S. Cardone", "J.S. Cardone"],
      ["George Tillman ml.", "George Tillman Jr."],
      ["Kang-ho Song", "Song Kang-ho"],
      ["Hu Bo", "Bo Hu"],
      ["McG", "McG"]
    ]) {
      assert.equal(samePerson(a, b), true, `${a} × ${b}`);
    }
  });

  it("nespojí rôznych ľudí s jedným spoločným menom", () => {
    for (const [a, b] of [
      ["Ridley Scott", "Tony Scott"],
      ["Lana Wachowski", "Lilly Wachowski"],
      ["Steven Spielberg", "Steven Soderbergh"],
      ["John Carpenter", "John Erick Dowdle"],
      ["Pitof", "McG"],
      ["", "McG"]
    ]) {
      assert.equal(samePerson(a, b), false, `${a} × ${b}`);
    }
  });

  it("rozdelí zoznam mien a vynechá postavy", () => {
    assert.deepEqual(splitPeople("Tom Cruise (John Anderton), Dwayne \"The Rock\" Johnson"), [
      "Tom Cruise",
      "Dwayne The Rock Johnson"
    ]);
    assert.deepEqual(splitPeople(""), []);
    assert.equal(commonPeople(["Tom Cruise", "Emma Stone"], ["Emma Stone"]), 1);
    assert.equal(commonPeople(undefined, ["Emma Stone"]), 0);
  });
});
