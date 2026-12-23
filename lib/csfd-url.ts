/** Čisté URL pomôcky (bez cheerio — použiteľné aj na klientovi). */
export const CSFD_BASE_URL = "https://www.csfd.cz";

const FILM_PATH = /\/film\/(\d+(?:-[^/]*)?)(?:\/(\d+-[^/]+))?/;

/** Odstráni /prehled/, /recenze/… a ponechá iba film (prípadne epizódu seriálu). */
export function normalizeCsfdUrl(href: string): string {
  const absolute = href.startsWith("http") ? href : `${CSFD_BASE_URL}${href.startsWith("/") ? "" : "/"}${href}`;
  try {
    const path = new URL(absolute).pathname.match(FILM_PATH);
    if (!path) return absolute;
    return `${CSFD_BASE_URL}/film/${path[1]}/${path[2] ? `${path[2]}/` : ""}`;
  } catch {
    return absolute;
  }
}

/** Platný odkaz na film na ČSFD (aj s /prehled/, /recenze/ …). */
export function isValidCsfdFilmUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (
      url.protocol === "https:" &&
      /(^|\.)csfd\.(cz|sk)$/.test(url.hostname) &&
      /\/film\/\d+/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

/** Číslo filmu na ČSFD; pri epizóde číslo epizódy. */
export function csfdIdFromUrl(url: string): string {
  const path = url.match(FILM_PATH);
  return (path?.[2] ?? path?.[1] ?? "").match(/^\d+/)?.[0] ?? "";
}

/** /film/123-serial/456-epizoda/ — vnorená epizóda alebo séria. */
export function isEpisodeUrl(href: string): boolean {
  return Boolean(href.match(FILM_PATH)?.[2]);
}

export function csfdFilmUrl(csfdId: string): string {
  return `${CSFD_BASE_URL}/film/${csfdId}/`;
}

export function csfdSearchUrl(query: string): string {
  return `${CSFD_BASE_URL}/hledat/?q=${encodeURIComponent(query)}`;
}

/** Názov z adresy: „/film/372802-poslove/“ → „poslove“. */
export function csfdSlugTitle(url: string): string {
  const path = url.match(FILM_PATH);
  return (path?.[2] ?? path?.[1] ?? "").replace(/^\d+-?/, "").replace(/-/g, " ");
}
