/* TRAK · COPIES — your data as a file, and back. Pure: no page, no storage.
 * · backup   everything, as one JSON file
 * · flaw     why a document cannot be used, or null. A file and the cloud row both come from outside, so
 *            every entry is checked, and one bad entry refuses the whole: half a backup would look like a whole one
 * · read     a file back into a document, or why not
 * · news     how many habits and ticks a document would add or change here
 * · csv      one row per tick, for a spreadsheet
 *
 * Loading merges, and the newer answer wins. So an old file never undoes what you did since.
 */
(function () {
  "use strict";
  const { days, rules, store, habits } = window.Trak;
  const isMap = x => !!x && typeof x === "object" && !Array.isArray(x);
  const isDay = x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && days.addDays(x, 0) === x;   // 30 February moves
  const isTime = Number.isFinite;
  const within = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;

  const backup = (doc, now = Date.now()) => JSON.stringify({ app: "trak", made: now, ...doc });

  /* ---------- what a sound document looks like ---------- */
  const DUE = { daily: () => true, days: d => Array.isArray(d.days) && d.days.length > 0 && d.days.every(n => within(n, 1, 7)), weekly: d => within(d.n, 1, 7) };
  const isRule = r => isMap(r) && isDay(r.from) && isMap(r.due) && Object.hasOwn(DUE, r.due.kind) && DUE[r.due.kind](r.due) && (r.target === null || within(r.target, 1, 1440));
  const isPause = p => isMap(p) && isDay(p.from) && (p.to === null || isDay(p.to));
  const isHabit = ([id, h]) => /^[a-z0-9]{1,40}$/i.test(id) && isMap(h) && h.id === id && typeof h.name === "string" && isTime(h.order) && isTime(h.at) &&
    (h.source === null || Object.hasOwn(habits.SOURCES, h.source)) && Array.isArray(h.rules) && h.rules.length > 0 && h.rules.every(isRule) &&
    Array.isArray(h.pauses) && h.pauses.every(isPause) && (h.removed === null || isDay(h.removed));
  const isHand = x => x === undefined || (isMap(x) && [true, false, null].includes(x.on) && isTime(x.at) && (x.made === undefined || isTime(x.made)));
  const isAuto = x => x === undefined || (isMap(x) && Object.hasOwn(habits.SOURCES, x.app) && isTime(x.min) && isTime(x.at) && Array.isArray(x.ids));
  const isTick = ([key, t]) => { const [id, day, more] = key.split("|"); return !!id && isDay(day) && more === undefined && isMap(t) && isHand(t.hand) && isAuto(t.auto); };

  function flaw(d) {
    if (!isMap(d) || !Number.isInteger(d.v)) return "other";
    if (d.v > store.SCHEMA_VERSION) return "newer";
    return isMap(d.habits) && isMap(d.ticks) && isMap(d.settings) && Object.entries(d.habits).every(isHabit) && Object.entries(d.ticks).every(isTick) ? null : "damaged";
  }
  function read(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { return { error: "unreadable" }; }
    const why = isMap(d) && d.app === "trak" ? flaw(d) : "other";
    if (why) return { error: why };
    return { made: isTime(d.made) ? d.made : null, doc: { v: d.v, habits: d.habits, ticks: d.ticks, settings: d.settings } };
  }
  function news(now, doc) {
    const next = store.merge(now, doc);
    const count = part => Object.keys(next[part]).filter(k => !now[part][k] || store.canon(next[part][k]) !== store.canon(now[part][k])).length;
    return { habits: count("habits"), ticks: count("ticks") };
  }

  /* ---------- the table ---------- */
  // A spreadsheet runs a cell that starts with one of these as a formula.
  const cell = x => { const t = String(x).replace(/^[=+\-@\t\r]/, "'$&"); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  function csv(doc) {
    const rows = Object.entries(doc.ticks).flatMap(([key, t]) => {
      const [id, day] = key.split("|"), hand = t.hand && t.hand.on !== null, h = doc.habits[id];
      if (!hand && !t.auto) return [];
      return [{ day, order: h ? h.order : 0, cells: [day, h ? h.name : id, rules.isOn(t) ? "yes" : "no", hand ? "hand" : habits.SOURCES[t.auto.app], (t.auto && t.auto.min) || "", rules.isLate(t, day) ? "yes" : ""] }];
    }).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : a.order - b.order);
    // The mark at the start tells Excel that the text is UTF-8.
    return "\ufeff" + ["day,habit,done,ticked by,minutes,added later", ...rows.map(r => r.cells.map(cell).join(",")), ""].join("\r\n");
  }

  window.Trak.copies = { backup, flaw, read, news, csv };
})();
