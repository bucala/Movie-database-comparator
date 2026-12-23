"use client";

import { Dialog } from "@/components/Dialog";
import { CloseIcon } from "@/components/icons";
import type { Prefs } from "@/hooks/usePrefs";
import { SKINS, type Skin } from "@/lib/theme";
import { MATCH_DELAY_MAX_MS, MATCH_DELAY_MIN_MS } from "@/lib/types";

export const APP_VERSION = "0.6.0";

type Props = {
  open: boolean;
  onClose: () => void;
  skin: Skin;
  onSkinChange: (skin: Skin) => void;
  prefs: Prefs;
  onPrefsChange: (change: Partial<Prefs>) => void;
  hasRows: boolean;
  onBackup: () => void;
  onClear: () => void;
};

export function SettingsPanel(props: Props) {
  const { open, onClose, skin, onSkinChange, prefs, onPrefsChange, hasRows, onBackup, onClear } = props;
  return (
    <Dialog className="sett" open={open} titleId="sett-title" onClose={onClose}>
      <div className="sett-head">
        <h2 id="sett-title">Nastavenia</h2>
        <button aria-label="Zavrieť nastavenia" className="btn icon" type="button" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>

      <section>
        <h3>Párovanie</h3>
        <div className="sett-row">
          <label htmlFor="delay">
            Pauza medzi filmami: <b>{prefs.delayMs / 1000} s</b>
            <small>
              Filmy idú po jednom a po každom sa čaká, aby ČSFD nebola preťažená. Dlhšia pauza je k nej ohľaduplnejšia.
            </small>
          </label>
          <input
            id="delay"
            max={MATCH_DELAY_MAX_MS}
            min={MATCH_DELAY_MIN_MS}
            step={500}
            type="range"
            value={prefs.delayMs}
            onChange={(event) => onPrefsChange({ delayMs: Number(event.target.value) })}
          />
        </div>
        <label className="sett-row is-inline">
          <span>
            Hodnotenia z ČSFD
            <small>Pri párovaní zapisovať aj hodnotenie v percentách.</small>
          </span>
          <input
            checked={prefs.withRating}
            className="switch"
            role="switch"
            type="checkbox"
            onChange={(event) => onPrefsChange({ withRating: event.target.checked })}
          />
        </label>
        <div className="sett-row">
          <label htmlFor="token">
            Prístupový token
            <small>
              Iba ak má server nastavenú premennú <code>CSFD_API_TOKEN</code>. Ukladá sa len v tomto prehliadači.
            </small>
          </label>
          <input
            autoComplete="off"
            className="field"
            id="token"
            type="password"
            value={prefs.apiToken}
            onChange={(event) => onPrefsChange({ apiToken: event.target.value })}
          />
        </div>
      </section>

      <section>
        <h3>Vzhľad</h3>
        <div className="skins" role="radiogroup" aria-label="Farby">
          {SKINS.map(({ id, name, desc, swatch }) => (
            <label key={id} className="skin" title={desc}>
              <input checked={skin === id} name="skin" type="radio" onChange={() => onSkinChange(id)} />
              <span className="skin-swatch" aria-hidden="true">
                {swatch.map((color) => (
                  <i key={color} style={{ background: color }} />
                ))}
              </span>
              {name}
            </label>
          ))}
        </div>
      </section>

      <section>
        <h3>Rozrobená práca</h3>
        <p className="sett-note">
          Ukladá sa sama v tomto prehliadači. Zálohu môžeš neskôr nahrať späť, aj na inom počítači.
        </p>
        <div className="sett-btns">
          <button className="btn" disabled={!hasRows} type="button" onClick={onBackup}>
            Stiahnuť zálohu
          </button>
          <button className="btn danger" disabled={!hasRows} type="button" onClick={onClear}>
            Vymazať zoznam
          </button>
        </div>
      </section>

      <section>
        <h3>Spolupráca s Filmy</h3>
        <ol className="sett-steps">
          <li>
            Vo Filmy otvor <b>Nastavenia → Dáta → Export pre párovač</b>, alebo sem nahraj celý <code>data.json</code>.
            Jeden film pošleš rovno z jeho detailu cez <b>Párovanie ČSFD</b>.
          </li>
          <li>
            Klikni na <b>Dopárovať</b> a rozhodni nejasné filmy.
          </li>
          <li>
            Stiahni <b>Balíček pre Filmy</b> a vo Filmy ho nahraj cez <b>Import ČSFD</b>. Pred zápisom uvidíš náhľad zmien.
          </li>
        </ol>
      </section>

      <section className="only-keyboard">
        <h3>Klávesy pri rozhodovaní</h3>
        <dl className="keys">
          <dt>1–5</dt>
          <dd>použiť návrh</dd>
          <dt>P</dt>
          <dd>ponechať pár</dd>
          <dt>N</dt>
          <dd>nie je na ČSFD</dd>
          <dt>O</dt>
          <dd>hľadať na ČSFD</dd>
          <dt>Z</dt>
          <dd>vrátiť späť</dd>
          <dt>↑ ↓</dt>
          <dd>iný film</dd>
          <dt>/</dt>
          <dd>hľadať v zozname</dd>
        </dl>
      </section>

      <p className="sett-version">Párovač ČSFD {APP_VERSION}</p>
    </Dialog>
  );
}
