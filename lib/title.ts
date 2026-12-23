/**
 * Porovnávanie názvov filmov — čisté funkcie bez závislostí,
 * takže ich používa server aj prehliadač.
 */

const SPECIAL_LETTERS: Record<string, string> = {
  ß: "ss", ł: "l", ø: "o", đ: "d", ð: "d", þ: "th", æ: "ae", œ: "oe", ı: "i"
};

/** Malé písmená bez diakritiky a interpunkcie, „½“ ako „1 2“. Zachová aj nelatinkové písma. */
export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[ßłøđðþæœı]/g, (letter) => SPECIAL_LETTERS[letter])
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const SUBTITLE_SEPARATOR = /\s*[:–—]\s+|\s+-\s+/;

/** Časť názvu pred podtitulom („Duna: Časť druhá“ → „Duna“). */
export function mainTitle(title: string): string {
  return title.split(SUBTITLE_SEPARATOR)[0]?.trim() ?? title.trim();
}

function subtitle(title: string): string {
  return title.split(SUBTITLE_SEPARATOR).slice(1).join(" ").trim();
}

const LEADING_ARTICLES = /^(the|a|an|der|die|das|le|la|les|el|il|lo)\s+(?=\S)/;
const ROMAN: Record<string, string> = {
  ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10"
};
const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5",
  jedna: "1", dva: "2", dve: "2", tri: "3", ctyri: "4", styri: "4", pet: "5",
  prvni: "1", prvy: "1", prva: "1", first: "1",
  druhy: "2", druha: "2", druhe: "2", second: "2",
  treti: "3", tretia: "3", third: "3",
  ctvrty: "4", ctvrta: "4", stvrty: "4", stvrta: "4", fourth: "4"
};

/** Jednotný zápis: bez členov, rímske číslice a slovné poradia ako čísla. */
export function canonicalTitle(value: string): string {
  return normalizeText(value.replace(/&/g, " and "))
    .replace(LEADING_ARTICLES, "")
    .split(" ")
    // Prvé slovo nie je číslo dielu („V hlavě“, „X-Men“).
    .map((token, index) => (index > 0 ? ROMAN[token] : undefined) ?? NUMBER_WORDS[token] ?? token)
    .join(" ")
    .trim();
}

/** Čísla dielov; „1“ sa nerozlišuje od názvu bez čísla. */
function partNumbers(canonical: string): string {
  return canonical
    .split(" ")
    .filter((token) => /^\d{1,2}$/.test(token) && token !== "1")
    .sort()
    .join();
}

export type TitleMatch = {
  /** 0–1 */
  similarity: number;
  /** Rovnaká séria, ale zrejme iný diel („Rocky II“ × „Rocky III“). */
  sibling: boolean;
  /** Zhoda bez podtitulu („Argo“ × „Argo: Nebezpečný útek“). */
  partial: boolean;
};

export function compareTitles(candidateTitle: string, wantedTitle: string): TitleMatch {
  const a = canonicalTitle(candidateTitle);
  const b = canonicalTitle(wantedTitle);
  if (!a || !b) return { similarity: 0, sibling: false, partial: false };
  if (a === b) return { similarity: 1, sibling: false, partial: false };
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) {
    return { similarity: 0.97, sibling: false, partial: false }; // „Spider-Man“ × „Spiderman“
  }

  const mainA = canonicalTitle(mainTitle(candidateTitle));
  const mainB = canonicalTitle(mainTitle(wantedTitle));
  const subA = canonicalTitle(subtitle(candidateTitle));
  const subB = canonicalTitle(subtitle(wantedTitle));
  const numbersDiffer = partNumbers(a) !== partNumbers(b);

  let similarity = textSimilarity(a, b);
  let sibling = false;
  let partial = false;

  if (mainA && mainA === mainB && subA && subB) {
    // Rovnaká séria, rozhoduje podtitul („Pán prstenů: Dvě věže“ × „…: Návrat krále“).
    const subtitleSimilarity = textSimilarity(subA, subB);
    similarity = Math.max(similarity, 0.5 + 0.45 * subtitleSimilarity);
    sibling = subtitleSimilarity < 0.6;
    if (sibling) similarity = Math.min(similarity, 0.7);
  } else if (mainA && (mainA === mainB || mainA === b || mainB === a)) {
    similarity = Math.max(similarity, 0.84);
    partial = true;
  }

  if (numbersDiffer) {
    similarity *= 0.7;
    sibling = sibling || partial || similarity > 0.4;
  }
  return { similarity: Math.max(0, Math.min(1, similarity)), sibling, partial };
}

const CLOSE_TITLE = 0.8;

/** Ten istý názov, prípadne s preklepom alebo podtitulom navyše; iný diel série nie. */
export function isSameTitle(titleA: string, titleB: string): boolean {
  const { similarity, sibling } = compareTitles(titleA, titleB);
  return similarity >= CLOSE_TITLE && !sibling;
}

/** Dlhší názov je ten istý, iba s podtitulom navyše („Ad Astra“ × „Ad Astra: Osudová mise“). */
export function isExtendedTitle(titleA: string, titleB: string): boolean {
  const [short, long] = [titleA, titleB].map((title) => canonicalTitle(title).split(" ")).sort((a, b) => a.length - b.length);
  if (short.length < 2) return false; // „Kolos“ je aj v názvoch úplne iných filmov
  let found = 0;
  for (const word of long) if (word === short[found]) found += 1;
  // Číslo navyše vadí na konci („Jackass 4“ × „Jackass 4.5“), pred podtitulom nie („Star Trek IX: Vzpoura“).
  const sameNumbers = partNumbers(short.join(" ")) === partNumbers(long.join(" "));
  return found === short.length && (sameNumbers || short.at(-1) === long.at(-1));
}

/** Podobnosť názvov 0–1. */
export function titleSimilarity(candidateTitle: string, wantedTitle: string): number {
  return compareTitles(candidateTitle, wantedTitle).similarity;
}

/** Podobnosť dvoch už normalizovaných textov (preklepy, poradie slov, časť názvu). */
function textSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const letters = 1 - levenshteinDistance(a, b) / Math.max(a.length, b.length);
  const tokensA = new Set(a.split(" ").filter(Boolean));
  const tokensB = new Set(b.split(" ").filter(Boolean));
  if (!tokensA.size || !tokensB.size) return Math.max(0, letters);

  let common = 0;
  for (const token of tokensA) if (tokensB.has(token)) common += 1;
  const words = (2 * common) / (tokensA.size + tokensB.size);
  const smaller = Math.min(tokensA.size, tokensB.size);
  const larger = Math.max(tokensA.size, tokensB.size);
  // Celý kratší názov je v dlhšom — sám osebe slabý dôkaz („Kolos“ v dlhom názve dokumentu).
  const contained = common === smaller ? 0.35 + 0.5 * (smaller / larger) : 0;
  return Math.max(0, letters, words * 0.92, contained);
}

export function levenshteinDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}
