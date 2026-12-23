import { levenshteinDistance, normalizeText } from "./title.ts";

/**
 * Porovnávanie mien tvorcov. ČSFD prepisuje cudzie mená po česky
 * („Andrej Zvjagincev“), databáza po anglicky („Andrey Zvyagintsev“),
 * preto sa porovnáva zjednodušený „ako sa to číta“ zápis.
 */

const GENERATION_SUFFIX = /^(jr|sr|ml|st|mladsi|starsi)$/;

function phonetic(token: string): string {
  return token
    .replace(/shch|sch/g, "s")
    .replace(/sh/g, "s")
    .replace(/kh/g, "h")
    .replace(/zh/g, "z")
    .replace(/tch|ch|ts|tz/g, "c")
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/ck|q/g, "k")
    .replace(/[yj]/g, "i")
    .replace(/w/g, "v")
    .replace(/x/g, "ks")
    .replace(/(\p{L})\1+/gu, "$1");
}

function nameTokens(name: string): string[] {
  return normalizeText(name)
    .split(" ")
    .filter((token) => token && !GENERATION_SUFFIX.test(token))
    .map(phonetic);
}

function sameToken(a: string, b: string): boolean {
  if (a === b) return true;
  // Iniciála („J. S. Cardone“ × „Joseph S. Cardone“)
  if (a.length === 1 || b.length === 1) return a[0] === b[0];
  const longest = Math.max(a.length, b.length);
  if (longest < 5) return false;
  return 1 - levenshteinDistance(a, b) / longest >= 0.8;
}

export function samePerson(a: string, b: string): boolean {
  const tokensA = nameTokens(a);
  const tokensB = nameTokens(b);
  if (!tokensA.length || !tokensB.length) return false;
  // Rovnaké slová v ľubovoľnom poradí („Bong Joon-ho“ × „Joon-ho Bong“), aj krátke („Hu Bo“).
  if ([...tokensA].sort().join(" ") === [...tokensB].sort().join(" ")) return true;

  const remaining = [...tokensB];
  let matched = 0;
  let hasFullToken = false;
  for (const token of tokensA) {
    const index = remaining.findIndex((other) => sameToken(token, other));
    if (index < 0) continue;
    if (Math.min(token.length, remaining[index].length) >= 3) hasFullToken = true;
    remaining.splice(index, 1);
    matched += 1;
  }
  if (!hasFullToken) return false;
  // Krstné meno samo nestačí; jednoslovné mená („McG“, „Pitof“) musia sedieť celé.
  return matched >= 2 || (matched === 1 && tokensA.length === 1 && tokensB.length === 1);
}

export function commonPeople(a: string[] | undefined, b: string[] | undefined): number {
  if (!a?.length || !b?.length) return 0;
  return a.filter((person) => b.some((other) => samePerson(person, other))).length;
}

/** „Vojtěch Frič, Tomáš Dianiška“ → ["Vojtěch Frič", "Tomáš Dianiška"] */
export function splitPeople(value: string): string[] {
  return value
    .replace(/\([^)]*\)/g, " ") // herec (postava)
    .split(/[,;/]|\s+&\s+/)
    .map((name) => name.replace(/["“”„]/g, "").replace(/\s+/g, " ").trim())
    .filter((name) => /\p{L}/u.test(name));
}
