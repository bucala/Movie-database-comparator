"use client";

import { Dialog } from "@/components/Dialog";

export type Choice = { label: string; hint?: string; primary?: boolean; danger?: boolean; run: () => void };
export type Question = { title: string; text?: string; choices: Choice[]; cancel?: string };

/** Otázka, na ktorú sa odpovedá jedným kliknutím. */
export function ChoiceDialog({ question, onClose }: { question: Question | null; onClose: () => void }) {
  return (
    <Dialog open={question !== null} titleId="question-title" onClose={onClose}>
      <h2 id="question-title">{question?.title}</h2>
      {question?.text ? <p>{question.text}</p> : null}
      <div className="choices">
        {question?.choices.map(({ label, hint, primary, danger, run }) => (
          <button
            key={label}
            className={`choice${primary ? " primary" : ""}${danger ? " danger" : ""}`}
            type="button"
            onClick={() => {
              onClose();
              run();
            }}
          >
            <b>{label}</b>
            {hint ? <span>{hint}</span> : null}
          </button>
        ))}
      </div>
      <button className="btn dlg-cancel" type="button" onClick={onClose}>
        {question?.cancel ?? "Zrušiť"}
      </button>
    </Dialog>
  );
}
