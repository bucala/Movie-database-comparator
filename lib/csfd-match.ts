import * as cheerio from "cheerio";
import type { CsfdCandidate, CsfdKind } from "./types";

import { CSFD_BASE_URL, isValidCsfdFilmUrl, normalizeCsfdUrl } from "./csfd-url.ts";

export { CSFD_BASE_URL, isValidCsfdFilmUrl, normalizeCsfdUrl };

type Selection = ReturnType<cheerio.CheerioAPI>;

/** Minimálne skóre (0–100) pre automatické priradenie. */
export const AUTO_MATCH_THRESHOLD = 60;
/** Ak je druhý kandidát bližšie ako toto, výsledok treba overiť. */
export const AMBIGUOUS_SCORE_GAP = 8;

const TITLE_WEIGHT = 70;
const YEAR_EXACT_BONUS = 30;
const YEAR_OFF_BY_ONE_BONUS = 18;
const YEAR_OFF_BY_TWO_BONUS = 5;
const YEAR_MISMATCH_PENALTY = 20;
const KIND_PENALTY: Record<CsfdKind, number> = {
  film: 0,
  tv_film: 4,
  series: 15,
  episode: 30,
  other: 8
};

export function buildCsfdSearchUrl(title: string, year = ""): string {
  const query = [title, year].filter(Boolean).join(" ");
  return `${CSFD_BASE_URL}/hledat/?q=${encodeURIComponent(query)}`;
}

/**
 * Poradie vyhľadávacích dotazov: najprv samotný názov (ČSFD hľadá v menách,
 * rok v dotaze často výsledky zúži na nulu), potom hlavný názov bez podtitulu,
 * nakoniec názov s rokom.
 */
export function buildSearchQueries(title: string, year: string): string[] {
  const queries = [title.trim()];
  const main = mainTitle(title);
  if (main && main !== title.trim() && main.length >= 2) queries.push(main);
  if (year) queries.push(`${title.trim()} ${year}`);
  return Array.from(new Set(queries.filter(Boolean)));
}

/** Časť názvu pred podtitulom („Duna: Časť druhá“ → „Duna“). */
export function mainTitle(title: string): string {
  return title.split(/\s*[:–—]\s+|\s+-\s+/)[0]?.trim() ?? title.trim();
}

function detectKind(info: string, url: string): CsfdKind {
  if (isEpisodeUrl(url)) return "episode";
  const text = info.toLowerCase();
  if (/epizoda|epizóda|episode/.test(text)) return "episode";
  if (/seriál|serial|série|seria|séria|tv pořad|tv porad|tv program/.test(text)) return "series";
  if (/tv film|tv-film|televizní film/.test(text)) return "tv_film";
  if (/koncert|divadeln|video|studentský|amatérský|hudební videoklip|videoklip/.test(text)) return "other";
  return "film";
}

/** /film/123-serial/456-epizoda/ — vnorená epizóda / séria. */
export function isEpisodeUrl(href: string): boolean {
  return /\/film\/\d+-[^/]+\/\d+-[^/]+/.test(href);
}

export function extractCandidates(
  html: string,
  wantedTitle: string,
  wantedYear: string
): CsfdCandidate[] {
  const $ = cheerio.load(html);
  const byUrl = new Map<string, CsfdCandidate>();

  // Nový ČSFD layout: <a class="film-title-name">. Ak existuje, ignoruj
  // ostatné odkazy (plagáty, „podobné filmy“, reklamy…).
  const titled = $("a.film-title-name[href*='/film/']");
  const anchors = titled.length ? titled : $("a[href*='/film/']");

  anchors.each((_, element) => {
    const anchor = $(element);
    const href = anchor.attr("href");
    if (!href || /\/(recenze|komentare|galerie|zajimavosti|videa|ocenenia|oceneni|diskuze|zpravy|forum|zive|hodnoceni|prehled-hodnoceni)\//.test(href)) {
      return;
    }

    const closest = anchor.closest("article, li, .film, .search-list-item, tr");
    const container = closest.length ? closest : anchor.parent();
    const sectionText = anchor.closest("section, .box").find("h2, header").first().text().toLowerCase();
    const titleInfo = container.find(".film-title-info, .film-title-type").text();
    const infoForKind = `${titleInfo} ${/seriál|serial/.test(sectionText) ? "seriál" : ""}`;
    const kind = detectKind(infoForKind, href);
    if (kind === "episode") return;

    const absoluteUrl = normalizeCsfdUrl(href);
    if (!/\/film\/\d+/.test(absoluteUrl)) return;

    const title = cleanCandidateTitle(anchor.text());
    if (!title || title.length < 1) return;

    const year = extractYear(container, title);
    const altTitles = extractAltTitles(container, $).filter(
      (alt) => normalizeText(alt) !== normalizeText(title)
    );

    const candidate: CsfdCandidate = {
      title,
      year,
      url: absoluteUrl,
      score: 0,
      kind,
      ...(altTitles.length ? { altTitles } : {})
    };
    candidate.score = scoreFullCandidate(candidate, wantedTitle, wantedYear);

    const existing = byUrl.get(absoluteUrl);
    if (!existing || existing.score < candidate.score) byUrl.set(absoluteUrl, candidate);
  });

  return sortCandidates(Array.from(byUrl.values()));
}

