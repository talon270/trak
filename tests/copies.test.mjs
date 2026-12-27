import test from "node:test";
import assert from "node:assert/strict";
import { plain, tab } from "./load.mjs";

const { copies, days, habits, store } = tab();
const NOW = new Date(2026, 11, 26, 12).getTime(), DAILY = { kind: "daily" };
const make = (id, name, source = null, order = 0) => habits.create({ id, name, source, due: DAILY, target: source === "study" ? 25 : null }, "2026-12-01", order);
function sample() {
  const s = store.blank();
  store.setHabit(s, make("study", "Studying", "study", 1), NOW);
  store.setHabit(s, make("reading", "Reading"), NOW);
  store.setHand(s, "reading", "2026-12-25", true, days.begin("2026-12-25") + 36e5);
  store.setHand(s, "reading", "2026-12-24", true, NOW);                       // two days late
  store.setHand(s, "reading", "2026-12-23", false, NOW);
  store.setAuto(s, "study", "2026-12-25", { app: "study", min: 50, target: 25, ids: ["a"] }, NOW);
  return s;
}
const file = (change = () => {}) => { const d = JSON.parse(copies.backup(sample(), NOW)); change(d); return JSON.stringify(d); };

test("a backup loaded into an empty store gives the same data", () => {
  const got = copies.read(copies.backup(sample(), NOW));
  assert.equal(got.made, NOW);
  assert.equal(store.canon(store.merge(store.blank(), got.doc)), store.canon(sample()));
});
test("what a backup adds is counted, and the second time it is nothing", () => {
  const { doc } = copies.read(file()), empty = store.blank();
  assert.deepEqual(plain(copies.news(empty, doc)), { habits: 2, ticks: 4 });
  assert.deepEqual(plain(copies.news(store.merge(empty, doc), doc)), { habits: 0, ticks: 0 });
});
test("an older backup does not bring back what you changed since", () => {
  const { doc } = copies.read(file()), now = sample();
  store.setHand(now, "reading", "2026-12-25", false, NOW + 1);
  assert.deepEqual(plain(copies.news(now, doc)), { habits: 0, ticks: 0 });
});
test("a file is refused with its reason", () => {
  assert.equal(copies.read(file().slice(0, 300)).error, "unreadable");
  assert.equal(copies.read("").error, "unreadable");
  assert.equal(copies.read("null").error, "other");
  assert.equal(copies.read('{"sessions":[],"settings":{}}').error, "other");  // Study's own backup
  assert.equal(copies.read('{"v":1,"sessions":[],"settings":{}}').error, "other");
  assert.equal(copies.read(file(d => { d.v = 2; })).error, "newer");
});
for (const [name, change] of [
  ["a habit without rules", d => { delete d.habits.reading.rules; }],
  ["a habit with an empty list of rules", d => { d.habits.reading.rules = []; }],
  ["a rule that is due in no known way", d => { d.habits.reading.rules[0].due = { kind: "monthly" }; }],
  ["0 times a week", d => { d.habits.reading.rules[0].due = { kind: "weekly", n: 0 }; }],
  ["set days with none set", d => { d.habits.reading.rules[0].due = { kind: "days", days: [] }; }],
  ["a target in words", d => { d.habits.study.rules[0].target = "25"; }],
  ["a name that is no text", d => { d.habits.reading.name = { a: 1 }; }],
  ["an app nobody knows", d => { d.habits.reading.source = "strava"; }],
  ["a habit under another's key", d => { d.habits.reading.id = "cat"; }],
  ["a pause without a start", d => { d.habits.reading.pauses = [{ to: null }]; }],
  ["a day that does not exist", d => { d.ticks["reading|2026-02-30"] = { hand: { on: true, at: 1 } }; }],
  ["a tick with no time", d => { d.ticks["reading|2026-12-25"].hand = { on: true }; }],
  ["a tick that is neither on nor off", d => { d.ticks["reading|2026-12-25"].hand.on = "yes"; }],
  ["a proof without its sessions", d => { delete d.ticks["study|2026-12-25"].auto.ids; }],
  ["a tick that is a list", d => { d.ticks["reading|2026-12-25"] = []; }],
  ["ticks that are a list", d => { d.ticks = []; }]
]) test(`a damaged backup is refused whole: ${name}`, () => {
  const got = copies.read(file(change));
  assert.equal(got.error, "damaged");
  assert.equal(got.doc, undefined);
});
test("a key that names the prototype is refused", () => {
  assert.equal(copies.read(file().replace('"ticks":{', '"ticks":{"__proto__":{"hand":{"on":true,"at":1}},')).error, "damaged");
});
test("a file can bring nothing but habits and ticks", () => {
  const { doc } = copies.read(file(d => { d.evil = 1; }));
  assert.deepEqual(plain(Object.keys(doc)).sort(), ["habits", "settings", "ticks", "v"]);
});

test("the CSV has one row per tick, oldest first, and says who ticked", () => {
  assert.deepEqual(copies.csv(sample()).replace("\ufeff", "").split("\r\n"), [
    "day,habit,done,ticked by,minutes,added later",
    "2026-12-23,Reading,no,hand,,",
    "2026-12-24,Reading,yes,hand,,yes",
    "2026-12-25,Reading,yes,hand,,",
    "2026-12-25,Studying,yes,Study,50,", ""]);
});
test("a tick you took back is no row", () => {
  const s = sample();
  store.setHand(s, "reading", "2026-12-25", null, NOW + 1);
  assert.ok(!copies.csv(s).includes("2026-12-25,Reading"));
});
test("a name cannot break the table or run as a formula", () => {
  const s = store.blank();
  store.setHabit(s, make("a", 'Read, "slowly"'), NOW);
  store.setHabit(s, make("b", "=1+1"), NOW);
  for (const id of ["a", "b"]) store.setHand(s, id, "2026-12-25", true, days.begin("2026-12-25"));
  assert.match(copies.csv(s), /2026-12-25,"Read, ""slowly""",yes/);
  assert.match(copies.csv(s), /2026-12-25,'=1\+1,yes/);
});
