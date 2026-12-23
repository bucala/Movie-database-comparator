"use client";

import { memo, useEffect, useRef, useState } from "react";
import { PctBadge, StateBadge, Why } from "@/components/badges";
import { ChevronIcon, ExternalIcon, WarnIcon } from "@/components/icons";
import { SiteLinks } from "@/components/SiteLinks";
import { conflictsOf } from "@/lib/crosscheck";
import { csfdSearchUrl, csfdSlugTitle, isValidCsfdFilmUrl } from "@/lib/csfd-url";
import type { Matcher } from "@/lib/matcher";
import { changeNote, isSuspicious, splitCandidates, stateOf } from "@/lib/rows";
import { imdbIdFrom, rtIdFrom } from "@/lib/sites";
import type { CsfdKind, Evidence, MovieRow } from "@/lib/types";

type Props = {
  row: MovieRow;
  /** Film, na ktorý platia klávesové skratky. */
  active: boolean;
  /** Film sa práve hľadá alebo overuje. */
  working: boolean;
  withRating: boolean;
  matcher: Matcher;
};

/** Riadok tabuľky; nejasný film má pod sebou rovno porovnanie s ČSFD. */
export const FilmRow = memo(function FilmRow(props: Props) {
  const { row, active, working, withRating, matcher } = props;
  const [opened, setOpened] = useState(false);
  const expanded = opened || Boolean(row.needsReview);
  const state = working ? { label: "Hľadám…", tone: "busy" as const, note: undefined } : stateOf(row);
  const change = changeNote(row);
  const detailId = `detail-${row.localId}`;

  return (
    <tbody
      aria-busy={working}
      className={`film${expanded ? " is-open" : ""}${active ? " is-active" : ""}`}
      data-id={row.localId}
      tabIndex={-1}
    >
      <tr>
        <td className="c-order">{row.orderNumber || "–"}</td>
        <td className="c-tmdb">{row.tmdbId || "–"}</td>
        <th className="c-title" scope="row">
          {row.title}
          <small>
            <span className="only-narrow">{[`#${row.orderNumber}`, row.year].filter(Boolean).join(" · ")}</span>
            {row.directors ? <span className="directors">{row.directors.join(", ")}</span> : null}
          </small>
        </th>
        <td className="c-year">
          {row.year || "–"}
          {row.crossIds?.year ? <small className="note">má byť {row.crossIds.year}</small> : null}
        </td>
        <td className="c-state">
          <StateBadge label={state.label} tone={state.tone} />
        </td>
        <td className="c-link">
          <LinkInput matcher={matcher} row={row} />
          {state.note ? <small className="note">{state.note}</small> : null}
          {change ? <small className="change">{change}</small> : null}
        </td>
        {withRating ? (
          <td className="c-rating">
            <Rating row={row} onChange={(value) => matcher.setRating(row, value)} />
          </td>
        ) : null}
        <td className="c-sites">
          <SiteLinks row={row} />
        </td>
        <td className="c-actions">
          <button className="link-btn" disabled={working} type="button" onClick={() => matcher.verify(row)}>
            {row.csfdLink ? "Overiť" : "Nájsť"}
          </button>
          <button
            aria-controls={detailId}
            aria-expanded={expanded}
            aria-label={`Podrobnosti k filmu ${row.title}`}
            className="expander"
            disabled={row.needsReview}
            title="Podrobnosti"
            type="button"
            onClick={() => setOpened(!opened)}
          >
            <ChevronIcon />
          </button>
        </td>
      </tr>
      {expanded ? (
        <tr className="detail" id={detailId}>
          <td colSpan={withRating ? 9 : 8}>
            <Detail {...props} />
          </td>
        </tr>
      ) : null}
    </tbody>
  );
});

/** „6169-star-wars“ povie viac než začiatok adresy, celá sa ukáže pri úprave. */
const shortLink = (url: string) => /\/film\/([^/]+)/.exec(url)?.[1] ?? url;

const isFilmLink = (url: string) => isValidCsfdFilmUrl(url) || Boolean(imdbIdFrom(url) || rtIdFrom(url));

