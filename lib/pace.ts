/**
 * Ohľaduplný rad požiadaviek na jeden cudzí server: vždy iba jedna naraz,
 * medzi nimi pauza a po odmietnutí sa istý čas nepýta vôbec.
 */

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type Pacer = {
  /** Spustí úlohu, keď na ňu príde rad a uplynie rozostup od predošlej. */
  run<T>(task: () => Promise<T>): Promise<T>;
  /** Na daný čas zastaví všetky ďalšie úlohy. */
  pause(ms: number): void;
  /** Koľko ms ešte pauza trvá (0 = môže sa). */
  pausedFor(): number;
};

export function createPacer(gapMs: number, clock = { now: () => Date.now(), sleep: wait }): Pacer {
  let tail: Promise<unknown> = Promise.resolve();
  let nextAt = 0;
  let pausedUntil = 0;

  return {
    run(task) {
      const result = tail.then(async () => {
        const waitMs = nextAt - clock.now();
        if (waitMs > 0) await clock.sleep(waitMs);
        try {
          return await task();
        } finally {
          nextAt = clock.now() + gapMs;
        }
      });
      tail = result.catch(() => undefined);
      return result;
    },
    pause(ms) {
      pausedUntil = Math.max(pausedUntil, clock.now() + ms);
    },
    pausedFor() {
      return Math.max(0, pausedUntil - clock.now());
    }
  };
}
