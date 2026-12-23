import * as cheerio from "cheerio";
import { isEpisodeUrl, normalizeCsfdUrl } from "./csfd-url.ts";
import { normalizeText } from "./title.ts";
import type { CsfdFilm, CsfdKind } from "./types.ts";

/** Čítanie stránok ČSFD: výsledky hľadania a stránka filmu. */

type Selection = ReturnType<cheerio.CheerioAPI>;

const YEAR_RE = /\b(18[89]\d|19\d{2}|20\d{2})\b/;

/** Filmy a seriály z výsledkov hľadania (bez jednotlivých epizód). */
export function parseSearchPage(html: string): CsfdFilm[] {
  const $ = cheerio.load(html);
  const films = new Map<string, CsfdFilm>();

  // Keby ČSFD zmenilo triedy, skús aspoň všetky odkazy na filmy.
  const titled = $("a.film-title-name[href*='/film/']");
  const anchors = titled.length ? titled : $("a[href*='/film/']");

  anchors.each((_, element) => {
    const anchor = $(element);
    const href = anchor.attr("href") ?? "";
    const title = cleanTitle(anchor.text());
    if (!title || isEpisodeUrl(href)) return;

    const closest = anchor.closest("article, li, tr");
    const box = closest.length ? closest : anchor.parent();
    const info = box.find(".film-title-info").text();
    const kind = detectKind(info);
    if (kind === "episode") return;

    const url = normalizeCsfdUrl(href);
    if (films.has(url)) return;
    films.set(url, {
      url,
      title,
      year: (info || box.text().replace(title, " ")).match(YEAR_RE)?.[0] ?? null,
      kind,
      ...lists({
        altTitles: distinctTitles([box.find(".search-name").first().text().trim().replace(/^\(|\)$/g, "")], title),
        directors: creators($, box.find(".film-creators"), /^Re[žz]i[ea]|^R[ée]žia/i),
        cast: creators($, box.find(".film-creators"), /^Hraj[íú]/i)
      })
    });
  });

  return Array.from(films.values());
}

/** Podrobnosti zo stránky filmu, alebo null, ak to nie je stránka filmu. */
export function parseFilmPage(html: string, url: string): CsfdFilm | null {
  const $ = cheerio.load(html);
  const header = $(".film-header-name").first();
  const title = cleanTitle(header.find("h1").first().text() || $("h1").first().text());
  if (!title) return null;

  const origin = $(".origin").first().text();
  const data = readJsonLd($);
  const canonical = $("link[rel='canonical']").attr("href");
  const names = $(".film-names li")
    .map((_, li) => cleanTitle($(li).clone().children().remove().end().text()))
    .get();
  const minutes = parseMinutes(origin) ?? parseMinutes(data.duration ?? "");
  const rating = extractRating(html);

  return {
    url: normalizeCsfdUrl(canonical && /\/film\/\d/.test(canonical) ? canonical : url),
    title,
    year: origin.match(YEAR_RE)?.[0] ?? data.year,
    kind: detectKind(header.find(".type").first().text()),
    ...lists({
      altTitles: distinctTitles(names, title),
      directors: firstFilled(creators($, $(".creators > div"), /^Re[žz]i[ea]|^R[ée]žia/i), data.directors),
      cast: firstFilled(creators($, $(".creators > div"), /^Hraj[íú]/i), data.actors).slice(0, 25)
    }),
    ...(minutes ? { minutes } : {}),
    ...(rating ? { rating } : {}),
    fromPage: true
  };
}

/** Vytiahne % hodnotenie zo stránky filmu, inak null (film ho ešte nemá). */
export function extractRating(html: string): string | null {
  const percent = html.match(/film-rating-average[^>]*>\s*(\d{1,3})\s*%/)?.[1];
  if (percent === undefined) return null;
  const value = Number(percent);
  return value <= 100 ? `${value}%` : null;
}

function detectKind(label: string): CsfdKind {
  const text = normalizeText(label.replace(/\d+/g, " "));
  if (!text || text === "film") return "film";
  if (/epizod/.test(text)) return "episode";
  if (/serial|serie|seria/.test(text)) return "series";
  if (/^tv film$/.test(text)) return "tv_film";
  return "other"; // koncert, divadelný záznam, relácia, študentský film…
}

/** Mená z odstavca, ktorý začína napr. „Režie:“ alebo „Hrají:“. */
function creators($: cheerio.CheerioAPI, groups: Selection, heading: RegExp): string[] {
  const group = groups.filter((_, el) => heading.test($(el).text().trim())).first();
  const names = group.find("a[href*='/tvurce/']").map((_, a) => $(a).text().replace(/\s+/g, " ").trim()).get();
  return Array.from(new Set(names.filter(Boolean)));
}

type JsonLd = { duration?: string; year: string | null; directors: string[]; actors: string[] };

/** Štruktúrované údaje schema.org — záloha, keby sa zmenil vzhľad stránky. */
function readJsonLd($: cheerio.CheerioAPI): JsonLd {
  const names = (value: unknown): string[] =>
    (Array.isArray(value) ? value : value ? [value] : [])
      .map((person) => String((person as { name?: unknown })?.name ?? "").trim())
      .filter(Boolean);
  for (const script of $("script[type='application/ld+json']").toArray()) {
    try {
      const data = JSON.parse($(script).text()) as Record<string, unknown>;
      if (!/Movie|TVSeries|CreativeWork/.test(String(data["@type"]))) continue;
      return {
        duration: typeof data.duration === "string" ? data.duration : undefined,
        year: String(data.dateCreated ?? "").match(YEAR_RE)?.[0] ?? null,
        directors: names(data.director),
        actors: names(data.actor)
      };
    } catch {
      /* poškodený blok preskoč */
    }
  }
  return { year: null, directors: [], actors: [] };
}

/** „2 h 39 min“, „159 min“ aj „PT159M“ → 159 */
function parseMinutes(text: string): number | undefined {
  const match = text.match(/(?:(\d+)\s*h\s*)?(\d+)\s*min/i) ?? text.match(/PT(?:(\d+)H)?(\d+)M/);
  if (!match) return undefined;
  return Number(match[1] ?? 0) * 60 + Number(match[2]) || undefined;
}

function cleanTitle(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function distinctTitles(names: string[], title: string): string[] {
  const seen = new Set([normalizeText(title)]);
  return names.filter((name) => {
    const key = normalizeText(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function firstFilled(...options: string[][]): string[] {
  return options.find((list) => list.length) ?? [];
}

/** Prázdne zoznamy vynechaj, aby „nevieme“ nevyzeralo ako „nemá“. */
function lists<T extends Record<string, string[]>>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, list]) => list.length)) as Partial<T>;
}
