"use client";

import { useEffect } from "react";
import { GearIcon } from "@/components/icons";
import { SKINS, type Skin } from "@/lib/theme";
import { MATCH_DELAY_DEFAULT_MS, MATCH_DELAY_MAX_MS, MATCH_DELAY_MIN_MS } from "@/lib/types";

export const APP_VERSION = "0.5.0";

type Props = {
  open: boolean;
  onClose: () => void;
  skin: Skin;
  onSkinChange: (skin: Skin) => void;
  skipFirstRow: boolean;
  onSkipFirstRowChange: (v: boolean) => void;
  ignoreRating: boolean;
  onIgnoreRatingChange: (v: boolean) => void;
  matchDelayMs: number;
  onMatchDelayChange: (v: number) => void;
  apiToken: string;
  onApiTokenChange: (v: string) => void;
};

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="sw">
      <input aria-label={label} checked={checked} role="switch" type="checkbox" onChange={(e) => onChange(e.target.checked)} />
      <span className="sw-track" />
      <span className="sw-thumb" />
    </span>
  );
}

export function SettingsPanel(props: Props) {
  const { open, onClose } = props;

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div aria-label="Nastavenia" aria-modal="true" className="sett-ov" role="dialog">
      <div className="sett-inner">
        <div className="sett-title">
          <span>
            <GearIcon />
            Nastavenia
          </span>
          <button className="admin-close" type="button" onClick={onClose}>
            ✕ Zavrieť
          </button>
        </div>

        <div className="sett-sec">Vzhľad</div>
        <div className="skin-grid" role="radiogroup" aria-label="Skin">
          {SKINS.map((s) => (
            <button
              key={s.id}
              aria-checked={props.skin === s.id}
              className={`skin-chip${props.skin === s.id ? " active" : ""}`}
              role="radio"
              type="button"
              onClick={() => props.onSkinChange(s.id)}
            >
              <span className="skin-prev" aria-hidden="true">
                {s.swatch.map((c) => (
                  <span key={c} style={{ background: c }} />
                ))}
              </span>
              <span className="skin-info">
                <span className="skin-name">
                  {s.name} <span className="skin-mode">{s.mode}</span>
                </span>
                <span className="skin-desc">{s.desc}</span>
              </span>
              <span className="skin-check" aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="sett-sec">Párovanie</div>
        <div className="sett-grp">
          <label className="sett-row">
            <div>
              <div className="sett-row-t">Načítavať ČSFD hodnotenie</div>
              <div className="sett-row-h">Pri každom spárovanom filme stiahne aj % hodnotenie. Vypnutím je párovanie rýchlejšie.</div>
            </div>
            <Switch checked={!props.ignoreRating} label="Načítavať hodnotenie" onChange={(v) => props.onIgnoreRatingChange(!v)} />
          </label>
          <label className="sett-row">
            <div>
              <div className="sett-row-t">Vždy ignorovať prvý riadok CSV</div>
              <div className="sett-row-h">Hlavička exportu matchera sa rozpozná automaticky — toto zapni iba pri inej hlavičke.</div>
            </div>
            <Switch checked={props.skipFirstRow} label="Ignorovať prvý riadok" onChange={props.onSkipFirstRowChange} />
          </label>
          <div className="sett-row" style={{ display: "block" }}>
            <label className="sett-row-t" htmlFor="match-delay">
              Oneskorenie medzi filmami: <b>{props.matchDelayMs} ms</b>
            </label>
            <div className="sett-row-h" style={{ marginBottom: 8 }}>
              Ohľaduplnosť voči ČSFD. Pri chybách „Príliš veľa požiadaviek“ ho zvýš.
            </div>
            <input
              className="range"
              id="match-delay"
              max={MATCH_DELAY_MAX_MS}
              min={MATCH_DELAY_MIN_MS}
              step={50}
              type="range"
              value={props.matchDelayMs}
              onChange={(e) => props.onMatchDelayChange(Number(e.target.value))}
            />
            <div className="range-scale">
              <span>{MATCH_DELAY_MIN_MS} ms</span>
              <button className="link-btn" type="button" onClick={() => props.onMatchDelayChange(MATCH_DELAY_DEFAULT_MS)}>
                Predvolené
              </button>
              <span>{MATCH_DELAY_MAX_MS} ms</span>
            </div>
          </div>
        </div>

        <div className="sett-sec">Prístup k API</div>
        <div className="sett-grp">
          <div className="sett-row" style={{ display: "block" }}>
            <label className="sett-row-t" htmlFor="api-token">Interný token (CSFD_API_TOKEN)</label>
            <div className="sett-row-h" style={{ marginBottom: 8 }}>
              Potrebný iba ak je na Verceli nastavená premenná <code>CSFD_API_TOKEN</code>. Ukladá sa len v tomto prehliadači.
            </div>
            <input
              autoComplete="off"
              className="admin-inp"
              id="api-token"
              placeholder="Token z Vercelu"
              type="password"
              value={props.apiToken}
              onChange={(e) => props.onApiTokenChange(e.target.value)}
            />
          </div>
        </div>

        <div className="sett-sec">Použitie s Filmy</div>
        <div className="sett-grp">
          <div className="sett-row" style={{ display: "block" }}>
            <div className="sett-row-h" style={{ marginTop: 0 }}>
              1. Vo Filmy: <b>Nastavenia → Export CSV</b> (alebo nahraj priamo <code>data.json</code>).<br />
              2. Tu: <b>Nahrať CSV</b> → <b>Spárovať</b>, nejasné riadky („Overiť“) skontroluj a vyber kandidáta.<br />
              3. <b>Export CSV / JSON</b> a vo Filmy <b>Import z ČSFD matchera</b> — páruje sa podľa TMDb ID, inak podľa #.
            </div>
          </div>
        </div>

        <p className="sett-key-st" style={{ marginTop: 24, textAlign: "center" }}>
          ČSFD Matcher v{APP_VERSION}
        </p>
      </div>
    </div>
  );
}
