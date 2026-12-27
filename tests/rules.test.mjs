import test from "node:test";
import assert from "node:assert/strict";
import { plain, tab } from "./load.mjs";

const { days, rules, store } = tab();
const NOW = new Date(2026, 11, 26, 12).getTime();          // Saturday 26 December 2026, noon
const TODAY = "2026-12-26", DAILY = { kind: "daily" }, WEEKLY4 = { kind: "weekly", n: 4 };
const range = (from, n) => Array.from({ length: n }, (_, i) => days.addDays(from, i));
const habit = (due, from, more = {}) => ({ id: "h", name: "H", source: null, order: 0, rules: [{ from, due, target: null }], pauses: [], removed: null, ...more });
/* A state with one habit, ticked by hand on these days. */
function made(h, done = []) {
  const s = store.blank();
  store.setHabit(s, h, NOW);
  for (const d of done) store.setHand(s, h.id, d, true, NOW);
  return s;
}
const read = (y, m, d, h, min = 0) => ({ study: { goodAt: new Date(y, m - 1, d, h, min).getTime() } });
const score = (s, reads = {}, id = "h") => { const { done, due, unread } = rules.score(s, s.habits[id], reads, NOW); return `${done} of ${due}` + (unread ? ` · ${unread} unread` : ""); };
const state = (s, day, reads = {}) => rules.dayState(s, s.habits.h, day, reads, NOW);

