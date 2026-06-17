"use client";

import { useState } from "react";
import { parseMovieCsv, parseMovieJson } from "@/lib/csv";
import type { MovieRow } from "@/lib/types";

export type FileImportState = {
  fileName: string;
  importError: string | null;
};

export function useFileImport(
  skipFirstRow: boolean,
  onRowsLoaded: (rows: MovieRow[]) => void
) {
  const [fileName, setFileName] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    // reset input tak aby sa dalo znovu nahrať rovnaký súbor
    event.target.value = "";
    setImportError(null);

    const ext = file.name.split(".").pop()?.toLowerCase();
    try {
      const parsedRows =
        ext === "json"
          ? await parseMovieJson(file)
          : await parseMovieCsv(file, skipFirstRow);
      onRowsLoaded(parsedRows);
      setFileName(file.name);
    } catch (err) {
      // inline error — žiadny alert()
      setImportError(
        err instanceof Error ? err.message : "Neznáma chyba pri načítaní súboru."
      );
    }
  }

  function clearError() {
    setImportError(null);
  }

  return { fileName, importError, handleFileChange, clearError };
}
