"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Props = { open: boolean; onClose: () => void; titleId: string; className?: string; children: ReactNode };

/** Modálne okno; Escape, klik mimo aj návrat zamerania rieši prehliadač. */
export function Dialog({ open, onClose, titleId, className = "", children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`dlg ${className}`}
      onClick={(event) => event.target === ref.current && onClose()}
      onClose={onClose}
    >
      {open ? <div className="dlg-body">{children}</div> : null}
    </dialog>
  );
}
