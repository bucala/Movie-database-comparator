/** Pamäť s vypršaním a obmedzenou veľkosťou (najdlhšie nepoužitý záznam ide preč). */
export class TtlCache<T> {
  private readonly map = new Map<string, { expiresAt: number; value: T }>();
  private readonly ttlMs: number;
  private readonly maxItems: number;

  constructor(ttlMs: number, maxItems: number) {
    this.ttlMs = ttlMs;
    this.maxItems = maxItems;
  }

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.map.delete(key);
    if (entry.expiresAt < Date.now()) return undefined;
    this.map.set(key, entry); // posuň na koniec
    return entry.value;
  }

  set(key: string, value: T) {
    this.map.delete(key);
    if (this.map.size >= this.maxItems) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { expiresAt: Date.now() + this.ttlMs, value });
  }

  clear() {
    this.map.clear();
  }
}