test("daily: today does not count as a miss until it is over", () => {
  const h = habit(DAILY, "2026-12-01"), done = range("2026-12-01", 22);
  assert.equal(score(made(h, done)), "22 of 25");
  assert.equal(score(made(h, [...done, TODAY])), "23 of 26");
});
test("daily: the count looks back 30 days, no further", () => {
  assert.equal(score(made(habit(DAILY, "2026-01-01"), [...range("2026-11-27", 21), TODAY])), "22 of 30");
  assert.equal(score(made(habit(DAILY, "2026-01-01"), ["2026-11-26"])), "0 of 29");
});
test("weekly: any days count, and one busy week cannot hide a short one", () => {
  const done = [...range("2026-11-23", 4), ...range("2026-11-30", 3), ...range("2026-12-07", 6), ...range("2026-12-14", 4), "2026-12-21", "2026-12-24"];
  assert.equal(score(made(habit(WEEKLY4, "2026-11-23"), done)), "17 of 18");
});
test("weekly: a week that starts on a Saturday owes two, not four", () => {
  const w = rules.week(made(habit(WEEKLY4, TODAY)), habit(WEEKLY4, TODAY), TODAY, NOW);
  assert.deepEqual(plain(w), { done: 0, due: 2, daysLeft: 2 });
});
test("weekly: the habit is due until its count is met, then free", () => {
  const h = habit(WEEKLY4, "2026-12-01");
  assert.equal(state(made(h, range("2026-12-21", 3)), TODAY), "open");
  assert.equal(state(made(h, range("2026-12-21", 4)), TODAY), "free");
  assert.equal(state(made(h, range("2026-12-21", 3)), "2026-12-25"), "free", "a rest day is not a miss");
});
test("set weekdays: other days are not due, and a tick on one is not counted", () => {
  const h = habit({ kind: "days", days: [1, 3, 5] }, "2026-12-14");    // Mon, Wed, Fri
  const s = made(h, ["2026-12-14", "2026-12-16", "2026-12-22"]);
  assert.equal(score(s), "2 of 6");
  assert.equal(state(s, "2026-12-24"), "free");
  assert.equal(state(s, "2026-12-23"), "missed");
});
test("ten paused days leave the count", () => {
  const h = habit(DAILY, "2026-01-01");
  assert.equal(score(made(h)), "0 of 29");
  const paused = { ...h, pauses: [{ from: "2026-12-05", to: "2026-12-14" }] };
  assert.equal(score(made(paused)), "0 of 19");
  assert.equal(state(made(paused), "2026-12-14"), "paused");
  assert.equal(state(made(paused), "2026-12-15"), "missed");
});
test("a pause with no end covers today and is not due", () => {
  assert.equal(state(made({ ...habit(DAILY, "2026-01-01"), pauses: [{ from: "2026-12-20", to: null }] }), TODAY), "paused");
});
test("a paused week owes only the days that were left", () => {
  const h = { ...habit(WEEKLY4, "2026-12-14"), pauses: [{ from: "2026-12-14", to: "2026-12-18" }] };   // Sat and Sun left
  assert.equal(score(made(h, ["2026-12-19"])), "1 of 2");
});
test("a day that could not be read is left out, and counted beside", () => {
  // The last good read was Wed 23 Dec at 21:10, so the rest of that evening is unknown too.
  const h = habit(DAILY, "2026-12-01", { source: "study" }), s = made(h, range("2026-12-01", 20)), reads = read(2026, 12, 23, 21, 10);
  assert.equal(score(s, reads), "20 of 22 · 3 unread");
  assert.equal(state(s, "2026-12-22", reads), "missed");
  assert.equal(state(s, "2026-12-23", reads), "unread");
  assert.equal(state(s, TODAY, reads), "open");
});
test("the day is known once it was read after 04:00 the next morning", () => {
  const s = made(habit(DAILY, "2026-12-01", { source: "study" }));
  assert.equal(state(s, "2026-12-23", read(2026, 12, 24, 3, 59)), "unread");
  assert.equal(state(s, "2026-12-23", read(2026, 12, 24, 4, 0)), "missed");
});
test("your own untick settles a day that could not be read", () => {
  const s = made(habit(DAILY, "2026-12-01", { source: "study" }));
  store.setHand(s, "h", "2026-12-24", false, NOW);
  assert.equal(state(s, "2026-12-24"), "missed");
});
test("weekly: a short week with unread days is not called a miss", () => {
  const h = habit(WEEKLY4, "2026-12-14", { source: "study" }), s = made(h, ["2026-12-14", "2026-12-15"]);
  assert.equal(score(s, read(2026, 12, 19, 12)), "2 of 2 · 2 unread", "Sat and Sun unread could hold the two that are short");
  assert.equal(score(s, read(2026, 12, 20, 12)), "2 of 3 · 1 unread", "only Sunday unread: one is surely missed");
  assert.equal(score(s, read(2026, 12, 26, 12)), "2 of 4");
});
test("days before the start are not due, but a day you did still counts", () => {
  const h = habit(DAILY, "2026-12-24");
  assert.equal(state(made(h), "2026-12-23"), "before");
  assert.equal(score(made(h, ["2026-12-20"])), "1 of 3");
});
test("a changed target does not touch the days before it", () => {
  const h = habit(DAILY, "2026-12-01");
  h.rules = [{ from: "2026-12-01", due: DAILY, target: 25 }, { from: "2026-12-20", due: DAILY, target: 50 }];
  assert.equal(rules.ruleOn(h, "2026-12-19").target, 25);
  assert.equal(rules.ruleOn(h, "2026-12-20").target, 50);
  assert.equal(score(made(h, range("2026-12-01", 5))), "5 of 25", "and the count does not restart");
});
test("a changed due rule restarts the count from that day", () => {
  const h = habit(DAILY, "2026-12-01");
  h.rules.push({ from: "2026-12-21", due: WEEKLY4, target: null });
  const s = made(h, ["2026-12-10", "2026-12-22"]), r = rules.score(s, s.habits.h, {}, NOW);
  assert.deepEqual(plain(r), { done: 1, due: 1, unread: 0, late: 1, since: "2026-12-21" });
});
test("a new habit has nothing to count yet", () => {
  assert.deepEqual(plain(rules.score(made(habit(DAILY, TODAY)), habit(DAILY, TODAY), {}, NOW)), { done: 0, due: 0, unread: 0, late: 0, since: TODAY });
});
test("tomorrow is not due and cannot be missed", () => {
  assert.equal(state(made(habit(DAILY, "2026-12-01")), "2026-12-27"), "free");
});
test("load names the busiest day and the weekly total", () => {
  const s = store.blank();
  const add = (id, due, more) => store.setHabit(s, { ...habit(due, "2026-12-01", more), id }, NOW);
  assert.deepEqual(plain(rules.load(s, NOW)), { busiest: 0, weekly: 0 });
  add("a", DAILY); add("b", DAILY); add("c", { kind: "days", days: [1, 3] }); add("d", { kind: "days", days: [3] }); add("e", WEEKLY4);
  add("gone", DAILY, { removed: "2026-12-20" }); add("resting", DAILY, { pauses: [{ from: "2026-12-20", to: null }] });
  assert.deepEqual(plain(rules.load(s, NOW)), { busiest: 4, weekly: 4 });
});
test("gaps names whole days with no hand entry, from the last 7", () => {
  const s = made(habit(DAILY, "2026-12-20"), ["2026-12-21", "2026-12-22", "2026-12-23"]);
  store.setHand(s, "h", "2026-12-20", false, NOW);              // answered "no": not a gap
  assert.deepEqual(plain(rules.gaps(s, NOW)), ["2026-12-24", "2026-12-25"]);
});
test("a tap that was undone leaves the day a gap", () => {
  const s = made(habit(DAILY, "2026-12-24"));
  store.setHand(s, "h", "2026-12-24", true, NOW);
  store.restore(s, "h", "2026-12-24", undefined, NOW + 1);
  assert.deepEqual(plain(rules.gaps(s, NOW)), ["2026-12-24", "2026-12-25"]);
});
test("owed names the habits you tick by hand that were due that day", () => {
  const s = store.blank();
  const add = (id, due, more) => store.setHabit(s, { ...habit(due, "2026-12-01", more), id }, NOW);
  add("a", DAILY); add("wed", { kind: "days", days: [3] }); add("app", DAILY, { source: "study" }); add("any", WEEKLY4);
  assert.deepEqual(rules.owed(s, "2026-12-23").map(h => h.id).join(), "a,wed");
  assert.deepEqual(rules.owed(s, "2026-12-24").map(h => h.id).join(), "a");
});
test("a tick made after its day ended is counted as added later", () => {
  const s = store.blank(), at = (d, h) => new Date(2026, 11, d, h).getTime();
  store.setHabit(s, habit(DAILY, "2026-12-20"), NOW);
  store.setHand(s, "h", "2026-12-21", true, at(21, 22));     // the same evening
  store.setHand(s, "h", "2026-12-22", true, at(23, 3));      // 03:00: still the 22nd
  store.setHand(s, "h", "2026-12-23", true, at(24, 4));      // 04:00: the day is over
  store.setHand(s, "h", "2026-12-24", false, at(26, 9));     // a late "no" is not a late tick
  assert.equal(rules.score(s, s.habits.h, {}, NOW).late, 1);
  assert.deepEqual(["21", "22", "23", "24"].map(d => rules.isLate(s.ticks["h|2026-12-" + d], "2026-12-" + d)).join(), "false,false,true,false");
});
test("undoing an accidental untick does not call the day added later", () => {
  const s = store.blank(), day = "2026-12-21";
  store.setHabit(s, habit(DAILY, "2026-12-20"), NOW);
  store.setHand(s, "h", day, true, new Date(2026, 11, 21, 22).getTime());
  const old = s.ticks["h|" + day].hand;
  store.setHand(s, "h", day, false, NOW);
  store.restore(s, "h", day, old, NOW + 1);
  assert.equal(rules.isOn(s.ticks["h|" + day]), true);
  assert.equal(rules.isLate(s.ticks["h|" + day], day), false);
});
test("a weekly habit stays due on the day that meets its count, and is met from the next day", () => {
  const h = habit(WEEKLY4, "2026-12-01"), due = done => rules.isDue(made(h, done), h, TODAY, NOW);
  assert.equal(due(range("2026-12-21", 3)), true);
  assert.equal(due([...range("2026-12-21", 3), TODAY]), true, "ticked today as the fourth");
  assert.equal(due(range("2026-12-21", 4)), false);
  assert.equal(due([...range("2026-12-21", 4), TODAY]), false, "a fifth one is extra");
});
test("a habit is not due on other weekdays, while paused, or before it began", () => {
  const due = h => rules.isDue(made(h), h, TODAY, NOW);
  assert.equal(due(habit({ kind: "days", days: [1, 3, 5] }, "2026-12-01")), false);
  assert.equal(due(habit({ kind: "days", days: [6] }, "2026-12-01")), true);
  assert.equal(due(habit(DAILY, "2026-12-01", { pauses: [{ from: "2026-12-20", to: null }] })), false);
  assert.equal(due(habit(DAILY, "2026-12-27")), false);
});
test("gaps ignores days that only an app could tick", () => {
  assert.deepEqual(plain(rules.gaps(made(habit(DAILY, "2026-12-01", { source: "study" })), NOW)), []);
  assert.deepEqual(plain(rules.gaps(store.blank(), NOW)), []);
});
