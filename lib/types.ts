export type CsfdKind = "film" | "tv_film" | "series" | "episode" | "other";

/** Čo o hľadanom filme vieme z databázy (prípadne doplnené z Wikidata). */
export type WantedFilm = {
  title: string;
  year: string;
  otherTitles?: string[];
  directors?: string[];
  cast?: string[];
  minutes?: number;
  /** ČSFD ID, ktoré k tomuto TMDb ID uvádza Wikidata. */
  csfdId?: string;
  /** Priemer IMDb a TMDb v % — slúži iba na odhalenie podozrivého rozdielu. */
  refRating?: number;
};

/** Film, ako ho ukazuje ČSFD (riadok v hľadaní alebo stránka filmu). */
export type CsfdFilm = {
  url: string;
  title: string;
  year: string | null;
  kind: CsfdKind;
  altTitles?: string[];
  directors?: string[];
  cast?: string[];
  minutes?: number;
  rating?: string;
  /** Údaje sú zo stránky filmu, nie iba z výsledkov hľadania. */
  fromPage?: boolean;
};

export type EvidenceField = "title" | "year" | "director" | "cast" | "minutes" | "kind" | "id" | "rating";

/** Jeden dôvod pre alebo proti zhode, zrozumiteľný pre používateľa. */
export type Evidence = { field: EvidenceField; state: "ok" | "warn" | "bad"; text: string };

/** sure = zapíše sa samo · maybe = rozhodne používateľ · no = iný film */
export type Verdict = "sure" | "maybe" | "no";

export type CsfdCandidate = CsfdFilm & {
  /** 0–100, poradie kandidátov. */
  score: number;
  verdict: Verdict;
  evidence: Evidence[];
};

export type CsfdPair = { csfdLink: string; csfdRating: string };

/** Databázy, medzi ktorými sa filmy krížovo kontrolujú (rt = Rotten Tomatoes). */
export type Site = "csfd" | "imdb" | "tmdb" | "rt";

/** Výsledok krížovej kontroly: čísla toho istého filmu podľa Wikidata. */
export type CrossIds = Partial<Record<Site, string>> & {
  /** Naše čísla, ktoré patria inému filmu; kľúč je napríklad „csfd:372802“. */
  foreign?: Record<string, ForeignFilm>;
  /** Skutočný rok filmu, ak je ten v databáze zlý. */
  year?: string;
};

export type ForeignFilm = {
  /** „Poslové (2009)“ */
  name: string;
  /** Jeho TMDb číslo, ak sa volá ako náš film. Zlý potom nemusí byť odkaz, ale naše TMDb číslo. */
  tmdb?: string;
};

export type MovieRow = CsfdPair & {
  localId: string;
  /** `id` a `num` filmu vo Filmovej databáze. */
  filmyId?: string;
  orderNumber: string;
  tmdbId: string;
  year: string;
  title: string;
  tmdbLink: string;

  // Totožnosť filmu — podľa nej sa overuje kandidát z ČSFD
  directors?: string[];
  cast?: string[];
  minutes?: number;
  otherTitles?: string[];
  refRating?: number;

  /** „tt0133093“ */
  imdbId?: string;
  /** „m/matrix“ */
  rtId?: string;
  /** undefined = krížová kontrola ešte nebola, {} = Wikidata film nepozná */
  crossIds?: CrossIds;

  /** Čo bolo v nahratom súbore — podľa toho sa počítajú zmeny. */
  source?: CsfdPair & { imdbId?: string; rtId?: string };
  /** Rozhodol používateľ (aj o tom, že film na ČSFD nie je) — automatika to nikdy nezmení. */
  manual?: boolean;
  /** Čaká na rozhodnutie používateľa; doterajší pár zatiaľ zostáva. */
  needsReview?: boolean;
  /** Dôvody aktuálneho páru. Bez dôvodov = pár ešte nikto neoveril. */
  evidence?: Evidence[];
  /** Návrhy z ČSFD, najlepší prvý. */
  candidates?: CsfdCandidate[];
  /** Ako dopadlo posledné hľadanie, ak film zostal bez páru. */
  status?: "not_found" | "error";
  message?: string;
};

type ApiFailure = {
  error?: string;
  /** ČSFD nestíha alebo odmieta požiadavky — klient má počkať. */
  busy?: boolean;
  retryAfterMs?: number;
};

export type CsfdSearchResponse = ApiFailure & {
  verdict: Verdict;
  candidates: CsfdCandidate[];
  /** Koľko stránok ČSFD sa naozaj načítalo (0 = všetko z pamäte). */
  pages: number;
};

export type CsfdFilmResponse = ApiFailure & {
  film: CsfdCandidate | null;
  pages: number;
};

/** Film vo Wikidata so všetkými jeho číslami. */
export type WikidataFilm = {
  ids: Record<Site, string[]>;
  /** Prvý je pôvodný názov, ak je v latinke. */
  titles: string[];
  directors: string[];
  year?: string;
};

export type WikidataResponse = { films: WikidataFilm[]; error?: string };

// Pauza medzi filmami (ms). Server si navyše sám drží rozostup medzi stránkami,
// aby párovanie ČSFD nezaťažovalo.
export const MATCH_DELAY_MIN_MS = 2000;
export const MATCH_DELAY_MAX_MS = 15000;
export const MATCH_DELAY_DEFAULT_MS = 3000;
