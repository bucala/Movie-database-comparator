"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { ChoiceDialog, type Question } from "@/components/ChoiceDialog";
import { EmptyState, OtherTabState, StartState } from "@/components/EmptyState";
import { FilmTable } from "@/components/FilmTable";
import { GearIcon, LogoIcon } from "@/components/icons";
import { RunStrip } from "@/components/RunStrip";
import { SettingsPanel } from "@/components/SettingsPanel";
import { SourcePanel } from "@/components/SourcePanel";
import { Toast } from "@/components/Toast";
import { Toolbar } from "@/components/Toolbar";
import { useFileDrop } from "@/hooks/useFileDrop";
import { useMatcher } from "@/hooks/useMatcher";
import { useOneTab } from "@/hooks/useOneTab";
import { usePrefs } from "@/hooks/usePrefs";
import { downloadTextFile, movieRowsToCsv } from "@/lib/csv";
import { importFile, importSentFilm, isSameRecord, type ImportedFile } from "@/lib/import";
import { listRows, type ListOptions } from "@/lib/list";
import { sureSuggestions, type CheckOffer, type Notice } from "@/lib/matcher";
import { duration, films, plural } from "@/lib/plural";
import { countRows, firstView, isInView, type View } from "@/lib/rows";
import { applySkin, DEFAULT_SKIN, getInitialSkin, type Skin } from "@/lib/theme";
import { buildSessionBackup, buildUpdatePackage } from "@/lib/update-package";

const SHOW_ALL: ListOptions = { search: "", filter: "all", sort: "order", descending: false };

