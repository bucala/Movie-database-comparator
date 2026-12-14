import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import https from "node:https";
import { EventEmitter } from "node:events";
import { afterEach, describe, it } from "node:test";
import {
  csfdGet,
  extractJsonScript,
  isAnubisChallenge,
  resetCsfdCookies,
  solvePow
} from "../lib/csfd-fetch.ts";

const originalRequest = https.request;

type FakeResponse = { status: number; body: string; headers?: Record<string, string | string[]> };

/** Nahradí https.request falošným serverom; vracia zoznam zachytených požiadaviek. */
function mockHttps(handler: (path: string, headers: Record<string, string>) => FakeResponse) {
  const calls: { path: string; headers: Record<string, string> }[] = [];
  // @ts-expect-error — testovacia náhrada
  https.request = (options: { path: string; headers: Record<string, string> }, cb: (res: unknown) => void) => {
    calls.push({ path: options.path, headers: options.headers });
    const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: (e?: Error) => void };
    req.destroy = (e?: Error) => { if (e) req.emit("error", e); };
    req.end = () => {
      const r = handler(options.path, options.headers);
      const res = new EventEmitter() as EventEmitter & {
        statusCode: number; headers: Record<string, unknown>; setEncoding: () => void;
      };
      res.statusCode = r.status;
      res.headers = r.headers ?? {};
      res.setEncoding = () => {};
      cb(res);
      queueMicrotask(() => { res.emit("data", r.body); res.emit("end"); });
    };
    return req;
  };
  return calls;
}

afterEach(() => {
  https.request = originalRequest;
  resetCsfdCookies();
});

function challengePage(randomData: string, difficulty: number) {
  return `<html><body><h1>Uisťujeme sa, že nie si robot!</h1>
    <script id="anubis_challenge" type="application/json">{"rules":{"algorithm":"fast","difficulty":${difficulty},"report_as":${difficulty}},"challenge":{"id":"abc123","randomData":"${randomData}"}}</script>
    <script id="anubis_base_prefix" type="application/json">""</script></body></html>`;
}

describe("csfd-fetch", () => {
  it("solvePow finds a hash with the required leading zeros", () => {
    const solved = solvePow("deadbeef", 3);
    assert.ok(solved);
    assert.ok(solved.hash.startsWith("000"));
    const check = createHash("sha256").update("deadbeef" + solved.nonce).digest("hex");
    assert.equal(check, solved.hash);
  });

  it("extracts JSON script blocks and detects challenges", () => {
    const html = challengePage("ff", 2);
    assert.equal(isAnubisChallenge(html), true);
    assert.equal(isAnubisChallenge("<html>film</html>"), false);
    const data = extractJsonScript<{ rules: { difficulty: number } }>(html, "anubis_challenge");
    assert.equal(data?.rules.difficulty, 2);
  });

  it("passes the Anubis challenge, keeps the cookie and refetches the page", async () => {
    let authorized = false;
    const calls = mockHttps((path, headers) => {
      if (path.startsWith("/.within.website/x/cmd/anubis/api/pass-challenge")) {
        const params = new URLSearchParams(path.split("?")[1]);
        const hash = createHash("sha256").update("cafe" + params.get("nonce")).digest("hex");
        assert.equal(params.get("response"), hash);
        assert.equal(params.get("id"), "abc123");
        authorized = true;
        return { status: 302, body: "", headers: { location: "/film/1-x/", "set-cookie": ["anubis-auth=TOKEN; Path=/"] } };
      }
      if (headers.Cookie?.includes("anubis-auth=TOKEN")) {
        return { status: 200, body: '<div class="film-rating-average">78%</div>' };
      }
      return { status: 200, body: challengePage("cafe", 2) };
    });

    const res = await csfdGet("https://www.csfd.cz/film/1-x/");
    assert.equal(authorized, true);
    assert.match(res.body, /78%/);
    assert.equal(calls.length, 3);

    // Druhá požiadavka už ide rovno s cookie, bez novej výzvy.
    const again = await csfdGet("https://www.csfd.cz/film/2-y/");
    assert.match(again.body, /78%/);
    assert.equal(calls.length, 4);
  });

  it("follows redirects and rejects non-ČSFD hosts", async () => {
    mockHttps((path) =>
      path === "/hledat/?q=x"
        ? { status: 302, body: "", headers: { location: "/film/9-x/" } }
        : { status: 200, body: "film page" }
    );
    const res = await csfdGet("https://www.csfd.cz/hledat/?q=x");
    assert.equal(res.url, "https://www.csfd.cz/film/9-x/");
    await assert.rejects(() => csfdGet("https://example.com/"));
  });
});
