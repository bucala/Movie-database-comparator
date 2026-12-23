import https from "node:https";
import { EventEmitter } from "node:events";

const originalRequest = https.request;

type FakeResponse = { status: number; body: string; headers?: Record<string, string | string[]> };

/** Nahradí https.request falošným serverom; vracia zoznam zachytených požiadaviek. */
export function mockHttps(handler: (path: string, headers: Record<string, string>) => FakeResponse) {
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

export function restoreHttps() {
  https.request = originalRequest;
}