export function MatcherApp() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [skin, setSkin] = useState<Skin>(DEFAULT_SKIN);
  const [prefs, updatePrefs] = usePrefs();
  const { here, sent, clearSent, takeOver } = useOneTab();
  const { matcher, state, ready } = useMatcher(here === true, prefs, setNotice);
  const { rows, source, progress } = state;
  const [view, setView] = useState<View>("all");
  const [options, setOptions] = useState(SHOW_ALL);

  useEffect(() => setSkin(getInitialSkin()), []);
  // Po obnovení rozrobenej práce pokračuj tam, kde je čo robiť.
  useEffect(() => {
    if (ready) setView(firstView(matcher.getState().rows));
  }, [ready, matcher]);

  const { withRating } = prefs;
  const counts = useMemo(() => countRows(rows, withRating), [rows, withRating]);
  const search = useDeferredValue(options.search);
  const visible = useMemo(
    () => listRows(rows.filter((row) => isInView(row, view)), { ...options, search }),
    [rows, view, options, search]
  );
  const sure = useMemo(() => (view === "decide" ? sureSuggestions(rows).length : 0), [rows, view]);
  const active = progress && rows.find((row) => row.localId === progress.activeId);
  const closeNotice = useCallback(() => setNotice(null), []);

  function show(next: View, change: Partial<ListOptions> = {}) {
    setView(next);
    setOptions({ ...options, search: "", filter: "all", ...change });
  }

  // ── Súbory ──────────────────────────────────────────────────────

  function reportError(error: unknown) {
    setNotice({ text: error instanceof Error ? error.message : "Súbor sa nepodarilo prečítať.", error: true });
  }

  async function openFile(file: File) {
    try {
      const loaded = await importFile(file);
      if (rows.length) askWhatToDo(loaded);
      else accept(loaded, () => matcher.load(loaded));
    } catch (error) {
      reportError(error);
    }
  }

  // Film poslaný z detailu vo Filmy sa pridá k rozrobenej práci a hneď sa overí.
  useEffect(() => {
    if (!ready || !sent) return;
    clearSent();
    try {
      const file = importSentFilm(sent);
      if (rows.length) matcher.append(file);
      else matcher.load(file);
      const film = matcher.getState().rows.find((row) => isSameRecord(row, file.rows[0]))!;
      show("all", { search: film.title });
      matcher.verify(film);
    } catch (error) {
      reportError(error);
    }
  });

  function askWhatToDo(file: ImportedFile) {
    setQuestion({
      title: `${file.label}: ${films(file.rows.length)}`,
      text: `V zozname už máš ${films(rows.length)}. Čo s novým súborom?`,
      choices: [
        {
          label: "Pridať do zoznamu",
          hint: "Rovnaké filmy sa aktualizujú a tvoje rozhodnutia zostanú.",
          primary: true,
          run: () => accept(file, () => matcher.append(file))
        },
        {
          label: "Nahradiť zoznam",
          hint: counts.package ? `Zahodí aj ${films(counts.package)} so zmenami.` : "Doterajší zoznam sa zahodí.",
          run: () => accept(file, () => matcher.load(file))
        }
      ]
    });
  }

  function accept(file: ImportedFile, apply: () => void) {
    apply();
    const loaded = countRows(file.rows, withRating);
    const facts = [
      `${films(file.rows.length)}`,
      loaded.missing && `${loaded.missing} bez ČSFD`,
      loaded.suspicious && plural(loaded.suspicious, "podozrivý", "podozrivé", "podozrivých"),
      file.skipped && plural(file.skipped, "záznam vynechaný", "záznamy vynechané", "záznamov vynechaných")
    ];
    setNotice({ text: `${file.label}: ${facts.filter(Boolean).join(", ")}.` });
    setView(firstView(matcher.getState().rows));
    setOptions(SHOW_ALL);
  }

  const dragging = useFileDrop(openFile);
  const today = () => new Date().toLocaleDateString("sv"); // RRRR-MM-DD

  function downloadPackage() {
    const update = buildUpdatePackage(rows, source!.scope);
    downloadTextFile(`filmy-csfd-update-${today()}.json`, JSON.stringify(update, null, 1), "application/json");
    const parts = [
      counts.changed && plural(counts.changed, "zmena ČSFD", "zmeny ČSFD", "zmien ČSFD"),
      update.rows.some((row) => "imdbUrl" in row || "rtUrl" in row) && "odkazy na IMDb a Rotten Tomatoes"
    ];
    const waiting = counts.decide ? ` Na rozhodnutie ešte zostáva: ${films(counts.decide)}.` : "";
    setNotice({
      text: `Stiahnuté: ${parts.filter(Boolean).join(" a ")}. Vo Filmy súbor nahraj cez Import ČSFD.${waiting}`,
      goTo: counts.decide ? "decide" : undefined
    });
  }

  function downloadCsv() {
    downloadTextFile(`filmy-csfd-${today()}.csv`, movieRowsToCsv(visible), "text/csv;charset=utf-8");
    const text = visible.length < rows.length ? `CSV obsahuje zobrazený výber: ${films(visible.length)}.` : "CSV stiahnuté.";
    setNotice({ text });
  }

  function downloadBackup() {
    const backup = buildSessionBackup(rows, source!.label, source!.scope);
    downloadTextFile(`parovac-zaloha-${today()}.json`, JSON.stringify(backup), "application/json");
  }

  function askToClear() {
    setQuestion({
      title: "Vymazať zoznam?",
      text: counts.package
        ? `Nestiahnuté zmeny (${films(counts.package)}) sa stratia. Filmovú databázu to neovplyvní.`
        : "Filmovú databázu to neovplyvní.",
      choices: [{ label: "Vymazať zoznam", danger: true, run: matcher.clear }]
    });
  }

  // ── Krížová kontrola ────────────────────────────────────────────

  async function crossCheck() {
    const offer = await matcher.crossCheck();
    if (!offer) return;
    const text = describeOffer(offer);
    const { wrong, suspicious, all } = offer;
    if (!wrong && !all.count) return setNotice({ text });
    setQuestion({
      title: "Krížová kontrola",
      text,
      cancel: "Teraz nie",
      choices: [
        ...(wrong
          ? [
              {
                label: `Pozrieť zlé páry (${wrong})`,
                hint: "Ku každému je pripravený návrh, ČSFD sa kvôli tomu neotvára.",
                primary: true,
                run: () => show("decide")
              }
            ]
          : []),
        ...(suspicious.count
          ? [
              {
                label: `Overiť podozrivé na ČSFD (${suspicious.count})`,
                hint: `Potrvá ${duration(suspicious.ms)}.`,
                primary: !wrong,
                run: () => {
                  matcher.check(true);
                  if (wrong) show("decide");
                }
              }
            ]
          : []),
        ...(all.count > suspicious.count
          ? [
              {
                label: `Overiť na ČSFD všetky zvyšné (${all.count})`,
                hint: `Potrvá ${duration(all.ms)}. ČSFD sa otvára po jednej stránke, môžeš to kedykoľvek zastaviť.`,
                run: () => matcher.check(false)
              }
            ]
          : [])
      ]
    });
  }

  if (here === false) return <OtherTabState filmSent={sent !== ""} onTakeOver={takeOver} />;

  return (
    <div className="app">
      <header className="top">
        <span className="logo">
          <LogoIcon />
        </span>
        <div>
          <p>Filmová databáza</p>
          <h1>Párovanie filmov s ČSFD</h1>
        </div>
        <button aria-label="Nastavenia" className="btn icon gear" type="button" onClick={() => setSettingsOpen(true)}>
          <GearIcon size={20} />
        </button>
      </header>

      <main>
        <SourcePanel
          counts={counts}
          source={source}
          view={view}
          onFile={openFile}
          onShowSuspicious={() => show("all", { filter: "suspicious" })}
          onView={(next) => show(next)}
        />

        <div className="sticky">
          <Toolbar
            counts={counts}
            options={options}
            running={progress !== null}
            onCrossCheck={crossCheck}
            onCsv={downloadCsv}
            onFill={matcher.fill}
            onOptions={(change) => setOptions({ ...options, ...change })}
            onPackage={downloadPackage}
          />
          {progress ? <RunStrip filmTitle={active?.title} progress={progress} onStop={matcher.stop} /> : null}
        </div>

        {view === "decide" && visible.length ? (
          <div className="hint">
            {sure ? (
              <button className="btn" type="button" onClick={matcher.acceptSuggestions}>
                Použiť všetky isté návrhy <span className="count">{sure}</span>
              </button>
            ) : null}
            <p className="only-keyboard">
              Klávesy: <kbd>1</kbd>–<kbd>5</kbd> použiť návrh, <kbd>P</kbd> ponechať pár, <kbd>N</kbd> nie je na ČSFD,{" "}
              <kbd>↑</kbd> <kbd>↓</kbd> iný film, <kbd>Z</kbd> vrátiť späť
            </p>
          </div>
        ) : null}

        {ready && !rows.length ? (
          <StartState />
        ) : (
          <FilmTable
            deciding={view === "decide"}
            descending={options.descending}
            empty={
              <EmptyState
                narrowed={options.search !== "" || options.filter !== "all"}
                view={view}
                onReset={() => show(options.search || options.filter !== "all" ? view : "all")}
              />
            }
            listKey={JSON.stringify([view, options, source])}
            matcher={matcher}
            rows={visible}
            sort={options.sort}
            withRating={withRating}
            workingId={progress?.activeId ?? null}
            onSort={(sort) => setOptions({ ...options, sort, descending: sort === options.sort && !options.descending })}
          />
        )}
      </main>

      {dragging ? <div className="drop">Pusti súbor a nahrá sa</div> : null}
      <SettingsPanel
        hasRows={rows.length > 0}
        open={settingsOpen}
        prefs={prefs}
        skin={skin}
        onBackup={downloadBackup}
        onClear={askToClear}
        onClose={() => setSettingsOpen(false)}
        onPrefsChange={updatePrefs}
        onSkinChange={(next) => {
          setSkin(next);
          applySkin(next);
        }}
      />
      <ChoiceDialog question={question} onClose={() => setQuestion(null)} />
      <Toast
        notice={notice}
        onClose={closeNotice}
        onGoTo={(place) => (place === "settings" ? setSettingsOpen(true) : show("decide"))}
      />
    </div>
  );
}

/** Výsledok krížovej kontroly jednou vetou za druhou. */
function describeOffer({ confirmed, filled, wrong, conflicts, wikidataAvailable }: CheckOffer): string {
  const links = [
    filled.csfd && `${filled.csfd}× ČSFD`,
    filled.imdb && `${filled.imdb}× IMDb`,
    filled.rt && `${filled.rt}× Rotten Tomatoes`
  ].filter(Boolean);
  const have = (count: number) => plural(count, "film má", "filmy majú", "filmov má");
  return [
    wikidataAvailable ? "" : "Wikidata teraz neodpovedá, preto kontrola nie je úplná.",
    confirmed && `${plural(confirmed, "pár je správny", "páry sú správne", "párov je správnych")}.`,
    links.length && `Doplnené odkazy: ${links.join(", ")}.`,
    wrong && `${have(wrong)} na ČSFD odkaz na iný film.`,
    conflicts && `${have(conflicts)} iný rozpor, nájdeš ich medzi podozrivými.`,
    !confirmed && !links.length && !wrong && !conflicts && wikidataAvailable && "Nič nové sa nenašlo."
  ]
    .filter(Boolean)
    .join(" ");
}
