import Papa from "papaparse";
import type { MovieRow } from "./types";

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Prvý riadok vyzerá ako hlavička (napr. „#, TMDb ID, Rok, Názov…“). */
export function looksLikeHeader(cols: string[]): boolean {
  const joined = cols.join(" ").toLowerCase();
  const tmdbCol = (cols[1] ?? "").trim();
  const firstCol = (cols[0] ?? "").replace(/^\uFEFF/, "").trim();
  return (
    /tmdb|názov|nazov|title|rok\b|year|čsfd|csfd/.test(joined) &&
    !/^\d+$/.test(tmdbCol) &&
    !/^\d+$/.test(firstCol)
  );
}

function emptyToStatus(link: string): MovieRow["status"] {
  return link ? "matched" : "idle";
}

export function csvRowsToMovies(data: string[][], skipFirstRow: boolean): MovieRow[] {
  const body = skipFirstRow || (data[0] && looksLikeHeader(data[0])) ? data.slice(1) : data;
  return body
    .map((cols) => cols.map((c) => String(c ?? "").replace(/^\uFEFF/, "").trim()))
    .filter((cols) => cols.some(Boolean))
    .map((cols) => ({
      // crypto.randomUUID() je kryptograficky bezpečné a vylučuje kolízie
      localId: crypto.randomUUID(),
      orderNumber: cols[0] ?? "",
      tmdbId: cols[1] ?? "",
      year: cols[2] ?? "",
      title: cols[3] ?? "",
      tmdbLink: cols[4] ?? "",
      csfdLink: cols[5] ?? "",
      csfdRating: normalizeRating(cols[6] ?? ""),
      status: emptyToStatus(cols[5] ?? "")
    }));
}

export function normalizeRating(value: string): string {
  const match = String(value).match(/(\d{1,3})/);
  if (!match) return "";
  const n = parseInt(match[1], 10);
  return n >= 0 && n <= 100 ? `${n}%` : "";
}

export function parseMovieCsv(file: File, skipFirstRow: boolean): Promise<MovieRow[]> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      skipEmptyLines: true,
      complete(results) {
        try {
          resolve(csvRowsToMovies(results.data, skipFirstRow));
        } catch (err) {
          reject(err);
        }
      },
      error(err) {
        reject(new Error(err.message));
      }
    });
  });
}

type JsonItem = Record<string, unknown>;

function pick(item: JsonItem, ...keys: string[]): string {
  for (const key of keys) {
    const value = item[key];
    if (value !== undefined && value !== null && value !== "") return String(value).trim();
  }
  return "";
}

/**
 * JSON: vlastný export matchera (pole riadkov) alebo priamo data.json
 * z Filmy ({ movies: [...] } s poľami num, tmdbId, _tmdbUrl, _csfdUrl, _pctCsfd).
 */
export function jsonToMovies(parsed: unknown): MovieRow[] {
  const container = parsed as { rows?: unknown; movies?: unknown; data?: unknown };
  const list = Array.isArray(parsed) ? parsed : (container?.rows ?? container?.movies ?? container?.data);
  if (!Array.isArray(list)) throw new Error("JSON musí byť pole riadkov alebo data.json z Filmy.");

  return (list as JsonItem[])
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const tmdbId = pick(item, "tmdbId", "tmdbID", "tmdb_id");
      const csfdLink = pick(item, "csfdLink", "csfdUrl", "_csfdUrl", "ČSFD Link");
      const savedStatus = pick(item, "status") as MovieRow["status"];
      const validStatus = ["idle", "matched", "not_found", "error"].includes(savedStatus);
      return {
        localId: crypto.randomUUID(),
        orderNumber: pick(item, "orderNumber", "num", "#"),
        tmdbId,
        year: pick(item, "year", "rok", "Rok"),
        title: pick(item, "title", "nazov", "Názov"),
        tmdbLink:
          pick(item, "tmdbLink", "_tmdbUrl", "TMDb Link") ||
          (tmdbId ? `https://www.themoviedb.org/movie/${tmdbId}` : ""),
        csfdLink,
        csfdRating: normalizeRating(pick(item, "csfdRating", "_pctCsfd", "ČSFD Hodnotenie")),
        status: validStatus ? savedStatus : emptyToStatus(csfdLink),
        message: pick(item, "message") || undefined,
        ...(item.needsReview === true ? { needsReview: true } : {})
      };
    })
    .filter((row) => row.title || row.tmdbId);
}

export function parseMovieJson(file: File): Promise<MovieRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        resolve(jsonToMovies(JSON.parse(String(e.target?.result ?? "").replace(/^\uFEFF/, ""))));
      } catch (err) {
        reject(err instanceof SyntaxError ? new Error("Súbor nie je platný JSON.") : err);
      }
    };
    reader.onerror = () => reject(new Error("Chyba pri čítaní súboru."));
    reader.readAsText(file);
  });
}

export function movieRowsToCsv(rows: MovieRow[]): string {
  const header = ["#", "TMDb ID", "Rok", "Názov", "TMDb Link", "ČSFD Link", "ČSFD Hodnotenie"];
  const dataRows = rows.map((r) => [
    r.orderNumber,
    r.tmdbId,
    r.year,
    r.title,
    r.tmdbLink,
    r.csfdLink,
    r.csfdRating
  ]);
  const csv = Papa.unparse([header, ...dataRows]);
  return "\uFEFF" + csv; // UTF-8 BOM pre Excel
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