function LinkInput({ row, matcher }: { row: MovieRow; matcher: Matcher }) {
  const input = useRef<HTMLInputElement>(null);
  /** null = práve sa neupravuje */
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const editing = draft !== null;
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  function finish() {
    setDraft(null);
    setInvalid(false);
  }

  function commit(value: string) {
    const url = value.trim();
    if (url === row.csfdLink) return finish();
    if (!url) matcher.dismiss(row);
    else if (!matcher.setLink(row, url)) return setInvalid(true);
    finish();
  }

  return (
    <>
      <input
        ref={input}
        aria-invalid={invalid}
        aria-label={`ČSFD odkaz filmu ${row.title}`}
        autoComplete="off"
        className="field"
        inputMode="url"
        placeholder="Vlož odkaz z ČSFD"
        spellCheck={false}
        value={draft ?? shortLink(row.csfdLink)}
        onBlur={() => draft !== null && commit(draft)}
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onFocus={() => setDraft(draft ?? row.csfdLink)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit(event.currentTarget.value);
          if (event.key === "Escape") finish();
        }}
        onPaste={(event) => {
          // Vložený odkaz na film netreba potvrdzovať.
          const pasted = event.clipboardData.getData("text").trim();
          if (!isFilmLink(pasted)) return;
          event.preventDefault();
          commit(pasted);
          event.currentTarget.blur();
        }}
      />
      {invalid ? (
        <small className="field-error" role="alert">
          Toto nie je odkaz na film
        </small>
      ) : null}
    </>
  );
}

