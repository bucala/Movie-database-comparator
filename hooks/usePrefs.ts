"use client";

import { useEffect, useState } from "react";
import { MATCH_DELAY_DEFAULT_MS, MATCH_DELAY_MAX_MS, MATCH_DELAY_MIN_MS } from "@/lib/types";

const PREFS_KEY = "matcher_prefs_v1";
const TOKEN_KEY = "matcher_token";

export type Prefs = {
  /** Pauza medzi filmami. */
  delayMs: number;
  /** Zapisovať aj hodnotenie z ČSFD. */
  withRating: boolean;
  apiToken: string;
};

const DEFAULTS: Prefs = { delayMs: MATCH_DELAY_DEFAULT_MS, withRating: true, apiToken: "" };

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as { matchDelayMs?: number; ignoreRating?: boolean };
    const delayMs = Number(saved.matchDelayMs);
    return {
      // Kratšie pauzy zo starších verzií ČSFD zbytočne zaťažovali.
      delayMs: delayMs >= MATCH_DELAY_MIN_MS ? Math.min(delayMs, MATCH_DELAY_MAX_MS) : DEFAULTS.delayMs,
      withRating: saved.ignoreRating !== true,
      apiToken: localStorage.getItem(TOKEN_KEY) ?? ""
    };
  } catch {
    return DEFAULTS;
  }
}

export function usePrefs(): [Prefs, (change: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState(DEFAULTS);
  useEffect(() => setPrefs(readPrefs()), []);

  function update(change: Partial<Prefs>) {
    const next = { ...prefs, ...change };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ matchDelayMs: next.delayMs, ignoreRating: !next.withRating }));
      localStorage.setItem(TOKEN_KEY, next.apiToken);
    } catch {
      /* súkromné okno: nastavenie platí do zatvorenia karty */
    }
  }
  return [prefs, update];
}
