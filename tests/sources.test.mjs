import test from "node:test";
import assert from "node:assert/strict";
import { plain, tab } from "./load.mjs";

const { days, habits, rules, sources, store } = tab();
const at = (d, h, min = 0, month = 12) => new Date(2026, month - 1, d, h, min).getTime();
const NOW = at(29, 12), DAILY = { kind: "daily" };                       // Tuesday 29 December 2026, noon
const study = (target = 25, from = "2026-12-01") => habits.create({ id: "study", name: "Studying", source: "study", due: DAILY, target }, from, 0);
const workout = (from = "2026-12-01") => habits.create({ id: "workout", name: "Workout", source: "helth", due: { kind: "weekly", n: 4 }, target: null }, from, 1);
const state = (...list) => { const s = store.blank(); for (const h of list) store.setHabit(s, h, NOW); return s; };
/* Records as the two apps write them (Study/index.html migrate(), Helth/fitness/basalt.js save). */
const block = (id, startedAt, minutes, more = {}) => ({ id, dayKey: "x", code: null, label: "General study", startedAt, endedAt: startedAt + minutes * 6e4, minutes, source: "pomodoro", editedAt: startedAt, ...more });
const lift = (id, when, more = {}) => ({ id, dateISO: new Date(when).toISOString(), dayKey: days.dayOf(when), completed: true, exercises: [], ...more });
const ofStudy = (list, deleted = {}) => sources.parse("study", { sessions: list, deleted });
const ofHelth = list => sources.parse("helth", { sessions: list });
const apply = (s, app, parsed) => sources.applyEvidence(s, app, sources.join(parsed, null, NOW), NOW);
const autoDays = (s, id) => Object.keys(s.ticks).filter(k => k.startsWith(id + "|") && s.ticks[k].auto).map(k => k.split("|")[1]).sort();