/** Hodnotenie, ktoré sa po kliknutí dá prepísať. */
function Rating({ row, onChange }: { row: MovieRow; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  if (draft === null) {
    return (
      <button
        aria-label={`Hodnotenie ${row.csfdRating || "chýba"}, upraviť`}
        className="pct-btn"
        title="Upraviť hodnotenie"
        type="button"
        onClick={() => setDraft(row.csfdRating.replace(/\D/g, ""))}
      >
        <PctBadge rating={row.csfdRating} />
      </button>
    );
  }
  return (
    <input
      autoFocus
      aria-label="Hodnotenie v percentách"
      className="field pct-input"
      inputMode="numeric"
      maxLength={3}
      value={draft}
      onBlur={() => {
        if (!cancelled.current) onChange(draft);
        cancelled.current = false;
        setDraft(null);
      }}
      onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelled.current = true;
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}

const KIND: Partial<Record<CsfdKind, string>> = {
  tv_film: "TV film",
  series: "seriál",
  episode: "epizóda",
  other: "iný typ"
};

/** Film z databázy, terajší pár a návrhy pod sebou, aby sa dali porovnať. */
function Detail({ row, active, working, withRating, matcher }: Props) {
  const { current, suggestions } = splitCandidates(row);
  const deciding = Boolean(row.needsReview);
  /** Potvrdený pár netreba potvrdzovať, aj keď má film iný rozpor. */
  const doubtful = deciding || (isSuspicious(row) && !row.manual && !row.evidence);
  const hint = (key: string) => (deciding && active ? key : undefined);
  return (
    <>
      <Conflicts matcher={matcher} row={row} />
      <ol className="compare">
        <Compared
          facts={[...factsOf(row), withRating && row.refRating ? "hodnotenie z IMDb/TMDb" : undefined]}
          label="V databáze"
          name={nameOf(row.title, row.year)}
          rating={withRating ? String(row.refRating ?? "") : undefined}
        />
        {row.csfdLink ? (
          <Compared
            action={doubtful ? { label: "Ponechať", hint: hint("P"), run: () => matcher.keep(row) } : undefined}
            evidence={current?.evidence ?? row.evidence}
            facts={current ? [KIND[current.kind], ...factsOf(current), current.altTitles?.[0]] : []}
            label="Terajší pár"
            name={current ? nameOf(current.title, current.year) : csfdSlugTitle(row.csfdLink) || "Film na ČSFD"}
            rating={withRating ? (current?.rating ?? row.csfdRating) : undefined}
            url={row.csfdLink}
          />
        ) : null}
        {suggestions.map((film, index) => {
          const best = deciding && index === 0 && film.verdict === "sure";
          return (
            <Compared
              key={film.url}
              action={{
                label: "Použiť",
                hint: hint(String(index + 1)),
                primary: best,
                run: () => matcher.pick(row, film)
              }}
              evidence={film.evidence}
              facts={[KIND[film.kind], ...factsOf(film), film.altTitles?.[0]]}
              label={best ? "Najlepší návrh" : `Návrh ${index + 1}`}
              name={nameOf(film.title, film.year)}
              rating={withRating ? (film.rating ?? "") : undefined}
              url={film.url}
            />
          );
        })}
      </ol>
      <div className="tools">
        <button className="btn" disabled={working} type="button" onClick={() => matcher.searchAgain(row)}>
          {row.csfdLink || row.status ? "Hľadať znova" : "Nájsť"}
        </button>
        <a className="btn" href={csfdSearchUrl(row.title)} rel="noreferrer" target="_blank">
          Hľadať na ČSFD
          <ExternalIcon size={13} />
        </a>
        {row.manual && !row.csfdLink ? null : (
          <button className="btn" type="button" onClick={() => matcher.dismiss(row)}>
            Nie je na ČSFD
            {deciding && active ? <kbd>N</kbd> : null}
          </button>
        )}
        {changeNote(row) ? (
          <button className="btn" type="button" onClick={() => matcher.revert(row)}>
            Vrátiť pôvodný stav
          </button>
        ) : null}
      </div>
    </>
  );
}

/** Odkazy, ktoré podľa krížovej kontroly patria inému filmu, a zlý rok. */
function Conflicts({ row, matcher }: { row: MovieRow; matcher: Matcher }) {
  const conflicts = conflictsOf(row);
  if (!conflicts.length) return null;
  const imdbId = row.crossIds?.imdb;
  return (
    <ul className="conflicts">
      {conflicts.map(({ about, text, hint }) => (
        <li key={about}>
          <WarnIcon size={14} />
          <span>
            {text}
            {hint ? `. ${hint}` : null}{" "}
            {about === "imdb" && imdbId ? (
              <button className="link-btn" type="button" onClick={() => matcher.fixImdb(row)}>
                Opraviť na {imdbId}
              </button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

const nameOf = (title: string, year?: string | null) => (year ? `${title} (${year})` : title);

type Facts = { directors?: string[]; cast?: string[]; minutes?: number };
const factsOf = ({ directors, cast, minutes }: Facts) => [
  directors?.slice(0, 2).join(", "),
  cast?.slice(0, 3).join(", "),
  minutes ? `${minutes} min` : undefined
];

type ComparedProps = {
  label: string;
  name: string;
  facts: (string | undefined)[];
  /** undefined = hodnotenia sa nezobrazujú */
  rating?: string;
  url?: string;
  evidence?: Evidence[];
  action?: { label: string; hint?: string; primary?: boolean; run: () => void };
};

function Compared({ label, name, facts, rating, url, evidence, action }: ComparedProps) {
  const details = facts.filter(Boolean).join(" · ");
  return (
    <li className={action?.primary ? "is-best" : undefined}>
      <span className="compare-label">{label}</span>
      {rating === undefined ? null : <PctBadge rating={rating} />}
      <div className="compare-body">
        {url ? (
          <a href={url} rel="noreferrer" target="_blank">
            {name}
            <ExternalIcon size={13} />
          </a>
        ) : (
          <b>{name}</b>
        )}
        {details ? <span className="compare-facts">{details}</span> : null}
        {evidence?.length ? <Why evidence={evidence} /> : null}
      </div>
      {action ? (
        <button className={`btn${action.primary ? " primary" : ""}`} type="button" onClick={action.run}>
          {action.label}
          {action.hint ? <kbd>{action.hint}</kbd> : null}
        </button>
      ) : null}
    </li>
  );
}
