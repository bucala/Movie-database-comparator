import Papa from "papaparse";
import { csfdIdFromUrl, isValidCsfdFilmUrl, normalizeCsfdUrl } from "./csfd-url.ts";
import { EXPORT_FORMAT, FORMAT_VERSION, SESSION_FORMAT, UPDATE_FORMAT, type SourceScope } from "./formats.ts";
import { splitPeople } from "./people.ts";
import { imdbIdFrom, rtIdFrom } from "./sites.ts";
import { normalizeText } from "./title.ts";
import type { CrossIds, CsfdCandidate, Evidence, MovieRow } from "./types.ts";
import { changedLinks, isChanged } from "./update-package.ts";

/*
 * Rozpoznanie nahratého súboru podľa obsahu (nie podľa prípony). Súbor, ktorý
 * nie je zoznam filmov, sa odmietne s vysvetlením — nikdy sa „nejako“ nenačíta.
 */

export type ImportedFile = {
  /** Čo to je, slovami pre používateľa. */
  label: string;
  scope: SourceScope;
  rows: MovieRow[];
  /** Záznamy bez názvu, ktoré sa nedajú párovať. */
  skipped: number;
};

type JsonItem = Record<string, unknown>;

export async function importFile(file: File): Promise<ImportedFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  return importText(new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(bytes));
}

