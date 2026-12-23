import { LogoIcon } from "@/components/icons";
import type { View } from "@/lib/rows";

/** Prvé otvorenie: čo sa dá nahrať. */
export function StartState() {
  return (
    <div className="empty">
      <LogoIcon size={40} />
      <h2>Nahraj filmy na párovanie</h2>
      <p>
        Súbor sa rozpozná sám: export pre párovač alebo CSV z Filmy, celý <code>data.json</code>, záloha databázy,
        aktualizačný balíček aj rozpracované párovanie.
      </p>
    </div>
  );
}

/** Párovač už beží na inej karte. */
export function OtherTabState({ filmSent, onTakeOver }: { filmSent: boolean; onTakeOver: () => void }) {
  return (
    <div className="empty">
      <LogoIcon size={40} />
      <h2>Párovač máš otvorený na inej karte</h2>
      <p>
        {filmSent
          ? "Film sa tam práve overuje, túto kartu môžeš zavrieť."
          : "Práca sa ukladá iba z jednej karty, aby sa nič neprepísalo."}
      </p>
      <button className="btn" type="button" onClick={onTakeOver}>
        Pokračovať tu
      </button>
    </div>
  );
}

const NOTHING: Record<View, string> = {
  all: "Zoznam je prázdny",
  decide: "Nič nečaká na rozhodnutie",
  missing: "Všetky filmy majú ČSFD",
  changed: "Zatiaľ žiadne zmeny ČSFD",
  paired: "Zatiaľ nie je nič spárované"
};

type Props = {
  view: View;
  /** Zapnuté je hľadanie alebo filter. */
  narrowed: boolean;
  onReset: () => void;
};

export function EmptyState({ view, narrowed, onReset }: Props) {
  return (
    <div className="empty">
      <h2>{narrowed ? "Nič nevyhovuje hľadaniu" : NOTHING[view]}</h2>
      {narrowed || view !== "all" ? (
        <button className="btn" type="button" onClick={onReset}>
          {narrowed ? "Zrušiť hľadanie a filter" : "Zobraziť všetky filmy"}
        </button>
      ) : null}
    </div>
  );
}
