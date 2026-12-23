# 🎬 Movie Database Comparator

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?logo=typescript)](https://www.typescriptlang.org)
[![Version](https://img.shields.io/badge/verzia-0.6.0-brightgreen)](#-changelog)

Párovač filmov s ČSFD pre [Filmovú databázu](https://github.com/bucala/Filmy). Ku každému filmu nájde správnu
stránku na ČSFD, zapíše hodnotenie, porovná odkazy na ČSFD, IMDb, TMDb a Rotten Tomatoes a výsledok vráti do databázy
v balíčku, ktorý zmení iba to, čo sa naozaj zmenilo.

## 🔁 Ako sa s ním pracuje

1. **Filmy** → Nastavenia → Dáta → **Export pre párovač** (filmy bez ČSFD, podľa filtra alebo všetky).
   Jeden film pošleš rovno z jeho detailu cez **Párovanie ČSFD**.
2. **Párovač** → **Nahrať súbor** → **Dopárovať**. Filmy, pri ktorých si nie je istý, čakajú v časti **Rozhodnúť**
   s návrhmi a dôvodmi.
3. **Krížová kontrola** nájde aj staré páry, ktoré patria inému filmu.
4. **Balíček pre Filmy** → vo Filmy **Import ČSFD**. Pred zápisom uvidíš každú zmenu a import sa dá vrátiť späť.

Rozrobená práca sa ukladá v prehliadači, takže sa dá kedykoľvek prerušiť. Pracuje sa iba v jednej karte naraz.

## 📥 Čo sa dá nahrať

Súbor sa rozpozná podľa obsahu, nie podľa prípony. Čo nie je zoznam filmov, sa odmietne s vysvetlením.

| Súbor | Čo sa z neho načíta |
|---|---|
| Export pre párovač z Filmy | jeden film, výber alebo celá databáza |
| `data.json` alebo úplná záloha z Filmy | celá databáza |
| CSV z Filmy, vlastné CSV s názvom a rokom | zoznam filmov, stĺpce sa nájdu podľa hlavičky |
| Aktualizačný balíček | filmy, ktoré sú v ňom |
| Staršie CSV a JSON z párovača, záloha práce | rozrobené párovanie |

Ak už máš niečo rozrobené, párovač sa opýta, či má filmy **pridať**, alebo zoznam **nahradiť**.

## 🎯 Ako párovač rozhoduje

Rovnaký názov má veľa filmov a rok sa medzi TMDb a ČSFD bežne líši. Názov a rok preto na zápis nestačia:

- **Zapíše sám** iba film s potvrdenou totožnosťou: sedí réžia, herci, dĺžka alebo ČSFD číslo z Wikidata a nič tomu
  neodporuje.
- **Dá na rozhodnutie** film s rovnakým názvom, ale inou réžiou, dvoch rovnocenných kandidátov, seriál alebo nezvyčajný
  rozdiel hodnotení (napríklad ČSFD 48 % oproti 77 % na IMDb a TMDb).
- **Existujúci pár nikdy neprepíše.** Ak nájde lepší, iba ho ponúkne.
- Ak zoznam obsahuje iba názov a rok, zapíše len úplnú zhodu, pri ktorej v blízkych rokoch nie je iný film toho mena.
- Ten istý film uložený dvakrát preberie hotový pár bez hľadania.

## 🔎 Krížová kontrola

[Wikidata](https://www.wikidata.org) má pri filme jeho čísla na ČSFD, IMDb, TMDb aj Rotten Tomatoes. Jedným dotazom sa
skontroluje sto filmov bez návštevy týchto stránok. Rozpor sa ukáže aj s filmom, ktorému odkaz v skutočnosti patrí.
Chýbajúce odkazy na IMDb a Rotten Tomatoes sa doplnia do balíčka. Páry, ktoré Wikidata potvrdí, už netreba na ČSFD
otvárať; ostatné sa dajú overiť priamo tam.

Podozrivé páry sú označené hneď po nahratí: odkaz vedie na iný názov, alebo sa hodnotenia príliš líšia.

## 🤝 Šetrnosť k ČSFD

Párovanie je zámerne pomalé.

- Vždy ide iba jedna stránka naraz, medzi stránkami sú aspoň 2 sekundy a po každom filme pauza 3 sekundy
  (v nastaveniach 2 až 15).
- Na film stačia zvyčajne jedna až dve stránky. Prečítané sa pamätá deň.
- Keď ČSFD nestíha alebo odmieta, párovač sa jej minútu až štvrť hodiny vôbec nepýta a potom pokračuje tým istým filmom.
  Po piatich čakaniach za sebou beh ukončí.
- Bot-ochranu Anubis rieši server rovnako ako [Filmy](https://github.com/bucala/Filmy) a získanú cookie si pamätá.

## 📦 Aktualizačný balíček

```json
{
  "format": "filmy-csfd-update",
  "version": 1,
  "exportedAt": "2026-12-23T10:00:00.000Z",
  "scope": "single",
  "checked": 1779,
  "rows": [
    {
      "id": 697, "num": 697, "tmdbId": "264660", "title": "Ex Machina", "year": "2015",
      "csfdUrl": "https://www.csfd.cz/film/342222-ex-machina/", "csfdRating": 77,
      "previousCsfdUrl": "https://www.csfd.cz/film/372802-poslove/", "previousCsfdRating": 48,
      "rtUrl": "https://www.rottentomatoes.com/m/ex_machina"
    }
  ]
}
```

- `scope` hovorí, či ide o jeden film (`single`), výber (`partial`) alebo celú databázu (`full`). V `rows` sú vždy iba
  zmenené filmy, `checked` je počet všetkých prejdených.
- Podľa `previous…` Filmy spozná, či sa film medzitým nezmenil inak, a takú zmenu nechá na potvrdenie.
- `"remove": true` zruší pár. Prázdny `csfdUrl` bez neho znamená, že sa pár nemení.

## 🚀 Spustenie

```bash
npm install
npm run dev
```

Aplikácia beží na [http://localhost:3000](http://localhost:3000). Kontrola pred nasadením:

```bash
npm run lint
npm test
npm run build
```

Odporúčané nasadenie je samostatná aplikácia na Verceli napojená na tento repozitár.

### Prístupový token

Ak chceš serverovú časť na Verceli chrániť, nastav premennú prostredia:

```text
CSFD_API_TOKEN=dlhy-interny-token
```

Rovnaký token potom zadaj v nastaveniach párovača. Bez premennej je prístup otvorený.

## 📂 Štruktúra projektu

```
app/
  api/search-csfd/route.ts    # nájde film na ČSFD a povie, či je to on
  api/csfd-film/route.ts      # overí jeden odkaz na ČSFD
  api/wikidata/route.ts       # čísla filmov na ostatných stránkach
  globals.css                 # farby a skiny prevzaté z Filmy
components/
  MatcherApp.tsx              # celá obrazovka
  SourcePanel, Toolbar        # nahratý súbor s počítadlami a tlačidlá
  FilmTable, FilmRow          # tabuľka filmov a rozhodovanie
  RunStrip, SettingsPanel     # priebeh párovania a nastavenia
hooks/
  useMatcher.ts, useOneTab.ts # stav aplikácie, práca iba v jednej karte
lib/
  import.ts                   # rozpoznanie a načítanie súboru
  matcher.ts, match-run.ts    # rozrobená práca a šetrný beh párovania
  csfd-match.ts, title.ts     # rozhodovanie, či je to ten istý film
  csfd-service.ts             # čo najmenej stránok na film a pamäť
  csfd-fetch.ts, pace.ts      # sťahovanie z ČSFD po jednej stránke, Anubis
  csfd-parse.ts               # čítanie stránok ČSFD
  crosscheck.ts, wikidata.ts  # krížová kontrola
  update-package.ts           # balíček pre Filmy a záloha práce
tests/                        # testy bez prístupu na internet
```

## 📝 Changelog

### v0.6.0 — 2026-12-23
- 🎯 **Správny film, nie iba rovnaký názov**: o páre rozhoduje réžia, herci, dĺžka a číslo z Wikidata. Nejasné filmy
  čakajú na rozhodnutie s návrhmi a dôvodmi
- 🔎 **Krížová kontrola** ČSFD, IMDb, TMDb a Rotten Tomatoes cez Wikidata, podozrivé páry sú označené hneď po nahratí
- 📦 **Balíček pre Filmy**: iba zmenené filmy aj s pôvodnou hodnotou. Import vo Filmy ukáže náhľad a dá sa vrátiť
- 📥 Rozpoznanie súboru podľa obsahu: jeden film, výber, celá databáza, starší export aj rozrobená práca
- 🤝 Šetrnejšie k ČSFD: jedna stránka naraz, pauzy, denná pamäť a čakanie pri preťažení
- 🧰 Prehľadná tabuľka s počítadlami, rozhodovanie klávesmi, vrátenie krokov späť, úzke okno aj mobil
- 🔗 Film sa dá poslať rovno z detailu vo Filmy a druhá karta neprepíše rozrobenú prácu
- 🐞 **Oprava**: od júna 2026 (PR #8) tlačidlo **Spárovať** prepisovalo aj hotové a ručne opravené páry. Teraz sa hotový
  pár zmení iba po tvojom potvrdení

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
