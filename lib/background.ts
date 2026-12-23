/*
 * Šetrné párovanie trvá dlho, takže zvyčajne beží na pozadí. Prehliadač však na
 * skrytej karte spomalí časovače až na jeden za minútu a mobil zhasne obrazovku.
 */

const waiting = new Map<number, () => void>();
let lastId = 0;
let worker: Worker | null | undefined;

function timerWorker(): Worker | null {
  if (worker === undefined) {
    try {
      worker = new Worker("/timer-worker.js");
      worker.onmessage = ({ data }: MessageEvent<number>) => waiting.get(data)?.();
    } catch {
      worker = null;
    }
  }
  return worker;
}

/** Čakanie, ktoré skrytá karta nespomalí. Bežný časovač zostáva ako poistka. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    if (ms <= 0) return resolve();
    const id = ++lastId;
    const settle = (finish: () => void) => {
      clearTimeout(timer);
      waiting.delete(id);
      signal.removeEventListener("abort", stop);
      finish();
    };
    const stop = () => settle(() => reject(signal.reason));
    const wake = () => settle(resolve);
    const timer = setTimeout(wake, ms);
    waiting.set(id, wake);
    timerWorker()?.postMessage({ id, ms });
    signal.addEventListener("abort", stop);
  });
}

/** Kým sa páruje, obrazovka nezhasne. Vráti funkciu na uvoľnenie. */
export function keepScreenOn(): () => void {
  let lock: WakeLockSentinel | null = null;
  let released = false;
  async function request() {
    if (released || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
    lock = await navigator.wakeLock.request("screen").catch(() => null);
    if (released) void lock?.release();
  }
  void request();
  // Prehliadač zámok po skrytí karty sám zruší.
  document.addEventListener("visibilitychange", request);
  return () => {
    released = true;
    document.removeEventListener("visibilitychange", request);
    void lock?.release();
  };
}
