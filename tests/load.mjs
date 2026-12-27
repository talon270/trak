/* Loads the browser scripts into Node: they only need a window and a localStorage. */
import { readFileSync } from "node:fs";
import vm from "node:vm";

export class FakeStorage {
  map = new Map();
  room = Infinity;            // characters left before setItem throws, as a full browser store does
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) {
    if (String(v).length > this.room) throw new DOMException("full", "QuotaExceededError");
    this.map.set(k, String(v));
  }
  removeItem(k) { this.map.delete(k); }
  key(i) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
}

/* A fresh copy of the app's modules, like one open tab. Tabs that share a storage are tabs of one browser. */
export function tab(storage = new FakeStorage(), files = ["days", "rules", "store", "habits", "copies", "supa", "sources"], extra = {}) {
  const box = vm.createContext({ localStorage: storage, console, Date, Intl, URLSearchParams, AbortSignal, ...extra });
  box.window = box;
  vm.runInContext("parses = 0; { const real = JSON.parse; JSON.parse = (...a) => { parses++; return real(...a); }; }", box);
  box.Trak = { config: { projects: [] } };
  for (const f of files) vm.runInContext(readFileSync(new URL(`../js/${f}.js`, import.meta.url), "utf8"), box, { filename: f + ".js" });
  Object.defineProperty(box.Trak, "parses", { get: () => box.parses });   // how often this tab read its data afresh
  return box.Trak;
}
// Values made inside the box have another realm's prototypes, which deepStrictEqual rejects.
export const plain = v => JSON.parse(JSON.stringify(v));
