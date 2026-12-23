"use client";

import { useEffect } from "react";
import { CloseIcon } from "@/components/icons";
import type { Notice } from "@/lib/matcher";

const GO_TO_LABEL = { decide: "Rozhodnúť", settings: "Nastavenia" };

type Props = { notice: Notice | null; onClose: () => void; onGoTo: (place: NonNullable<Notice["goTo"]>) => void };

export function Toast({ notice, onClose, onGoTo }: Props) {
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(onClose, notice.error || notice.goTo ? 12_000 : 7000);
    return () => clearTimeout(timer);
  }, [notice, onClose]);

  const goTo = notice?.goTo;
  const action = notice?.action ?? (goTo ? { label: GO_TO_LABEL[goTo], run: () => onGoTo(goTo) } : undefined);
  return (
    <div aria-live="polite" className="toast-area">
      {notice ? (
        <div className={`toast${notice.error ? " is-error" : ""}`}>
          <span>{notice.text}</span>
          {action ? (
            <button
              className="toast-action"
              type="button"
              onClick={() => {
                onClose();
                action.run();
              }}
            >
              {action.label}
            </button>
          ) : null}
          <button aria-label="Zavrieť oznámenie" className="toast-close" type="button" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
