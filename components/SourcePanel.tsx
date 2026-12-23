"use client";

import { UploadIcon } from "@/components/icons";
import type { Source } from "@/lib/matcher";
import { plural } from "@/lib/plural";
import type { Counts, View } from "@/lib/rows";

const VIEWS: { view: View; label: string }[] = [
  { view: "all", label: "Filmy" },
  { view: "paired", label: "Spárované" },
  { view: "decide", label: "Rozhodnúť" },
  { view: "missing", label: "Bez ČSFD" },
  { view: "changed", label: "Zmeny" }
];

const SCOPE = { single: "jeden film", partial: "výber filmov", full: "celá databáza" };

type Props = {
  source: Source | null;
  counts: Counts;
  view: View;
  onView: (view: View) => void;
  onShowSuspicious: () => void;
  onFile: (file: File) => void;
};

/** Čo je nahraté a koľko filmov je v akom stave; počítadlá zároveň filtrujú tabuľku. */
export function SourcePanel({ source, counts, view, onView, onShowSuspicious, onFile }: Props) {
  return (
    <section aria-label="Nahratý súbor" className="panel">
      <FileButton primary={!source} onFile={onFile} />
      <div className="source">
        <b>{source?.label ?? "Zatiaľ nič nahraté"}</b>
        <span>
          {source ? SCOPE[source.scope] : "Súbor môžeš do okna aj pretiahnuť"}
          {counts.suspicious ? (
            <>
              {" · "}
              <button className="link-btn" type="button" onClick={onShowSuspicious}>
                {plural(counts.suspicious, "podozrivý film", "podozrivé filmy", "podozrivých filmov")}
              </button>
            </>
          ) : null}
        </span>
      </div>
      <div aria-label="Zobraziť v tabuľke" className="counts" role="group">
        {VIEWS.map((item) => (
          <button
            key={item.view}
            aria-pressed={view === item.view}
            className={item.view === "decide" && counts.decide ? "is-waiting" : undefined}
            disabled={!source}
            type="button"
            onClick={() => onView(item.view)}
          >
            <b>{counts[item.view]}</b>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function FileButton({ primary, onFile }: { primary: boolean; onFile: (file: File) => void }) {
  return (
    <label className={`btn${primary ? " primary" : ""}`}>
      <UploadIcon />
      Nahrať súbor
      <input
        accept=".csv,.txt,.json,text/csv,application/json"
        className="sr-only"
        type="file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // ten istý súbor sa dá nahrať znova
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
