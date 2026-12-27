/* TRAK · RULES — what counts as done, due and missed. Pure: no page, no storage.
 *
 * · dayState  one habit on one day: done, open, missed, unread, free, paused, before
 * · isDue     whether that day asked for the habit, done or not
 * · isLate    ticked by hand after the day had ended
 * · week      where a weekly habit stands in one week
 * · score     "22 of 30": days done out of days due, and how many could not be read
 * · load      how much the whole list asks of you
 * · gaps      recent days with no hand entry at all; owed: what such a day asked for
 *
 * What has not ended cannot be missed: today counts only once it is done, and the running
 * week adds only what is done so far. What could not be read is not a miss either.
 */
(function () {
  "use strict";
  const { days } = window.Trak;
  const WINDOW_DAYS = 30;    // long enough that one bad day costs about 3%
  const WINDOW_WEEKS = 4;    // full weeks before this one: about the same stretch of time
  const GAP_DAYS = 7;        // further back than this you no longer remember what you did

  /* ---------- one habit, one day ---------- */
  const tickOf = (state, habit, day) => state.ticks[habit.id + "|" + day];
  // Your own tap wins; without one, the proof from an app decides.
  function isOn(tick) {
    if (!tick) return false;
    if (tick.hand && tick.hand.on !== null) return tick.hand.on;
    return !!tick.auto;
  }
  // An undo restores an old tick with a new stamp; `made` keeps when you really made it.
  const isLate = (tick, day) => !!tick && !tick.auto && !!tick.hand && tick.hand.on === true && days.dayOf(tick.hand.made ?? tick.hand.at) > day;
  const answeredNo = tick => !!tick && !!tick.hand && tick.hand.on === false;
  const ruleOn = (habit, day) => habit.rules.findLast(r => r.from <= day) || habit.rules[0];
  const begun = habit => habit.rules[0].from;
  // The day the pause that covers this day began, or null.
  const pausedSince = (habit, day) => habit.pauses.find(p => p.from <= day && (p.to === null || day <= p.to))?.from ?? null;
  const isPaused = (habit, day) => pausedSince(habit, day) !== null;
  const isLive = (habit, day) => day >= begun(habit) && !isPaused(habit, day);
  // Is this weekday one of the habit's? A weekly habit has no days of its own.
  const asks = (due, day) => due.kind === "daily" || (due.kind === "days" && due.days.includes(days.weekday(day)));
  // Unknown until the source was read after the day had ended, unless you answered yourself.
  const isUnread = (state, habit, day, reads) => !!habit.source && !answeredNo(tickOf(state, habit, day)) &&
    ((reads[habit.source] || {}).goodAt || 0) < days.begin(days.addDays(day, 1));

  // A weekly habit stays due on the day that meets its count, so its tile does not jump away under your finger.
  function isDue(state, habit, day, now = Date.now()) {
    if (!isLive(habit, day)) return false;
    const { due } = ruleOn(habit, day);
    if (due.kind !== "weekly") return asks(due, day);
    const w = week(state, habit, day, now);
    return w.done - (isOn(tickOf(state, habit, day)) ? 1 : 0) < w.due;
  }

  function dayState(state, habit, day, reads, now = Date.now()) {
    const today = days.today(now);
    if (isOn(tickOf(state, habit, day))) return "done";
    if (day > today) return "free";
    if (day < begun(habit)) return "before";
    if (isPaused(habit, day)) return "paused";
    if (!isDue(state, habit, day, now)) return "free";
    if (day === today) return "open";
    if (isUnread(state, habit, day, reads)) return "unread";
    return ruleOn(habit, day).due.kind === "weekly" ? "free" : "missed";   // a rest day is not a miss
  }

  /* ---------- weeks and the count ---------- */
  const span = (from, n) => Array.from({ length: n }, (_, i) => days.addDays(from, i));

  function week(state, habit, day, now = Date.now()) {
    const today = days.today(now), all = span(days.weekStart(day), 7), { due } = ruleOn(habit, all[6]);
    const open = all.filter(d => isLive(habit, d));
    return {
      done: all.filter(d => isOn(tickOf(state, habit, d))).length,
      due: Math.min(due.n || 7, open.length),
      daysLeft: open.filter(d => d >= today && !isOn(tickOf(state, habit, d))).length
    };
  }

  // Part by part, not as text: Postgres gives a rule back with its keys in another order.
  const sameDue = (a, b) => a.kind === b.kind && a.n === b.n && String(a.days) === String(b.days);
  // The day the present "how often" began. A new target does not restart the count; a new due rule does.
  function dueSince({ rules }) {
    let i = rules.length - 1;
    while (i > 0 && sameDue(rules[i - 1].due, rules[i].due)) i--;
    return rules[i].from;
  }

  function score(state, habit, reads, now = Date.now()) {
    const today = days.today(now), since = dueSince(habit), { due } = habit.rules.at(-1);
    const monday = days.weekStart(today), weekly = due.kind === "weekly";
    const first = weekly ? days.addDays(monday, -7 * WINDOW_WEEKS) : days.addDays(today, 1 - WINDOW_DAYS);
    const out = { done: 0, due: 0, unread: 0, late: 0, since: since > first ? since : null };
    // A day you did before the habit began still counts. One done under an older due rule does not.
    const did = d => isOn(tickOf(state, habit, d)) && (d >= since || d < begun(habit));

    out.late = span(first, weekly ? 7 * (WINDOW_WEEKS + 1) : WINDOW_DAYS)
      .filter(d => did(d) && (weekly || asks(due, d)) && isLate(tickOf(state, habit, d), d)).length;

    if (!weekly) {
      for (const d of span(first, WINDOW_DAYS)) {
        if (!asks(due, d)) continue;
        if (did(d)) { out.done++; out.due++; continue; }
        const st = d >= since ? dayState(state, habit, d, reads, now) : "before";
        if (st === "missed") out.due++;
        if (st === "unread") out.unread++;
      }
      return out;
    }
    for (let i = WINDOW_WEEKS; i >= 0; i--) {
      const all = span(days.addDays(monday, -7 * i), 7), got = Math.min(due.n, all.filter(did).length);
      out.done += got; out.due += got;
      if (i === 0) break;                               // this week is not over
      const live = all.filter(d => d >= since && !isPaused(habit, d));
      const short = Math.max(0, Math.min(due.n, live.length) - got);
      const dark = live.filter(d => !isOn(tickOf(state, habit, d)) && isUnread(state, habit, d, reads)).length;
      const unsure = Math.min(short, dark);             // an unread day could hold the missing one
      out.due += short - unsure; out.unread += unsure;
    }
    return out;
  }

  /* ---------- the whole list ---------- */
  const active = state => Object.values(state.habits).filter(h => !h.removed).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));   // two devices can give one place twice

  function load(state, now = Date.now()) {
    const today = days.today(now);
    const dues = active(state).filter(h => !isPaused(h, today)).map(h => h.rules.at(-1).due);
    return {
      busiest: Math.max(...span(days.weekStart(today), 7).map(d => dues.filter(due => asks(due, d)).length)),
      weekly: dues.reduce((n, due) => n + (due.kind === "weekly" ? due.n : 0), 0)
    };
  }
  const byHand = state => active(state).filter(h => !h.source);
  const owed = (state, day) => byHand(state).filter(h => isLive(h, day) && asks(ruleOn(h, day).due, day));
  function gaps(state, now = Date.now()) {
    const answered = (h, d) => { const { hand } = tickOf(state, h, d) || {}; return !!hand && hand.on !== null; };
    return span(days.addDays(days.today(now), -GAP_DAYS), GAP_DAYS)
      .filter(d => owed(state, d).length > 0 && !byHand(state).some(h => answered(h, d)));
  }

  window.Trak.rules = { isOn, isLate, isDue, pausedSince, sameDue, ruleOn, dayState, week, score, active, load, owed, gaps };
})();
