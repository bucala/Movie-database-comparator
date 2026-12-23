"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const NAME = "csfd-matcher";
const SENT = "#import=";
/** Pri obnovení karty sa zámok predošlej stránky uvoľní o chvíľu neskôr. */
const PATIENCE_MS = 500;

/** Film v adrese, ktorou Filmy otvára párovač priamo z detailu filmu. */
function takeSentFilm(): string {
  if (!location.hash.startsWith(SENT)) return "";
  const sent = location.hash.slice(SENT.length);
  history.replaceState(null, "", location.pathname + location.search);
  try {
    return decodeURIComponent(sent);
  } catch {
    return sent;
  }
}

type OneTab = {
  /** Párovač beží na tejto karte; null = ešte sa zisťuje. */
  here: boolean | null;
  /** Film z Filmy, ktorý treba načítať. Ak je párovač na inej karte, dostane ho ona. */
  sent: string;
  clearSent: () => void;
  takeOver: () => void;
};

/** S rozrobenou prácou pracuje vždy iba jedna karta, inak by si ju dve navzájom prepisovali. */
export function useOneTab(): OneTab {
  const [here, setHere] = useState<boolean | null>(null);
  const [sent, setSent] = useState("");
  const started = useRef(false);

  const claim = useCallback((options: LockOptions) => {
    navigator.locks
      .request(NAME, options, () => {
        setHere(true);
        return new Promise(() => {}); // uvoľní sa až so zatvorením karty
      })
      .catch(() => setHere(false)); // drží alebo prevzala ho iná karta
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setSent(takeSentFilm());
    if (navigator.locks) claim({ signal: AbortSignal.timeout(PATIENCE_MS) });
    else setHere(true); // adresa bez https
  }, [claim]);

  useEffect(() => {
    if (!here) return;
    const channel = new BroadcastChannel(NAME);
    channel.onmessage = ({ data }) => setSent(String(data));
    return () => channel.close();
  }, [here]);

  useEffect(() => {
    if (here !== false || !sent) return;
    const channel = new BroadcastChannel(NAME);
    channel.postMessage(sent);
    channel.close();
  }, [here, sent]);

  return { here, sent, clearSent: () => setSent(""), takeOver: () => claim({ steal: true }) };
}
