/** Čisté URL pomôcky (bez cheerio — použiteľné aj na klientovi). */
export const CSFD_BASE_URL = "https://www.csfd.cz";

export function normalizeCsfdUrl(href: string): string {
  const absolute = href.startsWith("http") ? href : `${CSFD_BASE_URL}${href.startsWith("/") ? "" : "/"}${href}`;
  try {
    const url = new URL(absolute);
    const pathParts = url.pathname.split("/").filter(Boolean);
    const filmIndex = pathParts.indexOf("film");
    if (filmIndex === -1) return absolute;
    const cleanPath = `/${pathParts.slice(0, filmIndex + 2).join("/")}/`;
    return `${CSFD_BASE_URL}${cleanPath}`;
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
      (url.hostname === "csfd.cz" || url.hostname.endsWith(".csfd.cz") || url.hostname.endsWith(".csfd.sk")) &&
      /\/film\/\d+/.test(url.pathname)
    );
  } catch {
    return false;
  }
}