export function importText(content: string): ImportedFile {
  const text = content.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("Súbor je prázdny.");
  const file = /^[[{]/.test(text) ? readJson(text) : readCsv(text);
  if (!file.rows.length) throw new Error("Súbor neobsahuje žiadne filmy.");
  return file;
}

/** Film z odkazu vo Filmy. Cudzí odkaz by takto nesmel podstrčiť hotovú zmenu páru. */
export function importSentFilm(text: string): ImportedFile {
  const file = importText(text);
  if (file.rows.length !== 1 || isChanged(file.rows[0])) throw new Error("Odkaz neobsahuje film z Filmy.");
  return file;
}

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

function readJson(text: string): ImportedFile {
  let data: JsonItem | unknown[];
  try {
    data = JSON.parse(text) as JsonItem | unknown[];
  } catch {
    throw new Error("Súbor nie je platný JSON — zrejme sa nestiahol celý.");
  }

  if (Array.isArray(data)) return collect("Rozpracované párovanie", "session", data);

  if (data.format === "filmy-settings") {
    throw new Error("Toto sú nastavenia Filmy s prístupovými kľúčmi, nie filmy. Nič sa nenačítalo.");
  }
  if (typeof data.format === "string") {
    if (Number(data.version) > FORMAT_VERSION) {
      throw new Error("Súbor je z novšej verzie. Obnov stránku párovača a skús to znova.");
    }
    if (data.format === EXPORT_FORMAT) return collect("Export z Filmy", "database", data.rows, data.scope);
    if (data.format === UPDATE_FORMAT) return collect("Aktualizačný balíček", "update", data.rows, data.scope);
    if (data.format === SESSION_FORMAT) {
      const label = typeof data.label === "string" && data.label ? data.label : "Rozpracované párovanie";
      return collect(label, "session", data.rows, data.scope);
    }
    throw new Error(`Neznámy formát súboru „${data.format}“.`);
  }
  if (data.type === "filmy-movie-list") return collect("Zoznam filmov z Filmy", "database", data.movies);
  if (Array.isArray(data.movies)) {
    const label = data.exported ? "Záloha z Filmy" : "data.json z Filmy";
    return collect(label, "database", withTmdbData(data.movies, data.liveCache), "full");
  }
  if (data.liveCache) {
    throw new Error("Toto je data-live.json (plagáty a hodnotenia). Nahraj data.json alebo export z Filmy.");
  }
  const rows = data.rows ?? data.data;
  if (Array.isArray(rows)) return collect("Zoznam filmov", "session", rows);
  throw new Error("V súbore nie je zoznam filmov.");
}

type Origin = "database" | "session" | "update";

function collect(label: string, origin: Origin, list: unknown, scope?: unknown): ImportedFile {
  if (!Array.isArray(list)) throw new Error("V súbore nie je zoznam filmov.");
  const items = list.filter((item): item is JsonItem => Boolean(item) && typeof item === "object");
  const rows = items.map((item) => jsonToRow(item, origin)).filter((row) => row.title);
  return {
    label,
    scope: scope === "full" ? "full" : rows.length === 1 ? "single" : "partial",
    rows,
    skipped: list.length - rows.length
  };
}

function jsonToRow(item: JsonItem, origin: Origin): MovieRow {
  const tmdbUrl = pick(item, "tmdbLink", "_tmdbUrl", "TMDb Link");
  const tmdbId = pick(item, "tmdbId", "tmdbID", "tmdb_id") || (tmdbUrl.match(/\/movie\/(\d+)/)?.[1] ?? "");
  const minutes = Number(item.minutes) || parseInt(pick(item, "duration"), 10);
  const refRating = Number(item.refRating) || Number(item._pctImdb);

  const row = createRow({
    filmyId: pick(item, "filmyId", "id"),
    orderNumber: pick(item, "orderNumber", "num", "#"),
    tmdbId,
    year: pick(item, "year", "rok", "Rok"),
    title: pick(item, "title", "nazov", "Názov"),
    tmdbLink: tmdbUrl,
    csfdLink: pick(item, "csfdLink", "csfdUrl", "_csfdUrl", "ČSFD Link"),
    csfdRating: pick(item, "csfdRating", "_pctCsfd", "ČSFD Hodnotenie"),
    directors: people(item.directors ?? item.director),
    cast: people(item.cast).slice(0, 10),
    otherTitles: people(item.otherTitles),
    minutes: minutes > 0 ? minutes : undefined,
    refRating: refRating > 0 && refRating <= 100 ? refRating : undefined,
    imdbId: imdbIdFrom(pick(item, "imdbId", "_imdbUrl", "imdbUrl")),
    rtId: rtIdFrom(pick(item, "rtId", "_rtUrl", "rtUrl"))
  });

  if (origin === "database") {
    const { csfdLink, csfdRating, imdbId = "", rtId = "" } = row;
    row.source = { csfdLink, csfdRating, imdbId, rtId };
  }
  if (origin === "update") {
    if (typeof item.previousCsfdUrl === "string") {
      row.source = {
        csfdLink: linkOf(item.previousCsfdUrl),
        csfdRating: normalizeRating(pick(item, "previousCsfdRating")),
        ...(typeof item.previousImdbUrl === "string" ? { imdbId: imdbIdFrom(item.previousImdbUrl) } : {})
      };
    }
    if (item.remove === true) row.manual = true;
  }
  if (origin === "session") restoreProgress(row, item);
  return row;
}

/** Stav rozrobenej práce z vlastnej zálohy párovača. */
function restoreProgress(row: MovieRow, item: JsonItem) {
  const saved = item as Partial<MovieRow>;
  if (saved.source && typeof saved.source === "object") {
    const { csfdLink = "", csfdRating = "", imdbId, rtId } = saved.source;
    row.source = {
      csfdLink: String(csfdLink),
      csfdRating: String(csfdRating),
      ...(typeof imdbId === "string" ? { imdbId } : {}),
      ...(typeof rtId === "string" ? { rtId } : {})
    };
  }
  if (saved.status === "not_found" || saved.status === "error") row.status = saved.status;
  if (saved.needsReview === true) row.needsReview = true;
  if (saved.manual === true) row.manual = true;
  if (typeof saved.message === "string") row.message = saved.message;
  if (saved.crossIds && typeof saved.crossIds === "object") row.crossIds = savedCrossIds(saved.crossIds);
  if (isEvidence(saved.evidence)) row.evidence = saved.evidence;
  if (Array.isArray(saved.candidates)) row.candidates = saved.candidates.filter(isCandidate);
}

function savedCrossIds(saved: CrossIds): CrossIds {
  const strings = Object.entries(saved).filter(([key, id]) => key !== "foreign" && typeof id === "string");
  const foreign = Object.entries(saved.foreign ?? {}).filter(([, film]) => typeof film?.name === "string");
  return { ...Object.fromEntries(strings), ...(foreign.length ? { foreign: Object.fromEntries(foreign) } : {}) };
}

function isEvidence(value: unknown): value is Evidence[] {
  return Array.isArray(value) && value.every((e: Partial<Evidence> | null) => typeof e?.text === "string");
}

/** Návrhy zo starších verzií nemajú dôvody ani verdikt — tie sa radšej vyhľadajú znova. */
function isCandidate(value: Partial<CsfdCandidate> | null): value is CsfdCandidate {
  return (
    isValidCsfdFilmUrl(String(value?.url)) &&
    typeof value?.title === "string" &&
    typeof value.score === "number" &&
    typeof value.verdict === "string" &&
    isEvidence(value.evidence)
  );
}

/** Záloha Filmy obsahuje aj TMDb hodnotenia a IMDb odkazy; ber ich iba od toho istého filmu. */
function withTmdbData(movies: unknown[], liveCache: unknown): unknown[] {
  if (!liveCache || typeof liveCache !== "object") return movies;
  const live = liveCache as Record<string, { pct?: unknown; tmdbUrl?: unknown; imdbUrl?: unknown } | undefined>;
  return movies.map((movie) => {
    const item = movie as JsonItem;
    const media = live[String(item?.id)];
    const sameFilm = String(media?.tmdbUrl ?? "").match(/\/movie\/(\d+)/)?.[1] === String(item?.tmdbId);
    if (!media || !sameFilm) return item;
    const ratings = [Number(item._pctImdb), Number(media.pct)].filter((n) => n > 0);
    const refRating = ratings.length ? ratings.reduce((a, b) => a + b) / ratings.length : undefined;
    return { ...item, refRating, imdbUrl: media.imdbUrl };
  });
}

function people(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((name) => String(name).trim()).filter(Boolean);
  return typeof value === "string" ? splitPeople(value) : [];
}

function pick(item: JsonItem, ...keys: string[]): string {
  for (const key of keys) {
    const value = item[key];
    if ((typeof value === "string" || typeof value === "number") && value !== "") return String(value).trim();
  }
  return "";
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

const CSV_COLUMNS = ["orderNumber", "tmdbId", "year", "title", "tmdbLink", "csfdLink", "csfdRating"] as const;

const CSV_HEADERS: Record<(typeof CSV_COLUMNS)[number], RegExp> = {
  orderNumber: /^(#|c|cislo|poradie.*)$/,
  tmdbId: /^tmdb( id)?$/,
  year: /^(rok|year)$/,
  title: /^(nazov.*|title)$/,
  tmdbLink: /^tmdb (link|url)$/,
  csfdLink: /^csfd( link| url)?$/,
  csfdRating: /^(csfd hodnotenie|csfd %|hodnotenie.*|rating)$/
};

/** Riadok má na mieste TMDb ID číslo a na mieste roku rok (prázdne nevadí). */
const isPlausible = (row: MovieRow) => /^\d*$/.test(row.tmdbId) && /^(\d{4})?$/.test(row.year);

function readCsv(text: string): ImportedFile {
  const lines = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data.map((cols) => cols.map((c) => c.trim()));
  const header = (lines[0] ?? []).map((cell) => (cell === "#" ? "#" : normalizeText(cell)));

  if (header.includes("titul") || header.includes("obal")) {
    throw new Error("Toto je export z EMDB. Nahraj ho najprv do Filmovej databázy a z nej exportuj filmy na párovanie.");
  }

  // Riadok s filmom sa vždy začína číslom, takže film s názvom „Title“ hlavičku nenapodobní.
  const hasHeader = !/^\d+$/.test(header[0]) && header.some((cell) => CSV_HEADERS.title.test(cell) || CSV_HEADERS.tmdbId.test(cell));
  const position = (name: (typeof CSV_COLUMNS)[number], index: number) =>
    hasHeader ? header.findIndex((cell) => CSV_HEADERS[name].test(cell)) : index;
  const columns = CSV_COLUMNS.map(position);
  const body = hasHeader ? lines.slice(1) : lines;

  let rows = body
    .map((cols) => {
      const value = (index: number) => (columns[index] >= 0 ? (cols[columns[index]] ?? "") : "");
      const csfdLink = value(5);
      return createRow({
        orderNumber: value(0),
        tmdbId: value(1),
        year: value(2),
        title: value(3),
        tmdbLink: value(4),
        csfdLink,
        csfdRating: value(6)
      });
    })
    .filter((row) => row.title);

  // Hlavička s neznámymi názvami stĺpcov.
  if (rows.length > 1 && !isPlausible(rows[0]) && isPlausible(rows[1])) rows = rows.slice(1);
  // Stĺpce musia dávať zmysel, inak by sa do databázy dostali popletené údaje.
  if (rows.filter(isPlausible).length < rows.length * 0.9) {
    throw new Error("CSV nemá očakávané stĺpce: #, TMDb ID, rok, názov, TMDb odkaz, ČSFD odkaz, hodnotenie.");
  }

  for (const row of rows) if (!hasHeader) row.source = { csfdLink: row.csfdLink, csfdRating: row.csfdRating };
  return {
    label: hasHeader ? "CSV z párovača" : "CSV z Filmy",
    scope: rows.length === 1 ? "single" : "partial",
    rows,
    skipped: body.length - rows.length
  };
}

// ---------------------------------------------------------------------------
// Riadky
// ---------------------------------------------------------------------------

type RowInput = Omit<MovieRow, "localId">;

function createRow(input: RowInput): MovieRow {
  const csfdLink = linkOf(input.csfdLink);
  const tmdbId = /^\d+$/.test(input.tmdbId) ? input.tmdbId : "";
  const row: MovieRow = {
    ...input,
    localId: crypto.randomUUID(),
    tmdbId: tmdbId || input.tmdbId,
    tmdbLink: /^https:\/\/www\.themoviedb\.org\//.test(input.tmdbLink)
      ? input.tmdbLink
      : tmdbId && `https://www.themoviedb.org/movie/${tmdbId}`,
    csfdLink,
    csfdRating: csfdLink ? normalizeRating(input.csfdRating) : ""
  };
  // Prázdne údaje neukladaj — „nevieme“ sa nesmie tváriť ako hodnota.
  for (const key of ["filmyId", "directors", "cast", "otherTitles", "minutes", "refRating", "imdbId", "rtId"] as const) {
    if (!row[key] || (Array.isArray(row[key]) && !row[key].length)) delete row[key];
  }
  return row;
}

function linkOf(value: string): string {
  return isValidCsfdFilmUrl(value) ? normalizeCsfdUrl(value) : "";
}

export function normalizeRating(value: string | number): string {
  const match = String(value).match(/^\s*(\d{1,3})(?:[.,]\d+)?\s*%?\s*$/);
  return match && Number(match[1]) <= 100 ? `${Number(match[1])}%` : "";
}

/** Ten istý film v dvoch súboroch: rovnaké číslo v databáze a nič si neodporuje. */
export function isSameRecord(a: MovieRow, b: MovieRow): boolean {
  if (a.orderNumber !== b.orderNumber) return false;
  if (a.tmdbId && b.tmdbId) return a.tmdbId === b.tmdbId;
  return normalizeText(a.title) === normalizeText(b.title);
}

/** Pridá nové filmy k rozrobenej práci; nevybavené rozhodnutia zostanú zachované. */
export function mergeRows(current: MovieRow[], incoming: MovieRow[]): MovieRow[] {
  const byNumber = new Map<string, MovieRow[]>();
  for (const row of incoming) byNumber.set(row.orderNumber, [...(byNumber.get(row.orderNumber) ?? []), row]);
  const used = new Set<MovieRow>();

  const updated = current.map((row) => {
    const fresh = byNumber.get(row.orderNumber)?.find((other) => !used.has(other) && isSameRecord(row, other));
    if (!fresh) return row;
    used.add(fresh);
    // Rozhodnutie urobené tu má prednosť; inak platí, čo je v novom súbore.
    const decided = row.manual || row.needsReview || row.candidates || pairDiffers(row);
    const kept = decided ? row : { ...row, evidence: undefined };
    const pair = decided ? { csfdLink: row.csfdLink, csfdRating: row.csfdRating } : {};
    const links = Object.fromEntries(changedLinks(row).map((site) => [`${site}Id`, row[`${site}Id`]]));
    return { ...kept, ...fresh, ...pair, ...links, localId: row.localId };
  });
  return [...updated, ...incoming.filter((row) => !used.has(row))];
}

function pairDiffers(row: MovieRow): boolean {
  const source = row.source ?? { csfdLink: "", csfdRating: "" };
  return csfdIdFromUrl(row.csfdLink) !== csfdIdFromUrl(source.csfdLink) || row.csfdRating !== source.csfdRating;
}
