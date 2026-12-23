import type { WantedFilm } from "./types.ts";

/** Overí a oreže údaje o hľadanom filme, ktoré prišli od klienta. */
export function parseWanted(input: unknown): WantedFilm | null {
  const body = (input ?? {}) as Record<string, unknown>;
  const title = text(body.title, 200);
  if (!title) return null;
  const year = text(body.year, 4);
  const minutes = Number(body.minutes);
  const refRating = Number(body.refRating);
  const csfdId = text(body.csfdId, 12);
  return {
    title,
    year: /^(18[89]\d|19\d{2}|20\d{2})$/.test(year) ? year : "",
    otherTitles: textList(body.otherTitles, 5),
    directors: textList(body.directors, 8),
    cast: textList(body.cast, 12),
    ...(minutes > 0 && minutes < 1500 ? { minutes } : {}),
    ...(refRating > 0 && refRating <= 100 ? { refRating } : {}),
    ...(/^\d+$/.test(csfdId) ? { csfdId } : {})
  };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, max) : "";
}

function textList(value: unknown, max: number): string[] {
  return Array.isArray(value) ? value.slice(0, max).map((item) => text(item, 200)).filter(Boolean) : [];
}
