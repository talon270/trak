/* TRAK · HABITS — every edit to a habit. Pure: each takes a habit and returns a new one.
 *
 * · create, edit    a rule is never rewritten, only followed by a new one from today
 * · pause, resume   the days between are not due
 * · remove, bringBack   the ticks stay; the days it was gone count as paused, not as missed
 * · move            the habits whose place in the list changes
 * · describe, load  one line about a habit, one line about the whole list
 */
(function () {
  "use strict";
  const { days, rules } = window.Trak;
  const SOURCES = { study: "Study", helth: "Helth" };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);   // randomUUID is not on every file:// page

  const create = ({ id = newId(), name, source, due, target }, day, order) =>
    ({ id, name: name.trim(), source, order, rules: [{ from: day, due, target }], pauses: [], removed: null });

  function edit(habit, day, { name, source, due, target }) {
    // A second change on one day replaces the first, and a change taken back leaves nothing behind.
    const kept = habit.rules.filter(r => r.from < day), last = kept.at(-1);
    const same = last && rules.sameDue(last.due, due) && last.target === target;
    return { ...habit, name: name.trim(), source, rules: same ? kept : [...kept, { from: day, due, target }] };
  }

  const pause = (habit, day) => rules.pausedSince(habit, day) ? habit : { ...habit, pauses: [...habit.pauses, { from: day, to: null }] };
  const resume = (habit, day) => ({
    ...habit, pauses: habit.pauses.map(p => p.to === null || p.to >= day ? { ...p, to: days.addDays(day, -1) } : p).filter(p => p.from <= p.to)
  });

  const remove = (habit, day) => ({ ...habit, removed: day });
  const bringBack = (habit, day) => ({
    ...habit, removed: null, pauses: habit.removed < day ? [...habit.pauses, { from: habit.removed, to: days.addDays(day, -1) }] : habit.pauses
  });

  function move(list, id, step) {
    const next = [...list], i = next.findIndex(h => h.id === id), j = i + step;
    if (i < 0 || j < 0 || j >= next.length) return [];
    [next[i], next[j]] = [next[j], next[i]];
    return next.map((h, order) => ({ ...h, order })).filter(h => h.order !== list.find(x => x.id === h.id).order);
  }

  function describe({ source, rules: all }) {
    const { due, target } = all.at(-1);
    const often = due.kind === "daily" ? "Every day" : due.kind === "weekly" ? `${due.n} a week` : due.days.map(d => days.NAMES[d - 1]).join(", ");
    return `${often} · ${source ? SOURCES[source] + (target ? `, ${target} min` : "") : "by hand"}`;
  }
  function load(state) {
    const { busiest, weekly } = rules.load(state);
    return `${busiest} ${busiest === 1 ? "is" : "are"} due on your busiest day${weekly ? `, plus ${weekly} a week on any days` : ""}`;
  }

  window.Trak.habits = { SOURCES, create, edit, pause, resume, remove, bringBack, move, describe, load };
})();
