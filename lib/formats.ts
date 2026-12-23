/* Súbory, ktoré si párovač vymieňa s Filmovou databázou. */

export const EXPORT_FORMAT = "filmy-csfd-export";
export const UPDATE_FORMAT = "filmy-csfd-update";
export const SESSION_FORMAT = "csfd-matcher-session";
export const FORMAT_VERSION = 1;

/** single = jeden film · partial = výber filmov · full = celá databáza */
export type SourceScope = "single" | "partial" | "full";