test("10 minutes give no tick, 10 and 15 give one", () => {
  const s = state(study());
  assert.equal(apply(s, "study", ofStudy([block("a", at(29, 9), 10)])), 0);
  assert.deepEqual(autoDays(s, "study"), []);
  assert.equal(apply(s, "study", ofStudy([block("a", at(29, 9), 10), block("b", at(29, 10), 15)])), 1);
  const { at: _, ...proof } = plain(s.ticks["study|2026-12-29"].auto);
  assert.deepEqual(proof, { app: "study", min: 25, target: 25, ids: ["a", "b"] });
});
test("a block at 01:30 on Tuesday belongs to Monday", () => {
  const s = state(study());
  apply(s, "study", ofStudy([block("a", at(29, 1, 30), 30)]));
  assert.deepEqual(autoDays(s, "study"), ["2026-12-28"]);
});
test("a block from 03:30 to 05:00 counts once, for the day it began", () => {
  const s = state(study());
  apply(s, "study", ofStudy([block("a", at(29, 3, 30), 90)]));
  assert.deepEqual(autoDays(s, "study"), ["2026-12-28"]);
});
test("reading the same data twice writes nothing", () => {
  const s = state(study()), data = ofStudy([block("a", at(29, 9), 30)]);
  apply(s, "study", data);
  const before = store.canon(s);
  assert.equal(apply(s, "study", data), 0);
  assert.equal(store.canon(s), before);
});
test("an unticked day stays unticked, however often it is read", () => {
  const s = state(study());
  apply(s, "study", ofStudy([block("a", at(29, 9), 30)]));
  store.setHand(s, "study", "2026-12-29", false, NOW);
  apply(s, "study", ofStudy([block("a", at(29, 9), 30), block("b", at(29, 11), 30)]));
  assert.equal(rules.isOn(s.ticks["study|2026-12-29"]), false);
});
test("a higher target does not take back a tick, and the tick keeps its own target", () => {
  const s = state(study());
  apply(s, "study", ofStudy([block("a", at(29, 9), 30)]));
  store.setHabit(s, habits.edit(s.habits.study, "2026-12-29", { name: "Studying", source: "study", due: DAILY, target: 50 }), NOW);
  apply(s, "study", ofStudy([block("a", at(29, 9), 30), block("b", at(29, 11), 5)]));
  assert.equal(s.ticks["study|2026-12-29"].auto.min, 35);
  assert.equal(s.ticks["study|2026-12-29"].auto.target, 25);
});
test("days before the habit began are not ticked, and neither is tomorrow", () => {
  const s = state(study(25, "2026-12-20"));
  apply(s, "study", ofStudy([block("a", at(19, 9), 60), block("b", at(20, 9), 60), block("c", at(30, 9), 60)]));
  assert.deepEqual(autoDays(s, "study"), ["2026-12-20"]);
});
test("a session counts for one day only, even if the clock now says another", () => {
  // Counted on the 28th at home; read again in a time zone where its start is on the 29th.
  const s = state(study());
  store.setAuto(s, "study", "2026-12-28", { app: "study", min: 60, target: 25, ids: ["a"] }, NOW);
  assert.equal(apply(s, "study", ofStudy([block("a", at(29, 9), 60)])), 0);
  assert.deepEqual(autoDays(s, "study"), ["2026-12-28"]);
});
test("a session deleted in Study leaves the tick, and is named as no longer there", () => {
  const s = state(study());
  apply(s, "study", ofStudy([block("a", at(28, 9), 30), block("b", at(29, 9), 30)]));
  const now = sources.join(ofStudy([block("b", at(29, 9), 30)], { a: at(29, 10) }), null, NOW);
  assert.equal(sources.applyEvidence(s, "study", now, NOW), 0);
  assert.equal(rules.isOn(s.ticks["study|2026-12-28"]), true);
  assert.deepEqual(plain(sources.gone(s, s.habits.study, { ok: true, sessions: now }, NOW)), ["2026-12-28"]);
  assert.deepEqual(plain(sources.gone(s, s.habits.study, { ok: false, sessions: now }, NOW)), [], "a failed read proves nothing");
  store.setHand(s, "study", "2026-12-28", true, NOW);
  assert.deepEqual(plain(sources.gone(s, s.habits.study, { ok: true, sessions: now }, NOW)), [], "your own tick needs no proof");
});
test("the two copies are joined by id: newer edits win and deletions hold", () => {
  const here = ofStudy([block("a", at(29, 9), 90), block("b", at(29, 10), 20), block("c", at(29, 11), 5)]);
  const cloud = ofStudy([block("a", at(29, 9), 15, { editedAt: at(29, 11) }), block("d", at(29, 8), 7)], { b: at(29, 11, 30), c: at(29, 9) });
  for (const joined of [sources.join(here, cloud, NOW), sources.join(cloud, here, NOW)])
    assert.deepEqual(plain(joined.map(x => [x.id, x.min]).sort()), [["a", 15], ["c", 5], ["d", 7]]);   // c was edited after its deletion
});
test("a workout entered late counts for its training day", () => {
  const s = state(workout());
  apply(s, "helth", ofHelth([lift("w1", at(29, 10), { dayKey: "2026-12-27" })]));
  assert.deepEqual(autoDays(s, "workout"), ["2026-12-27"]);
});
test("a workout saved at 01:30 belongs to the evening before, as everywhere else", () => {
  const s = state(workout());
  apply(s, "helth", ofHelth([lift("w1", at(29, 1, 30), { dayKey: "2026-12-29" })]));   // Helth's own day starts at midnight
  assert.deepEqual(autoDays(s, "workout"), ["2026-12-28"]);
});
test("an unfinished workout does not count; an old one without completed or dayKey does", () => {
  const s = state(workout());
  apply(s, "helth", ofHelth([lift("w1", at(27, 10), { completed: false }), { dateISO: new Date(at(26, 10)).toISOString() }]));
  assert.deepEqual(autoDays(s, "workout"), ["2026-12-26"]);
});
for (const [name, app, raw] of [
  ["Study renamed minutes", "study", { sessions: [{ id: "a", startedAt: NOW, mins: 30 }] }],
  ["Study renamed startedAt", "study", { sessions: [{ id: "a", start: NOW, minutes: 30 }] }],
  ["one new record among good ones", "study", { sessions: [block("a", NOW, 30), { id: "b", start: NOW, minutes: 30 }] }],
  ["Study moved its list", "study", { blocks: [] }],
  ["Helth renamed dateISO", "helth", { sessions: [{ id: "w", when: "2026-12-29", completed: true }] }],
  ["a date that is no date", "helth", { sessions: [{ id: "w", dateISO: "soon", completed: true }] }],
  ["nothing at all", "helth", { sessions: null }], ["not an object", "study", "text"]
]) test(`changed data is a failed read, not zero minutes: ${name}`, () => {
  assert.equal(sources.parse(app, raw).ok, false);
});
test("an empty list is a good read", () => {
  assert.equal(sources.parse("study", { sessions: [] }).ok, true);
});
test("only what the count needs is kept, and only the last 60 days", () => {
  const kept = sources.join(ofStudy([block("a", at(29, 9), 30, { note: "private" }), block("old", at(1, 9, 0, 10), 30)]), null, NOW);
  assert.deepEqual(plain(kept), [{ id: "a", at: at(29, 9), min: 30, day: "2026-12-29", edited: at(29, 9) }]);
});
