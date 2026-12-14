# 🎬 Movie Database Comparator

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?logo=typescript)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4-38bdf8?logo=tailwindcss)](https://tailwindcss.com)
[![Version](https://img.shields.io/badge/verzia-0.5.0-brightgreen)](#changelog)

Webová aplikácia na párovanie TMDb exportu s ČSFD odkazmi a hodnoteniami. Nahraj CSV z Excelu, spusti automatické vyhľadávanie a získaj ČSFD linky aj % hodnotenia filmov v jednom exporte.

Odporúčaný deployment model: samostatná interná Vercel aplikácia napojená na tento GitHub repozitár. Hlavná Filmová databáza na ňu môže odkazovať ako na admin nástroj; matcher jadro je oddelené v `lib/csfd-match.ts`, takže sa dá neskôr presunúť do monorepa alebo vložiť ako subaplikácia.

## ✨ Funkcie

| Funkcia | Popis |
|---|---|
| 📤 Upload CSV | Nahratie exportu z TMDb (Excel/CSV) |
| 📥 Import JSON | Obnovenie predchádzajúcej session zo zálohy |
| 🔍 Automatické párovanie | Server-side vyhľadávanie na ČSFD pomocou Levenshtein algoritmu |
| ⭐ ČSFD Hodnotenie | Automatické načítanie % hodnotenia + ručná oprava kliknutím |
| 📊 Filtre | Filter podľa stavu párovania aj podľa % hodnotenia |
| ⏭ Ignorovať hodnotenie | Preškrtnúť scraping hodnotenia (rýchlejšie párovanie) |
| ✏️ Manuálna editácia | Manuálne zadanie ČSFD linku alebo hodnotenia |
| 📁 Export CSV / JSON | Export obohatených dát s ČSFD linkami a hodnoteniami |
| 🌙 Dark / Light režim | Prepínanie témy, uloženie do localStorage |
| 📈 Progress bar | Vizualizácia priebehu párovania |

## 🚀 Spustenie

```bash
npm install
npm run dev
```

Aplikácia beží na [http://localhost:3000](http://localhost:3000).

Produkčné overenie:

```bash
npm run lint
npm run test
npm run build
```

## 🔐 Interný API token

Ak chceš chrániť `/api/search-csfd` na Verceli, nastav environment premennú:

```text
CSFD_API_TOKEN=dlhy-interny-token
```

Používateľ potom zadá rovnaký token do interného token poľa v aplikácii. Bez tejto premennej ostáva endpoint otvorený pre lokálny vývoj.

## 📂 Štruktúra projektu

```
app/
  api/search-csfd/route.ts    # POST {title, year, skipRating} → ČSFD odkaz, skóre, kandidáti, hodnotenie
  api/csfd-rating/route.ts    # POST {url} → % hodnotenie filmu
  layout.tsx, page.tsx, globals.css   # vizuál prevzatý z Filmy (MD3, Roboto, 6 skinov)
components/
  MatcherApp.tsx              # hlavička, akčný rail, filtre, zoznam, toast
  MovieTableRow.tsx           # karta filmu (odkaz, kandidáti, ČSFD % odznak)
  SettingsPanel.tsx           # skiny, párovanie, token
hooks/
  useMovieMatching.ts         # párovanie s opakovaním pri 429/503 a auto-stopom
lib/
  csfd-fetch.ts               # HTTP na ČSFD + riešenie Anubis bot-ochrany
  csfd-match.ts               # parsovanie výsledkov a skórovanie zhody
  csfd-service.ts             # vyhľadávanie s fallback dotazmi + cache
  csfd-url.ts                 # URL pomôcky (bez cheerio)
  csv.ts                      # import CSV / JSON (aj data.json z Filmy), export
```

## 🛡️ ČSFD bot-ochrana

ČSFD od decembra 2026 vracia namiesto stránok proof-of-work výzvu Anubis. Server ju rieši rovnako ako
[Filmy](https://github.com/bucala/Filmy) (`api/csfd.js`): vyrieši SHA-256 PoW, uplatní ju a získanú
auth cookie si pamätá, takže pri hromadnom párovaní sa výzva rieši iba raz na inštanciu.

## 🔁 Spolupráca s Filmy

1. Filmy → Nastavenia → **Export CSV** (alebo priamo `data.json`).
2. Matcher → **Nahrať CSV** → **Spárovať**; riadky „Overiť“ / „Nenašlo sa“ dorieš výberom kandidáta.
3. **Export CSV/JSON** → vo Filmy **Import z ČSFD matchera** (páruje podľa TMDb ID, potom podľa #).

## 📝 Changelog

### v0.5.0 — 2026-12-14
- 🛡️ Riešenie novej ČSFD bot-ochrany (Anubis proof-of-work) podľa Filmy, s pamätaním cookie
- 🎯 Presnejšie párovanie: parsovanie `film-title-name`, originálne názvy, tolerancia roka ±1–2,
  rozlíšenie pokračovaní (II vs III), členov (The/A), podtitulov, penalizácia seriálov a epizód,
  fallback dotazy (názov → hlavný názov → názov + rok), priame presmerovanie na film
- 🧩 Kandidáti pri nejasných / nenájdených filmoch — výber jedným klikom, stav „Overiť“
- ⭐ Nový endpoint `/api/csfd-rating`, „Dopárovať“ dočíta aj chýbajúce hodnotenia
- 🐞 Opravy: rate-limit 30/min blokoval bežné párovanie, HTTP chyby sa hlásili ako „Nenašlo sa“,
  „Zastaviť“ mohlo spustiť dva behy naraz
- 📥 Automatická detekcia hlavičky CSV, import `data.json` z Filmy, automatické ukladanie práce
- 🎨 Nový vizuál podľa Filmy: MD3, Roboto, 6 skinov, hlavička s vyhľadávaním (`/`), akčný rail, ČSFD % odznaky

### v0.4.0 — 2026-05-31
- ✨ Filter **Hodnotenie** — dropdown s rozsahmi: Všetky / Bez hodnotenia / ≥70% / 50–69% / <50%
- ✨ **Ručná úprava hodnotenia** — kliknutím na badge sa otvorí inline input (0–100), potvrdenie Enterom alebo kliknutím inam
- ✨ **Ignorovať hodnotenie** — zaškrkávatko v Nastaveniach; keď zapínaté: stĺpec Hodnotenie sa skryje, filter hodnotenia zmizne, API preskakuje scraping (rýchlejšie párovanie)
- 🧹 Refaktor SVG ikon do pomocných komponentov (`UploadIcon`, `GearIcon`, `PencilIcon`, ...)

### v0.3.0 — 2026-05-31
- ✨ Nový stĺpec **ČSFD Hodnotenie** — automaticky načítava % hodnotenie z detailovej stránky každého spárovaného filmu
- 🎨 Farebný `RatingBadge` komponent: zelená ≥70%, oranžová 50–69%, červená <50%
- 💾 Hodnotenie sa ukladá do CSV aj JSON exportu a načítava pri JSON importe

### v0.2.0 — 2026-05-30
- ✨ Import JSON — obnovenie predchádzajúcej session
- ✨ Filter statusov s počítadlom
- ✨ Stĺpec `#` (poradové číslo z importu)
- ✨ Dark / Light mode (⚙ ikona, localStorage)
- ✨ Progress bar počas párovania
- 🐛 Oprava `localId` kolízie
- 🐛 UTF-8 BOM pre Excel
- 🐛 Status `idle` po vymazaní linku
- 🔧 Vylepšený scraper

### v0.1.0 — 2026-05-29
- 🎉 Prvé vydanie
- Základné CSV párovanie TMDb → ČSFD
- Levenshtein fuzzy matching
- Manuálna editácia linkov
- Export CSV a JSON
