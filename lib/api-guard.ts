import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

// ---------------------------------------------------------------------------
// POZNÁMKA K PRODUKCII (Vercel / serverless):
// In-memory Map nezdieľa stav medzi serverless inštanciami, takže cache aj
// rate-limit platia iba v rámci jednej „teplej“ inštancie. Pre tvrdý limit
// nahraď Map-y napr. Vercel KV / Upstash.
// ---------------------------------------------------------------------------

const RATE_LIMIT_WINDOW_MS = 60_000;
/** Klient párovania robí ~1 požiadavku za sekundu, takže limit nechávame s rezervou. */
const RATE_LIMIT_MAX = 120;
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function timingSafeCompare(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  return timingSafeEqual(aBytes, bBytes);
}

export function isAuthorized(request: Request): boolean {
  const expectedToken = process.env.CSFD_API_TOKEN;
  if (!expectedToken) return true;
  const headerToken = request.headers.get("x-api-token");
  const bearerToken = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  return (
    (headerToken !== null && timingSafeCompare(headerToken, expectedToken)) ||
    (bearerToken !== null && timingSafeCompare(bearerToken, expectedToken))
  );
}

export function isRateLimited(request: Request): boolean {
  const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const now = Date.now();

  // Upratovanie, aby mapa nerástla donekonečna
  if (rateLimitMap.size > 1000) {
    for (const [key, entry] of rateLimitMap) if (entry.resetAt < now) rateLimitMap.delete(key);
  }

  const entry = rateLimitMap.get(clientIp);
  if (!entry || entry.resetAt < now) {
    rateLimitMap.set(clientIp, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX;
}

/** Spoločná kontrola tokenu a rate-limitu. Vracia chybovú odpoveď alebo null. */
export function guardRequest(request: Request): NextResponse | null {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { found: false, url: null, rating: null, error: "API endpoint je chránený. Zadaj interný token v nastaveniach." },
      { status: 401 }
    );
  }
  if (isRateLimited(request)) {
    return NextResponse.json(
      { found: false, url: null, rating: null, error: "Príliš veľa požiadaviek. Skús neskôr." },
      { status: 429, headers: { "Retry-After": "20" } }
    );
  }
  return null;
}

/** Jednoduchá TTL cache s obmedzenou veľkosťou (najstarší záznam ide preč). */
export class TtlCache<T> {
  private map = new Map<string, { expiresAt: number; value: T }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxItems: number
  ) {}

  get(key: string): T | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.map.delete(key);
      return null;
    }
    // LRU: posuň na koniec
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T) {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.maxItems) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { expiresAt: Date.now() + this.ttlMs, value });
  }
}
