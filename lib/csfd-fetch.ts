import { createHash } from "node:crypto";
import https from "node:https";

/*
 * Server-side fetch voči ČSFD.
 *
 * ČSFD od decembra 2026 chráni celý web bot-ochranou Anubis: namiesto stránky
 * vráti proof-of-work výzvu („Uisťujeme sa, že nie si robot!“). Postup je
 * prevzatý z repozitára Filmy (api/csfd.js), ktorý tento výstup konzumuje:
 *   1. stiahni stránku,
 *   2. ak obsahuje <script id="anubis_challenge">, vyrieš SHA-256 PoW
 *      (sha256(randomData + nonce) musí začínať `difficulty` nulami),
 *   3. zavolaj pass-challenge na tom istom spojení a zober auth cookie
 *      priamo z 302 odpovede (nesmie sa automaticky nasledovať redirect),
 *   4. stiahni stránku znova s cookie.
 *
 * Navyše oproti Filmy si auth cookie pamätáme v rámci inštancie servera,
 * takže pri hromadnom párovaní sa PoW rieši raz, nie pri každom filme.
 */

export const CSFD_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const REQUEST_TIMEOUT_MS = 7000;
const POW_TIME_BUDGET_MS = 5000;
const POW_MAX_NONCE = 10_000_000;
const MAX_REDIRECTS = 4;
const MAX_BODY_BYTES = 3 * 1024 * 1024;

export type CsfdResponse = {
  status: number;
  url: string;
  body: string;
  headers: Record<string, string | string[] | undefined>;
};

export class CsfdBlockedError extends Error {
  constructor(message = "ČSFD bot-ochrana (Anubis) nepustila požiadavku.") {
    super(message);
    this.name = "CsfdBlockedError";
  }
}

// Cookie jar v pamäti inštancie (Anubis auth token platí niekoľko dní).
let sharedCookies = new Map<string, string>();

export function resetCsfdCookies() {
  sharedCookies = new Map();
}

function cookieHeader(): string {
  return Array.from(sharedCookies.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function storeCookies(setCookie: string | string[] | undefined) {
  if (!setCookie) return;
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const raw of list) {
    const pair = raw.split(";")[0] ?? "";
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    // Expirované / zmazané cookie
    if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(raw)) {
      sharedCookies.delete(name);
    } else {
      sharedCookies.set(name, value);
    }
  }
}

function rawRequest(agent: https.Agent, url: URL): Promise<CsfdResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      "User-Agent": CSFD_USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "cs,sk;q=0.9,en;q=0.8"
    };
    const cookies = cookieHeader();
    if (cookies) headers.Cookie = cookies;

    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: "GET",
        agent,
        timeout: REQUEST_TIMEOUT_MS,
        headers
      },
      (res) => {
        storeCookies(res.headers["set-cookie"]);
        let body = "";
        let size = 0;
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            req.destroy(new Error("ČSFD odpoveď je príliš veľká."));
            return;
          }
          body += chunk;
        });
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, url: url.href, body, headers: res.headers })
        );
      }
    );
    req.on("timeout", () => req.destroy(new Error("ČSFD neodpovedalo včas.")));
    req.on("error", reject);
    req.end();
  });
}

async function followRedirects(agent: https.Agent, url: URL, hops = 0): Promise<CsfdResponse> {
  const res = await rawRequest(agent, url);
  const location = res.headers.location;
  if ([301, 302, 303, 307, 308].includes(res.status) && typeof location === "string" && hops < MAX_REDIRECTS) {
    const next = new URL(location, url);
    assertCsfdUrl(next);
    return followRedirects(agent, next, hops + 1);
  }
  return res;
}

