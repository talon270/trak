/* TRAK · STORE — the one write gate. Nothing else may save under "trak.v1".
 *
 * · Shape     { v, habits: {id: habit}, ticks: {"habit|day": {hand, auto}}, settings }
 *             hand: { on: true | false | null, at, made? }  your tap; null = you took it back
 *             auto: { app, min, target, ids, at }        the proof from Study or Helth
 * · merge     any order and any grouping give one result, so two tabs or two devices always agree.
 *             A starting habit is saved with the stamp 1, so anything you made yourself beats it
 * · write     merge what is stored with what this tab knows, apply the change, save, read back
 * · damaged   data that cannot be read is moved aside whole, never written over
 *
 * An untick is stored as { on: false }. With no entry, another device could not tell "unticked"
 * from "not heard yet", and would bring the tick back (academics/hub/PLAN-hub.md A3).
 */
(function () {
  "use strict";
  const KEY = "trak.v1", SCHEMA_VERSION = 1;
  const isMap = x => !!x && typeof x === "object" && !Array.isArray(x);
  const blank = () => ({ v: SCHEMA_VERSION, habits: {}, ticks: {}, settings: { at: 0 } });
  let mem = null;    // what this tab knows: saved entries only
  let memText = null; // the exact text it was saved as or read from

  /* ---------- merge ---------- */
  // One text per value, whatever order the keys are in: Postgres jsonb does not keep key order.
  const canon = v => JSON.stringify(v, (k, x) => isMap(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
  // The larger of two by each measure in turn, then by text. A total order is what makes merge order-free.
  function best(a, b, ...measures) {
    if (!a || !b) return a || b;
    for (const m of measures) { const x = m(a), y = m(b); if (x !== y) return x > y ? a : b; }
    return JSON.stringify(a) === JSON.stringify(b) || canon(a) >= canon(b) ? a : b;   // plain text first: canon is slow
  }
  const at = x => x.at || 0;
  function mergeMap(a, b, one) {
    const out = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = one(a[k], b[k]);
    return out;
  }
  function mergeTick(a = {}, b = {}) {
    const out = {}, hand = best(a.hand, b.hand, at);
    // The fuller proof wins, not the newer: two devices that read different sessions then settle.
    const auto = best(a.auto, b.auto, x => x.min || 0, x => (x.ids || []).length, at);
    if (hand) out.hand = hand;
    if (auto) out.auto = auto;
    return out;
  }
  const merge = (a, b) => ({
    v: SCHEMA_VERSION,
    // Two starting habits tie on the stamp: the one that began first holds more of your days.
    habits: mergeMap(a.habits, b.habits, (x, y) => best(x, y, at, h => -(Date.parse(h.rules?.[0]?.from) || 0))),
    ticks: mergeMap(a.ticks, b.ticks, mergeTick),
    settings: best(a.settings, b.settings, at)
  });

  /* ---------- the only ways to change a document ---------- */
  // Later than the entry it replaces, even when that one came from a clock that runs fast.
  const stamp = (old, now) => Math.max(now, old ? at(old) + 1 : 0);
  function setSlot(s, habit, day, slot, value, now) {
    const k = habit + "|" + day, tick = s.ticks[k] || {};
    s.ticks[k] = { ...tick, [slot]: { ...value, at: stamp(tick[slot], now) } };
  }
  const setHand = (s, habit, day, on, now = Date.now()) => setSlot(s, habit, day, "hand", { on }, now);
  // Undo: the old tap again, with a new stamp so that it wins, and its true time kept in `made`.
  const restore = (s, habit, day, old, now = Date.now()) =>
    setSlot(s, habit, day, "hand", old ? { on: old.on, made: old.made ?? old.at } : { on: null }, now);
  const setAuto = (s, habit, day, proof, now = Date.now()) => setSlot(s, habit, day, "auto", proof, now);
  function setHabit(s, habit, now = Date.now()) { s.habits[habit.id] = { ...habit, at: stamp(s.habits[habit.id], now) }; }

  /* ---------- storage ---------- */
  function parse(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { return { error: "unreadable" }; }
    if (!isMap(d) || !Number.isInteger(d.v)) return { error: "unreadable" };
    if (d.v > SCHEMA_VERSION) return { error: "newer" };
    if (!isMap(d.habits) || !isMap(d.ticks)) return { error: "unreadable" };
    return { doc: { ...blank(), ...d } };
  }
  function load() {
    let text;
    try { text = localStorage.getItem(KEY); } catch (e) { return { error: "blocked" }; }
    if (text === null) return { doc: blank() };
    // Nobody else has saved since: skip the parse and the merge. Copied, so a change that throws leaves mem alone.
    if (text === memText) return { doc: { ...mem, habits: { ...mem.habits }, ticks: { ...mem.ticks } }, mine: true };
    const p = parse(text);
    if (p.error !== "unreadable") return { ...p, text };
    const aside = `${KEY}.unreadable-${Date.now()}`;
    try {
      localStorage.setItem(aside, text);
      if (localStorage.getItem(aside) !== text) return { error: "damaged" };
      localStorage.removeItem(KEY);   // only now that the copy is known to be whole
    } catch (e) { return { error: "damaged" }; }
    return { doc: blank() };
  }
  // shortcut: one text for everything. At 5 years (0.6 MB) a tap costs about 40 ms on the laptop and
  // 150 ms at a quarter of its speed (measured 2026-12-26). Split the ticks by year if that starts to drag.
  function save(doc) {
    const text = JSON.stringify(doc);
    try { localStorage.setItem(KEY, text); } catch (e) { return { ok: false, reason: "full" }; }
    if (localStorage.getItem(KEY) !== text) return { ok: false, reason: "full" };
    mem = doc; memText = text;
    return { ok: true };
  }
  function write(fn) {
    const l = load();
    if (l.error) return { ok: false, reason: l.error };
    const next = l.mine ? l.doc : merge(l.doc, mem || blank());
    fn(next);
    return save(next);
  }
  function current() {
    if (!mem) { const l = load(); if (l.error) return blank(); mem = l.doc; memText = l.text ?? null; }
    return mem;
  }
  // Another tab saved. Take its entries, and put back any of ours that its save dropped. True = put back.
  function absorb() {
    const l = load();
    if (l.error || l.mine) return false;
    const next = merge(l.doc, mem || blank());
    if (canon(next) === canon(l.doc)) { mem = next; memText = l.text ?? null; return false; }
    return save(next).ok;
  }
  const problem = () => load().error || null;
  const damaged = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(k => k.startsWith(KEY + ".unreadable-"));

  window.Trak.store = { KEY, SCHEMA_VERSION, blank, canon, merge, parse, setHand, restore, setAuto, setHabit, write, current, absorb, problem, damaged };
})();
