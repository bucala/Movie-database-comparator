"use client";

import { useEffect, useRef } from "react";
import { SearchIcon } from "@/components/icons";
import type { Filter, ListOptions, SortKey } from "@/lib/list";
import type { Counts } from "@/lib/rows";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Všetky filmy" },
  { value: "suspicious", label: "Podozrivé" },
  { value: "unrated", label: "Bez hodnotenia" },
  { value: "high", label: "70 % a viac" },
  { value: "mid", label: "50 – 69 %" },
  { value: "low", label: "Pod 50 %" }
];

const SORTS: { value: SortKey; label: string }[] = [
  { value: "order", label: "#" },
  { value: "title", label: "Názov" },
  { value: "year", label: "Rok" },
  { value: "state", label: "Stav" },
  { value: "rating", label: "ČSFD %" },
  { value: "tmdbId", label: "TMDb ID" },
  { value: "csfdId", label: "ČSFD ID" }
];

type Props = {
  counts: Counts;
  running: boolean;
  options: ListOptions;
  onOptions: (change: Partial<ListOptions>) => void;
  onFill: () => void;
  onCrossCheck: () => void;
  onPackage: () => void;
  onCsv: () => void;
};

export function Toolbar(props: Props) {
  const { counts, running, options, onOptions, onFill, onCrossCheck, onPackage, onCsv } = props;
  const next = nextStep(counts);
  const button = (step: typeof next) => `btn${step === next && !running ? " primary" : ""}`;

  return (
    <div aria-label="Práca so zoznamom" className="bar" role="toolbar">
      <SearchField value={options.search} onChange={(search) => onOptions({ search })} />
      <button
        className={button("fill")}
        disabled={running || !counts.fill}
        title="Nájde ČSFD filmom, ktoré ho nemajú. Hotové páry nemení."
        type="button"
        onClick={onFill}
      >
        Dopárovať <Count value={counts.fill} />
      </button>
      <button
        className={button("check")}
        disabled={running || !counts.all}
        title="Porovná odkazy na ČSFD, IMDb, TMDb a Rotten Tomatoes, či patria tomu istému filmu."
        type="button"
        onClick={onCrossCheck}
      >
        Krížová kontrola
      </button>
      <button
        className={button("package")}
        disabled={!counts.package}
        title="Stiahne iba zmenené filmy. Nahráš ich vo Filmy cez Import ČSFD."
        type="button"
        onClick={onPackage}
      >
        Balíček pre Filmy <Count value={counts.package} />
      </button>
      <button className="btn" disabled={!counts.all} type="button" onClick={onCsv}>
        Exportovať CSV
      </button>
      <select
        aria-label="Filtrovať filmy"
        className="field"
        value={options.filter}
        onChange={(event) => onOptions({ filter: event.target.value as Filter })}
      >
        {FILTERS.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="Zoradiť filmy"
        className="field only-narrow"
        value={`${options.sort} ${options.descending}`}
        onChange={(event) => {
          const [sort, descending] = event.target.value.split(" ");
          onOptions({ sort: sort as SortKey, descending: descending === "true" });
        }}
      >
        {SORTS.flatMap(({ value, label }) => [
          <option key={value} value={`${value} false`}>
            {label} ↑
          </option>,
          <option key={`${value}-desc`} value={`${value} true`}>
            {label} ↓
          </option>
        ])}
      </select>
    </div>
  );
}

/** Zvýraznené je iba jedno tlačidlo: to, ktorým sa pokračuje. */
function nextStep(counts: Counts): "fill" | "check" | "package" | null {
  if (counts.fill) return "fill";
  if (counts.decide) return null;
  if (counts.package) return "package";
  return counts.unchecked ? "check" : null;
}

const Count = ({ value }: { value: number }) => (value ? <span className="count">{value}</span> : null);

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "/" || (event.target as HTMLElement).closest("input, select, textarea, dialog")) return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <label className="field search">
      <SearchIcon />
      <input
        ref={input}
        aria-label="Hľadať v zozname"
        placeholder="Názov, réžia, rok, ID, #číslo"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onChange("")}
      />
    </label>
  );
}
