"use client";

import { useEffect, useState } from "react";
import { StopIcon } from "@/components/icons";
import type { RunProgress } from "@/lib/match-run";
import { duration } from "@/lib/plural";

type Props = { progress: RunProgress; filmTitle?: string; onStop: () => void };

/** Priebeh párovania; zostáva na očiach aj pri posúvaní tabuľky. */
export function RunStrip({ progress, filmTitle, onStop }: Props) {
  const { label, done, total, waitingUntil, remainingMs } = progress;
  const several = total > 1;
  return (
    <div className="run">
      <div className="run-text">
        <strong>
          {label}
          {several ? ` ${Math.min(done + 1, total)} z ${total}` : ""}
        </strong>
        {waitingUntil ? (
          <Countdown until={waitingUntil} />
        ) : (
          <span>
            {[filmTitle, several && remainingMs > 0 && `zostáva ${duration(remainingMs)}`].filter(Boolean).join(" · ")}
          </span>
        )}
      </div>
      <button className="btn" type="button" onClick={onStop}>
        <StopIcon size={16} />
        Zastaviť
      </button>
      <div
        aria-label={label}
        aria-valuemax={total}
        aria-valuemin={0}
        aria-valuenow={done}
        className="run-track"
        role="progressbar"
      >
        <div style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return <span className="run-wait">ČSFD teraz nestíha, pokračujem o {time}</span>;
}
