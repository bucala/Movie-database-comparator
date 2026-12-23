import Papa from "papaparse";
import type { MovieRow } from "./types.ts";

export function movieRowsToCsv(rows: MovieRow[]): string {
  const header = ["#", "TMDb ID", "Rok", "Názov", "TMDb Link", "ČSFD Link", "ČSFD Hodnotenie"];
  const dataRows = rows.map((r) => {
    // Nerozhodnutý film sa vypíše tak, ako prišiel — Filmy by návrh zapísala.
    const pair = r.needsReview ? r.source : r;
    return [r.orderNumber, r.tmdbId, r.year, r.title, r.tmdbLink, pair?.csfdLink ?? "", pair?.csfdRating ?? ""];
  });
  return "\uFEFF" + Papa.unparse([header, ...dataRows]); // UTF-8 BOM pre Excel
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