/** Kandidát z priamej stránky filmu (ČSFD niekedy presmeruje hľadanie na film). */
export function extractFilmPageCandidate(
  html: string,
  url: string,
  wantedTitle: string,
  wantedYear: string
): CsfdCandidate | null {
  const $ = cheerio.load(html);
  const title = cleanCandidateTitle($(".film-header-name h1, .film-header h1, h1").first().text());
  if (!title) return null;
  const originText = $(".origin, .film-info-content .origin").first().text();
  const year = originText.match(/\b(18[89]\d|19\d{2}|20\d{2})\b/)?.[0] ?? null;
  const altTitles = $(".film-names li")
    .map((_, li) => cleanCandidateTitle($(li).clone().children("img, span").remove().end().text()))
    .get()
    .filter((alt) => alt && normalizeText(alt) !== normalizeText(title));
  const typeText = $(".film-header-name .type, .film-header .type").first().text();
  const candidate: CsfdCandidate = {
    title,
    year,
    url: normalizeCsfdUrl(url),
    score: 0,
    kind: detectKind(typeText, url),
    ...(altTitles.length ? { altTitles: Array.from(new Set(altTitles)).slice(0, 6) } : {})
  };
  candidate.score = scoreFullCandidate(candidate, wantedTitle, wantedYear);
  return candidate;
}

/** Spojí kandidátov z viacerých dotazov (podľa URL, ponechá vyššie skóre). */
export function mergeCandidates(...lists: CsfdCandidate[][]): CsfdCandidate[] {
  const byUrl = new Map<string, CsfdCandidate>();
  for (const list of lists) {
    for (const c of list) {
      const existing = byUrl.get(c.url);
      if (!existing || existing.score < c.score) byUrl.set(c.url, c);
    }
  }
  return sortCandidates(Array.from(byUrl.values()));
}

function sortCandidates(list: CsfdCandidate[]): CsfdCandidate[] {
  return list.sort((a, b) => b.score - a.score);
}

function extractYear(
  container: Selection,
  title: string
): string | null {
  const yearRe = /\b(18[89]\d|19\d{2}|20\d{2})\b/;
  const infoText = container.find(".film-title-info .info, .film-title-info, .film-year, .info").first().text();
  const fromInfo = infoText.match(yearRe)?.[0];
  if (fromInfo) return fromInfo;

  // Fallback: rok v zátvorke, inak prvé 4-ciferné číslo mimo samotného názvu.
  const text = container.text().replace(/\s+/g, " ");
  const bracketed = text.match(/\((18[89]\d|19\d{2}|20\d{2})\)/)?.[1];
  if (bracketed) return bracketed;
  const withoutTitle = text.replace(title, " ");
  return withoutTitle.match(yearRe)?.[0] ?? null;
}

function extractAltTitles(
  container: Selection,
  $: cheerio.CheerioAPI
): string[] {
  const names: string[] = [];
  $(container)
    .find(".search-name, .film-title-original, .film-origin-title")
    .each((_, el) => {
      const text = $(el).text().replace(/^\s*\(|\)\s*$/g, "").trim();
      if (text) names.push(cleanCandidateTitle(text));
    });
  return Array.from(new Set(names)).slice(0, 6);
}

export function getBestCandidate(candidates: CsfdCandidate[]): CsfdCandidate | null {
  return candidates[0] ?? null;
}

export function isAmbiguousCandidates(candidates: CsfdCandidate[]): boolean {
  const best = candidates[0];
  const second = candidates[1];
  if (!best || !second) return false;
  return best.score - second.score <= AMBIGUOUS_SCORE_GAP;
}

// ---------------------------------------------------------------------------
// Skórovanie
// ---------------------------------------------------------------------------

/** Spätne kompatibilné skóre (iba názov + rok, typ = film). */
export function scoreCandidate(
  candidateTitle: string,
  candidateYear: string | null,
  wantedTitle: string,
  wantedYear: string
): number {
  return scoreFullCandidate(
    { title: candidateTitle, year: candidateYear, url: "", score: 0, kind: "film" },
    wantedTitle,
    wantedYear
  );
}

