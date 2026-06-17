"use client";

import { useState } from "react";
import { RatingBadge, StatusBadge } from "@/components/badges";
import { PencilIcon } from "@/components/icons";
import type { MovieRow } from "@/lib/types";

function extractCsfdId(link: string): string {
  return link.match(/\/film\/(\d+)/)?.[1] ?? "";
}

type Props = {
  row: MovieRow;
  showRatingCol: boolean;
  onUpdate: (localId: string, patch: Partial<MovieRow>) => void;
};

export function MovieTableRow({ row, showRatingCol, onUpdate }: Props) {
  const [editingRating, setEditingRating] = useState(false);
  const [draftRating, setDraftRating] = useState("");

  const csfdId = extractCsfdId(row.csfdLink);

  function startEdit() {
    setEditingRating(true);
    setDraftRating(row.csfdRating.replace("%", ""));
  }

  function commitRating() {
    const raw = draftRating.replace(/[^0-9]/g, "").slice(0, 3);
    const num = parseInt(raw);
    const val = raw === "" ? "" : num > 100 ? "100%" : `${num}%`;
    onUpdate(row.localId, { csfdRating: val });
    setEditingRating(false);
    setDraftRating("");
  }

  function cancelEdit() {
    setEditingRating(false);
    setDraftRating("");
  }

  return (
    <tr className="align-top border-t" style={{ borderColor: "var(--border)" }}>
      <td className="whitespace-nowrap px-4 py-3 text-sm tabular-nums" style={{ color: "var(--text-faint)" }}>
        {row.orderNumber || "—"}
      </td>
      <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums" style={{ color: "var(--text)" }}>
        {row.tmdbId}
      </td>
      <td className="min-w-64 px-4 py-3">
        <div className="font-medium" style={{ color: "var(--text)" }}>{row.title}</div>
        {row.tmdbLink ? (
          <a
            className="mt-1 inline-block text-xs underline-offset-2 hover:underline"
            href={row.tmdbLink}
            rel="noreferrer"
            style={{ color: "var(--text-faint)" }}
            target="_blank"
          >
            TMDb
          </a>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-4 py-3" style={{ color: "var(--text-muted)" }}>
        {row.year}
      </td>
      <td className="min-w-40 px-4 py-3">
        <StatusBadge status={row.status} />
        {row.message ? (
          <p className="mt-1 text-xs" style={{ color: "var(--text-faint)" }}>{row.message}</p>
        ) : null}
      </td>
      <td
        className="whitespace-nowrap px-4 py-3 font-medium tabular-nums"
        style={{ color: csfdId ? "var(--spruce)" : "var(--text-faint)" }}
      >
        {csfdId || "—"}
      </td>
      <td className="min-w-80 px-4 py-3">
        <input
          className="w-full rounded-md border px-3 py-2 text-sm outline-none transition"
          placeholder="https://www.csfd.cz/film/..."
          style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
          type="url"
          value={row.csfdLink}
          onChange={(e) =>
            onUpdate(row.localId, {
              csfdLink: e.target.value,
              status: e.target.value ? "matched" : "idle"
            })
          }
        />
      </td>
      {showRatingCol && (
        <td className="whitespace-nowrap px-4 py-3">
          {editingRating ? (
            <input
              autoFocus
              aria-label="Upraviť hodnotenie"
              className="w-20 rounded-md border px-2 py-1 text-center text-sm font-bold outline-none transition"
              placeholder="0-100"
              style={{ background: "var(--surface)", borderColor: "var(--spruce)", color: "var(--text)" }}
              type="text"
              value={draftRating}
              onChange={(e) => setDraftRating(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
              onBlur={commitRating}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRating();
                if (e.key === "Escape") cancelEdit();
              }}
            />
          ) : (
            <button
              className="group flex items-center gap-1.5 rounded px-1 py-0.5 transition hover:opacity-80"
              title="Klikni pre úpravu hodnotenia"
              type="button"
              onClick={startEdit}
            >
              {row.csfdRating ? (
                <RatingBadge rating={row.csfdRating} />
              ) : (
                <span className="text-xs" style={{ color: "var(--text-faint)" }}>—</span>
              )}
              <PencilIcon />
            </button>
          )}
        </td>
      )}
      <td className="whitespace-nowrap px-4 py-3">
        {row.csfdLink ? (
          <a
            className="font-semibold underline-offset-2 hover:underline"
            href={row.csfdLink}
            rel="noreferrer"
            style={{ color: "var(--spruce)" }}
            target="_blank"
          >
            Otvoriť
          </a>
        ) : (
          <span style={{ color: "var(--text-faint)" }}>—</span>
        )}
      </td>
    </tr>
  );
}
