/* TRAK · DAYS — the only place that decides which day a moment belongs to. Local time, never UTC. */
(function () {
  "use strict";
  const DAY_START_HOUR = 4;   // your rule, 2026-12-26: 01:30 still belongs to the evening before
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // A bare day string would parse as UTC, so split it.
  const date = day => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };

  function dayOf(t) {
    if (typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
    const d = new Date(t);
    if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
    return ymd(d);
  }
  const today = (now = Date.now()) => dayOf(now);
  const begin = day => { const d = date(day); d.setHours(DAY_START_HOUR); return d.getTime(); };   // its first moment
  function addDays(day, n) { const d = date(day); d.setDate(d.getDate() + n); return ymd(d); }
  const weekday = day => date(day).getDay() || 7;            // Monday 1 … Sunday 7
  const weekStart = day => addDays(day, 1 - weekday(day));

  const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const label = day => `${NAMES[weekday(day) - 1]} ${date(day).getDate()} ${MONTHS[date(day).getMonth()]}`;

  window.Trak.days = { DAY_START_HOUR, NAMES, ymd, dayOf, today, begin, addDays, weekday, weekStart, date, label };
})();
