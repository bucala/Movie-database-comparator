import { csfdFilmUrl, csfdSearchUrl } from "./csfd-url.ts";
import type { Site } from "./types.ts";

/* Odkazy do databáz, medzi ktorými sa filmy krížovo kontrolujú. */

export const SITES: Site[] = ["csfd", "imdb", "tmdb", "rt"];
export const SITE_NAME: Record<Site, string> = { csfd: "ČSFD", imdb: "IMDb", tmdb: "TMDb", rt: "Rotten Tomatoes" };

const FILM_URL: Record<Site, (id: string) => string> = {
  csfd: csfdFilmUrl,
  imdb: (id) => `https://www.imdb.com/title/${id}/`,
  tmdb: (id) => `https://www.themoviedb.org/movie/${id}`,
  rt: (id) => `https://www.rottentomatoes.com/${id}`
};

const SEARCH_URL: Record<Site, (query: string) => string> = {
  csfd: csfdSearchUrl,
  imdb: (query) => `https://www.imdb.com/find/?s=tt&q=${encodeURIComponent(query)}`,
  tmdb: (query) => `https://www.themoviedb.org/search/movie?query=${encodeURIComponent(query)}`,
  rt: (query) => `https://www.rottentomatoes.com/search?search=${encodeURIComponent(query)}`
};

export const siteUrl = (site: Site, id: string) => FILM_URL[site](id);
export const siteSearchUrl = (site: Site, query: string) => SEARCH_URL[site](query);

/** „https://www.imdb.com/title/tt0133093/“ alebo „tt0133093“ → „tt0133093“ */
export function imdbIdFrom(value: string): string {
  return /^(?:https?:\/\/(?:www\.|m\.)?imdb\.com\/(?:[a-z-]+\/)?title\/)?(tt\d{6,10})(?:[/?#]|$)/i.exec(value.trim())?.[1].toLowerCase() ?? "";
}

/** „https://www.rottentomatoes.com/m/matrix“ alebo „m/matrix“ → „m/matrix“ */
export function rtIdFrom(value: string): string {
  return /^(?:https?:\/\/(?:www\.)?rottentomatoes\.com\/)?(m\/[\w-]+)(?:[/?#]|$)/i.exec(value.trim())?.[1] ?? "";
}
