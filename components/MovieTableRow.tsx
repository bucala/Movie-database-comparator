"use client";

import { memo, useState } from "react";
import { PctBadge, StatusChip } from "@/components/badges";
import { ExternalIcon, RefillIcon, StarIcon } from "@/components/icons";
import { isValidCsfdFilmUrl, normalizeCsfdUrl } from "@/lib/csfd-url";
import type { CsfdCandidate, MovieRow } from "@/lib/types";

const KIND_LABEL: Record<string, string> = { series: "seriál", tv_film: "TV film", other: "iné" };

type Props = {
  row: MovieRow;
  showRating: boolean;
  busy: boolean;
  onUpdate: (localId: string, patch: Partial<MovieRow>) => void;
  onRematch: (localId: string) => void;
  onPickCandidate: (localId: string, candidate: CsfdCandidate) => void;
  onFetchRating: (localId: string) => void;
};

export function extractCsfdId(link: string): string {
  return link.match(/\/film\/(\d+)/)?.[1] ?? "";
}

function MovieRowCard({ row, showRating, busy, onUpdate, onRematch, onPickCandidate, onFetchRating }: Props) {
  const [editingRating, setEditingRating] = useState(false);
  const [draftRating, setDraftRating] = useState("");

  const csfdId = extractCsfdId(row.csfdLink);
  const linkInvalid = Boolean(row.csfdLink) && !isValidCsfdFilmUrl(row.csfdLink);
  const loading = row.status === "loading";
  const showCandidates =
    Boolean(row.candidates?.length) && (row.status === "not_found" || row.needsReview);

  function commitRating() {
    const raw = draftRating.replace(/[^0-9]/g, "").slice(0, 3);
    const num = parseInt(raw, 10);
    onUpdate(row.localId, { csfdRating: raw === "" ? "" : `${Math.min(num, 100)}%` });
    setEditingRating(false);
  }

  return (
    <article className={`mrow${loading ? " is-loading" : ""}${row.needsReview ? " is-review" : ""}`}>
      <div className="lnum">{row.orderNumber || "—"}</div>

      <div>
        <div className="ltitle">{row.title || <em style={{ color: "var(--text3)" }}>bez názvu</em>}</div>
        <div className="lmeta">
          {row.year ? <span>{row.year}</span> : null}
          {row.tmdbId ? (
            row.tmdbLink ? (
              <a href={row.tmdbLink} rel="noreferrer" target="_blank">TMDb {row.tmdbId}</a>
            ) : (
              <span>TMDb {row.tmdbId}</span>
            )
          ) : null}
          {csfdId ? <span>ČSFD {csfdId}</span> : null}
          <StatusChip row={row} />
          {row.matchScore != null && row.status === "matched" ? (
            <span title="Skóre zhody názvu a roku">zhoda {row.matchScore}</span>
          ) : null}
        </div>
        {row.message ? (
          <div className={`lmsg${row.status === "error" ? " err" : ""}`}>{row.message}</div>
        ) : null}
      </div>

      <div className="mrow-csfd">
        <input
          aria-label={`ČSFD odkaz pre ${row.title}`}
          className={`admin-inp${linkInvalid ? " invalid" : ""}`}
          placeholder="https://www.csfd.cz/film/…"
          spellCheck={false}
          type="url"
          value={row.csfdLink}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && isValidCsfdFilmUrl(v)) {
              const normalized = normalizeCsfdUrl(v);
              if (normalized !== row.csfdLink) onUpdate(row.localId, { csfdLink: normalized });
            }
          }}
          onChange={(e) =>
            onUpdate(row.localId, {
              csfdLink: e.target.value,
              status: e.target.value.trim() ? "matched" : "idle",
              needsReview: false
            })
          }
        />
        {showCandidates ? (
          <div className="cands">
            <span className="cands-lbl">Kandidáti:</span>
            {row.candidates!.slice(0, 5).map((c) => (
              <button
                key={c.url}
                className={`cand${c.url === row.csfdLink ? " current" : ""}`}
                title={`${c.title}${c.altTitles?.length ? ` · ${c.altTitles.join(", ")}` : ""}\n${c.url}`}
                type="button"
                onClick={() => onPickCandidate(row.localId, c)}
              >
                <span className="cand-t">{c.title}{c.year ? ` (${c.year})` : ""}</span>
                {c.kind && KIND_LABEL[c.kind] ? <span className="cand-k">{KIND_LABEL[c.kind]}</span> : null}
                <span className="cand-s">{c.score}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mrow-side">
        {showRating ? (
          editingRating ? (
            <input
              autoFocus
              aria-label="Upraviť hodnotenie"
              className="pct-edit"
              inputMode="numeric"
              placeholder="%"
              value={draftRating}
              onBlur={commitRating}
              onChange={(e) => setDraftRating(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRating();
                if (e.key === "Escape") setEditingRating(false);
              }}
            />
          ) : (
            <PctBadge
              rating={row.csfdRating}
              title="Klikni pre ručnú úpravu hodnotenia"
              onClick={() => {
                setDraftRating(row.csfdRating.replace(/[^0-9]/g, ""));
                setEditingRating(true);
              }}
            />
          )
        ) : null}
        {showRating ? (
          <button
            aria-label="Načítať hodnotenie z ČSFD"
            className="icon-btn"
            disabled={busy || !csfdId}
            title="Načítať hodnotenie z ČSFD"
            type="button"
            onClick={() => onFetchRating(row.localId)}
          >
            <StarIcon size={16} />
          </button>
        ) : null}
        <button
          aria-label="Hľadať znova na ČSFD"
          className={`icon-btn${loading ? " spin" : ""}`}
          disabled={busy || !row.title}
          title="Hľadať znova na ČSFD"
          type="button"
          onClick={() => onRematch(row.localId)}
        >
          <RefillIcon size={16} />
        </button>
        <a
          aria-disabled={!csfdId}
          aria-label="Otvoriť na ČSFD"
          className="icon-btn"
          href={csfdId ? row.csfdLink : undefined}
          rel="noreferrer"
          target="_blank"
          title="Otvoriť na ČSFD"
        >
          <ExternalIcon />
        </a>
      </div>
    </article>
  );
}

export const MovieTableRow = memo(MovieRowCard);
