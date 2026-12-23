import { csfdIdFromUrl, isValidCsfdFilmUrl } from "./csfd-url.ts";
import { FORMAT_VERSION, SESSION_FORMAT, UPDATE_FORMAT, type SourceScope } from "./formats.ts";
import { siteUrl } from "./sites.ts";
import type { MovieRow } from "./types.ts";

/*
 * Aktualizačný balíček pre Filmy. Obsahuje iba filmy, pri ktorých sa niečo
 * naozaj zmenilo a je to potvrdené; pri každom aj pôvodnú hodnotu, podľa ktorej
 * Filmy spozná, či sa film medzitým nezmenil inak.
 */

export type PairChange = "new" | "replaced" | "rating" | "removed";

/** Čo sa pri filme zmenilo oproti nahratému súboru; null = nič na zápis. */
export function pairChange(row: MovieRow): PairChange | null {
  const source = row.source ?? { csfdLink: "", csfdRating: "" };
  const before = csfdIdFromUrl(source.csfdLink);
  if (row.needsReview) return null;
  if (!row.csfdLink) return row.manual && before ? "removed" : null;
  if (!isValidCsfdFilmUrl(row.csfdLink)) return null;

  const after = csfdIdFromUrl(row.csfdLink);
  if (!before) return "new";
  if (before !== after) return "replaced";
  return row.csfdRating && row.csfdRating !== source.csfdRating ? "rating" : null;
}

/** Odkazy na IMDb a Rotten Tomatoes, ktoré vo Filmy chýbajú alebo sa opravili. */
export function changedLinks(row: MovieRow): ("imdb" | "rt")[] {
  const links: ("imdb" | "rt")[] = [];
  if (row.imdbId && row.imdbId !== row.source?.imdbId) links.push("imdb");
  if (row.rtId && row.rtId !== row.source?.rtId) links.push("rt");
  return links;
}

/** Patrí film do balíčka? */
export const isChanged = (row: MovieRow) => pairChange(row) !== null || changedLinks(row).length > 0;

const percent = (rating: string) => (rating ? parseInt(rating, 10) : null);

export function buildUpdatePackage(rows: MovieRow[], sourceScope: SourceScope, now = new Date()) {
  const changed = rows.filter(isChanged);
  return {
    format: UPDATE_FORMAT,
    version: FORMAT_VERSION,
    exportedAt: now.toISOString(),
    scope: sourceScope === "full" ? "full" : changed.length === 1 ? "single" : "partial",
    /** Koľko filmov sa prešlo; menia sa iba tie v `rows`. */
    checked: rows.length,
    rows: changed.map((row) => {
      const change = pairChange(row);
      // Film môže byť v balíčku iba kvôli odkazom — nerozhodnutý pár sa vtedy nesmie zmeniť.
      const pair = change ? row : (row.source ?? row);
      const links = changedLinks(row);
      return {
        ...(row.filmyId ? { id: Number(row.filmyId) } : {}),
        num: Number(row.orderNumber) || row.orderNumber,
        tmdbId: row.tmdbId,
        title: row.title,
        year: row.year,
        csfdUrl: pair.csfdLink,
        csfdRating: percent(pair.csfdRating),
        ...(change === "removed" ? { remove: true } : {}),
        // Bez pôvodnej hodnoty (staré CSV párovača) Filmy porovná aspoň s tým, čo má teraz.
        ...(row.source
          ? { previousCsfdUrl: row.source.csfdLink, previousCsfdRating: percent(row.source.csfdRating) }
          : {}),
        ...(links.includes("imdb") ? { imdbUrl: siteUrl("imdb", row.imdbId!), ...previousImdb(row) } : {}),
        ...(links.includes("rt") ? { rtUrl: siteUrl("rt", row.rtId!) } : {})
      };
    })
  };
}

function previousImdb({ source }: MovieRow): { previousImdbUrl?: string } {
  if (source?.imdbId === undefined) return {};
  return { previousImdbUrl: source.imdbId && siteUrl("imdb", source.imdbId) };
}

/** Úplná záloha rozrobenej práce — dá sa neskôr znova nahrať do párovača. */
export function buildSessionBackup(rows: MovieRow[], label: string, scope: SourceScope, now = new Date()) {
  return { format: SESSION_FORMAT, version: FORMAT_VERSION, exportedAt: now.toISOString(), label, scope, rows };
}