export function extractJsonScript<T = unknown>(html: string, id: string): T | null {
  const match = html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`));
  if (!match) return null;
  try {
    return JSON.parse(match[1].trim()) as T;
  } catch {
    return null;
  }
}

type AnubisChallenge = {
  challenge?: { id?: string; randomData?: string } | string;
  rules?: { algorithm?: string; difficulty?: number };
};

export function isAnubisChallenge(html: string): boolean {
  return /<script id="anubis_challenge"/.test(html);
}

/** sha256(randomData + nonce) s `difficulty` úvodnými hex nulami. */
export function solvePow(
  randomData: string,
  difficulty: number,
  budgetMs = POW_TIME_BUDGET_MS
): { hash: string; nonce: number; elapsedMs: number } | null {
  const start = Date.now();
  const prefix = "0".repeat(Math.max(0, difficulty));
  for (let nonce = 0; nonce < POW_MAX_NONCE; nonce += 1) {
    if ((nonce & 0xffff) === 0 && Date.now() - start > budgetMs) return null;
    const hash = createHash("sha256").update(randomData + nonce, "utf8").digest("hex");
    if (hash.startsWith(prefix)) return { hash, nonce, elapsedMs: Date.now() - start };
  }
  return null;
}

async function passAnubis(agent: https.Agent, url: URL, first: CsfdResponse): Promise<CsfdResponse> {
  const data = extractJsonScript<AnubisChallenge>(first.body, "anubis_challenge");
  const challenge = data?.challenge;
  const rules = data?.rules;
  if (!challenge || !rules) throw new CsfdBlockedError();

  // Staršie Anubis verzie posielajú challenge ako reťazec, novšie ako objekt.
  const randomData = typeof challenge === "string" ? challenge : challenge.randomData;
  const challengeId = typeof challenge === "string" ? undefined : challenge.id;
  if (!randomData) throw new CsfdBlockedError();
  if (rules.algorithm && rules.algorithm !== "fast" && rules.algorithm !== "slow") {
    throw new CsfdBlockedError(`ČSFD bot-ochrana používa nepodporovaný algoritmus „${rules.algorithm}“.`);
  }

  const solved = solvePow(randomData, rules.difficulty ?? 4);
  if (!solved) throw new CsfdBlockedError("Nepodarilo sa včas vyriešiť ČSFD bot-ochranu.");

  const basePrefix = extractJsonScript<string>(first.body, "anubis_base_prefix") ?? "";
  const params = new URLSearchParams({
    response: solved.hash,
    nonce: String(solved.nonce),
    redir: url.href,
    elapsedTime: String(solved.elapsedMs)
  });
  if (challengeId) params.set("id", challengeId);

  const passUrl = new URL(`${basePrefix}/.within.website/x/cmd/anubis/api/pass-challenge?${params}`, url);
  assertCsfdUrl(passUrl);
  // Bez nasledovania redirectu — Set-Cookie s tokenom je na samotnej 302.
  await rawRequest(agent, passUrl);
  return followRedirects(agent, url);
}

export function isCsfdHost(hostname: string): boolean {
  return hostname === "csfd.cz" || hostname.endsWith(".csfd.cz");
}

function assertCsfdUrl(url: URL) {
  if (url.protocol !== "https:" || !isCsfdHost(url.hostname)) {
    throw new Error("Povolené sú iba https://www.csfd.cz URL.");
  }
}

/** GET na ČSFD s automatickým prejdením Anubis výzvy. */
export async function csfdGet(href: string): Promise<CsfdResponse> {
  const url = new URL(href);
  assertCsfdUrl(url);
  // Jedno kept-alive spojenie: výzva sa musí vyriešiť a uplatniť na tom istom.
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
  try {
    let res = await followRedirects(agent, url);
    if (isAnubisChallenge(res.body)) {
      res = await passAnubis(agent, url, res);
      if (isAnubisChallenge(res.body)) {
        // Cookie mohla byť viazaná na inú IP (serverless) — skús raz nanovo.
        resetCsfdCookies();
        res = await passAnubis(agent, url, await followRedirects(agent, url));
        if (isAnubisChallenge(res.body)) throw new CsfdBlockedError();
      }
    }
    return res;
  } finally {
    agent.destroy();
  }
}
