"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Prefs } from "@/hooks/usePrefs";
import { keepScreenOn, sleep } from "@/lib/background";
import { importText } from "@/lib/import";
import { createMatchApi } from "@/lib/match-api";
import { createMatcher, type Matcher, type MatcherState, type Notice } from "@/lib/matcher";
import { buildSessionBackup } from "@/lib/update-package";

const SESSION_KEY = "matcher_session_v1";
const SAVE_DELAY_MS = 800;

/** Prepojí párovač s Reactom a kým beží na tejto karte, priebežne ukladá prácu v prehliadači. */
export function useMatcher(
  here: boolean,
  prefs: Prefs,
  notify: (notice: Notice) => void
): { matcher: Matcher; state: MatcherState; ready: boolean } {
  const latest = useRef({ prefs, notify });
  useEffect(() => {
    latest.current = { prefs, notify };
  });

  const [matcher] = useState(() =>
    createMatcher({
      api: createMatchApi(() => latest.current.prefs.apiToken),
      settings: () => latest.current.prefs,
      notify: (notice) => latest.current.notify(notice),
      now: () => Date.now(),
      sleep
    })
  );
  const state = useSyncExternalStore(matcher.subscribe, matcher.getState, matcher.getState);
  const { rows, source } = state;

  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!here) return;
    try {
      const saved = localStorage.getItem(SESSION_KEY);
      if (saved) matcher.load(importText(saved));
    } catch {
      /* poškodená alebo prázdna práca: začne sa odznova */
    }
    setReady(true);
    return () => {
      matcher.stop();
      setReady(false);
    };
  }, [here, matcher]);

  const saveFailed = useRef(false);
  useEffect(() => {
    if (!ready) return;
    function save() {
      try {
        if (rows.length && source) {
          localStorage.setItem(SESSION_KEY, JSON.stringify(buildSessionBackup(rows, source.label, source.scope)));
        } else {
          localStorage.removeItem(SESSION_KEY);
        }
        saveFailed.current = false;
      } catch {
        if (saveFailed.current) return;
        saveFailed.current = true;
        latest.current.notify({ text: "Prácu sa nedarí uložiť v prehliadači. Stiahni si zálohu.", error: true });
      }
    }
    const timer = setTimeout(save, SAVE_DELAY_MS);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [rows, source, ready]);

  const running = state.progress !== null;
  useEffect(() => (running ? keepScreenOn() : undefined), [running]);

  return { matcher, state, ready };
}
