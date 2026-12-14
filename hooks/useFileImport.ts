"use client";

import { useCallback, useState } from "react";
import { parseMovieCsv, parseMovieJson } from "@/lib/csv";
import type { MovieRow } from "@/lib/types";

export function useFileImport(
  skipFirstRow: boolean,
  onRowsLoaded: (rows: MovieRow[], fileName: string) => void
) {
  const [fileName, setFileName] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    // reset input, aby sa dal znovu nahrať rovnaký súbor
    event.target.value = "";
    setImportError(null);

    const ext = file.name.split(".").pop()?.toLowerCase();
    try {
      const parsedRows = ext === "json" ? await parseMovieJson(file) : await parseMovieCsv(file, skipFirstRow);
      if (!parsedRows.length) throw new Error("Súbor neobsahuje žiadne filmy.");
      setFileName(file.name);
      onRowsLoaded(parsedRows, file.name);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Neznáma chyba pri načítaní súboru.");
    }
  }

  const clearError = useCallback(() => setImportError(null), []);

  return { fileName, importError, handleFileChange, clearError, setFileName };
}
