import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { CsfdBusyError } from "@/lib/csfd-fetch";

// ---------------------------------------------------------------------------
// POZNÁMKA K PRODUKCII (Vercel / serverless):
// In-memory Map nezdieľa stav medzi serverless inštanciami, takže cache aj
// rate-limit platia iba v rámci jednej „teplej“ inštancie. Pre tvrdý limit
// nahraď Map-y napr. Vercel KV / Upstash.
// ---------------------------------------------------------------------------

const RATE_LIMIT_WINDOW_MS = 60_000;
/** Klient páruje s pauzou aspoň 2 s, takže viac než 40 požiadaviek za minútu nepotrebuje. */
const RATE_LIMIT_MAX = 40;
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
      { error: "API endpoint je chránený. Zadaj interný token v nastaveniach." },
      { status: 401 }
    );
  }
  if (isRateLimited(request)) {
    return NextResponse.json(
      { error: "Príliš veľa požiadaviek naraz.", busy: true, retryAfterMs: 20_000 },
      { status: 429 }
    );
  }
  return null;
}

/** Chybová odpoveď po neúspešnej návšteve ČSFD; pri preťažení povie, dokedy čakať. */
export function csfdFailure(error: unknown): NextResponse {
  const message = error instanceof Error ? error.message : "Neznáma chyba.";
  if (error instanceof CsfdBusyError) {
    return NextResponse.json({ error: message, busy: true, retryAfterMs: error.retryAfterMs }, { status: 503 });
  }
  return NextResponse.json({ error: message }, { status: 502 });
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