export function scoreFullCandidate(
  candidate: Pick<CsfdCandidate, "title" | "year" | "kind" | "altTitles"> & { url?: string; score?: number },
  wantedTitle: string,
  wantedYear: string
): number {
  const names = [candidate.title, ...(candidate.altTitles ?? [])];
  const titleSim = Math.max(...names.map((name) => titleSimilarity(name, wantedTitle)));
  let score = titleSim * TITLE_WEIGHT;
  score += yearScore(candidate.year, wantedYear);
  score -= KIND_PENALTY[candidate.kind ?? "film"] ?? 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function yearScore(candidateYear: string | null, wantedYear: string): number {
  if (!wantedYear || !candidateYear) return 0;
  const diff = Math.abs(Number(candidateYear) - Number(wantedYear));
  if (!Number.isFinite(diff)) return 0;
  if (diff === 0) return YEAR_EXACT_BONUS;
  if (diff === 1) return YEAR_OFF_BY_ONE_BONUS;
  if (diff === 2) return YEAR_OFF_BY_TWO_BONUS;
  return -YEAR_MISMATCH_PENALTY;
}

const LEADING_ARTICLES = /^(the|a|an|der|die|das|le|la|les|el|il|lo|i)\s+/;
const ROMAN: Record<string, string> = {
  ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10"
};
const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5",
  jedna: "1", dva: "2", dve: "2", tri: "3", ctyri: "4", styri: "4", pet: "5"
};

/** Podobnosť názvov 0–1. */
export function titleSimilarity(candidateTitle: string, wantedTitle: string): number {
  const a = canonicalTitle(candidateTitle);
  const b = canonicalTitle(wantedTitle);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const compactA = a.replace(/ /g, "");
  const compactB = b.replace(/ /g, "");
  if (compactA === compactB) return 0.97; // „Spider Man“ vs „Spiderman“

  let sim: number;
  const mainA = canonicalTitle(mainTitle(candidateTitle));
  const mainB = canonicalTitle(mainTitle(wantedTitle));
  if (mainA && mainB && (mainA === b || mainB === a)) {
    // Zhoda bez podtitulu („Duna: Časť druhá“ vs „Duna“).
    sim = 0.82;
  } else if (mainA && mainA === mainB) {
    sim = 0.85;
  } else {
    const lev = 1 - levenshteinDistance(a, b) / Math.max(a.length, b.length);
    const tokens = tokenDice(a, b);
    const contains = a.includes(b) || b.includes(a);
    const containScore = contains
      ? 0.55 + 0.3 * (Math.min(a.length, b.length) / Math.max(a.length, b.length))
      : 0;
    sim = Math.max(lev, tokens * 0.92, containScore);
  }

  // Pokračovania: „Rocky II“ ≠ „Rocky III“, „Vetřelec 3“ ≠ „Vetřelec“.
  const numsA = numberTokens(a);
  const numsB = numberTokens(b);
  if (numsA.join() !== numsB.join()) sim *= 0.7;

  return Math.max(0, Math.min(1, sim));
}

function canonicalTitle(value: string): string {
  return normalizeText(value.replace(/&/g, " and "))
    .replace(LEADING_ARTICLES, "")
    .split(" ")
    .map((token) => ROMAN[token] ?? NUMBER_WORDS[token] ?? token)
    .join(" ")
    .trim();
}

function numberTokens(canonical: string): string[] {
  return canonical
    .split(" ")
    .filter((t) => /^\d{1,2}$/.test(t))
    .sort();
}

function tokenDice(a: string, b: string): number {
  const ta = new Set(a.split(" ").filter(Boolean));
  const tb = new Set(b.split(" ").filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return (2 * common) / (ta.size + tb.size);
}

export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanCandidateTitle(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/\((18|19|20)\d{2}\)/g, "")
    .replace(/^\s*Film\s+/i, "")
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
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

// ---------------------------------------------------------------------------
// Hodnotenie
// ---------------------------------------------------------------------------

/** Vytiahne % hodnotenie zo stránky filmu, inak null. */
export function extractRating(html: string): string | null {
  const direct = html.match(/film-rating-average[^>]*>\s*(\d{1,3})\s*%/);
  if (direct) return toPercent(direct[1]);

  const $ = cheerio.load(html);
  const selectors = [".film-rating-average", ".rating-average", "[class*='rating-average']", ".box-rating .average"];
  for (const sel of selectors) {
    const match = $(sel).first().text().trim().match(/(\d{1,3})\s*%/);
    if (match) return toPercent(match[1]);
  }

  const itemProp = $("[itemprop='ratingValue']").attr("content");
  if (itemProp && /^\d+(\.\d+)?$/.test(itemProp)) return toPercent(String(Math.round(Number(itemProp))));
  return null;
}

function toPercent(raw: string): string | null {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return `${n}%`;
}
