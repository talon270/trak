import test from "node:test";
import assert from "node:assert/strict";
import { FakeStorage, plain, tab } from "./load.mjs";

const T0 = 1798000000000, DAY = "2026-12-26", KEY = "trak.v1";
const { store, rules } = tab();
const tick = (doc, habit = "reading", day = DAY) => doc.ticks[habit + "|" + day];
/* A document made by a list of edits, so tests read as what a person did. */
const doc = (...edits) => { const d = store.blank(); for (const e of edits) e(d); return d; };
const hand = (on, at, habit = "reading", day = DAY) => d => store.setHand(d, habit, day, on, at);
const auto = (min, at, ids = ["s1"]) => d => store.setAuto(d, "study", DAY, { app: "study", min, target: 25, ids }, at);
const same = (a, b, msg) => assert.equal(store.canon(a), store.canon(b), msg);

test("merge gives the same result in any order", () => {
  const docs = [
    doc(hand(true, T0), auto(25, T0)),
    doc(hand(false, T0 + 5), auto(50, T0 + 1, ["s1", "s2"]), d => store.setHabit(d, { id: "reading", name: "Reading" }, T0)),
    doc(hand(true, T0 + 5), auto(50, T0 + 9, ["s1"]), d => store.setHabit(d, { id: "reading", name: "Read a book" }, T0 + 1))
  ];
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const results = orders.map(([a, b, c]) => store.merge(store.merge(docs[a], docs[b]), docs[c]));
  for (const r of results) same(r, results[0]);
  same(store.merge(docs[0], store.merge(docs[1], docs[2])), results[0], "grouping does not matter");
  assert.equal(results[0].habits.reading.name, "Read a book");
});
test("merging a document with itself changes nothing", () => {
  const d = doc(hand(true, T0), auto(25, T0));
  same(store.merge(d, d), d);
});
test("merge does not change what it is given", () => {
  const a = doc(hand(true, T0)), b = doc(hand(false, T0 + 1)), before = store.canon(a) + store.canon(b);
  const m = store.merge(a, b);
  store.setHand(m, "reading", DAY, true, T0 + 2);
  assert.equal(store.canon(a) + store.canon(b), before);
});
test("an untick beats the older tick it meets on another device", () => {
  const phone = doc(hand(true, T0)), laptop = doc(hand(true, T0), hand(false, T0 + 60000));
  assert.equal(rules.isOn(tick(store.merge(phone, laptop))), false);
  assert.equal(rules.isOn(tick(store.merge(laptop, phone))), false);
});
test("your tap beats an app, whichever came last", () => {
  const unticked = doc(d => store.setHand(d, "study", DAY, false, T0)), later = doc(auto(50, T0 + 60000));
  assert.equal(rules.isOn(tick(store.merge(unticked, later), "study")), false);
});
test("taking your tap back lets the app's proof decide again", () => {
  const d = doc(auto(50, T0), d => store.setHand(d, "study", DAY, false, T0 + 1), d => store.setHand(d, "study", DAY, null, T0 + 2));
  assert.equal(rules.isOn(tick(d, "study")), true);
});
test("undo beats the tap it takes back, on every device", () => {
  const before = doc(hand(true, T0)), old = tick(before).hand;
  const tapped = store.merge(before, before);
  store.setHand(tapped, "reading", DAY, false, T0 + 60000);
  const undone = store.merge(tapped, tapped);
  store.restore(undone, "reading", DAY, old, T0 + 61000);
  assert.equal(rules.isOn(tick(store.merge(undone, tapped))), true);
  assert.equal(rules.isOn(tick(store.merge(tapped, undone))), true);
});
test("a slow clock can still correct an entry it has seen", () => {
  const d = doc(hand(true, T0 + 3600000));          // made by a device whose clock runs an hour fast
  store.setHand(d, "reading", DAY, false, T0);      // corrected here, by a clock that is right
  const other = doc(hand(true, T0 + 3600000));
  assert.equal(rules.isOn(tick(store.merge(d, other))), false);
});
test("two devices with different reads settle on the fuller proof", () => {
  const a = doc(auto(25, T0 + 9, ["s1"])), b = doc(auto(50, T0, ["s1", "s2"]));
  assert.equal(tick(store.merge(a, b), "study").auto.min, 50);
  assert.equal(tick(store.merge(b, a), "study").auto.min, 50);
});
test("canon ignores the order of keys, as Postgres jsonb does", () => {
  assert.equal(store.canon({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: 3 } }), store.canon({ a: { c: 3, d: [2, { x: 2, y: 1 }] }, b: 1 }));
});

test("a write is there after a reload", () => {
  const disk = new FakeStorage();
  assert.deepEqual(plain(tab(disk).store.write(hand(true, T0))), { ok: true });
  assert.equal(rules.isOn(tick(tab(disk).store.current())), true);
});
test("a full store says so, keeps the old data, and does not show the tick", () => {
  const disk = new FakeStorage(), t = tab(disk);
  t.store.write(hand(true, T0));
  const before = disk.getItem(KEY);
  disk.room = 10;
  assert.deepEqual(plain(t.store.write(hand(true, T0, "reading", "2026-12-25"))), { ok: false, reason: "full" });
  assert.equal(disk.getItem(KEY), before);
  assert.equal(tick(t.store.current(), "reading", "2026-12-25"), undefined);
});
test("a change that throws half way writes nothing", () => {
  const disk = new FakeStorage(), t = tab(disk);
  t.store.write(hand(true, T0));
  const before = disk.getItem(KEY);
  assert.throws(() => t.store.write(d => { store.setHand(d, "reading", DAY, false, T0 + 1); throw new Error("half way"); }));
  assert.equal(disk.getItem(KEY), before);
  assert.equal(rules.isOn(tick(t.store.current())), true);
});
for (const [name, text] of [["cut-off JSON", '{"v":1,"habits":{"rea'], ["not an object", "[1,2]"], ["a wrong shape", '{"v":1,"habits":[],"ticks":7}'], ["no version", '{"habits":{},"ticks":{}}']])
  test(`damaged data is kept aside, never overwritten: ${name}`, () => {
    const disk = new FakeStorage();
    disk.setItem(KEY, text);
    const t = tab(disk);
    same(t.store.current(), store.blank());
    assert.deepEqual(plain(t.store.write(hand(true, T0))), { ok: true });
    const aside = [...disk.map.keys()].filter(k => k.startsWith(KEY + ".unreadable-"));
    assert.equal(aside.length, 1);
    assert.equal(disk.getItem(aside[0]), text);
    assert.deepEqual(plain(t.store.damaged()), aside);
  });
test("damaged data with no room to keep it aside blocks writing", () => {
  const disk = new FakeStorage(), text = '{"v":1,"habits":{"rea';
  disk.setItem(KEY, text);
  disk.room = 10;
  assert.deepEqual(plain(tab(disk).store.write(hand(true, T0))), { ok: false, reason: "damaged" });
  assert.equal(disk.getItem(KEY), text);
});
test("data from a newer version is left alone", () => {
  const disk = new FakeStorage(), text = JSON.stringify({ v: 2, habits: {}, ticks: {}, extra: 1 });
  disk.setItem(KEY, text);
  assert.deepEqual(plain(tab(disk).store.write(hand(true, T0))), { ok: false, reason: "newer" });
  assert.equal(disk.getItem(KEY), text);
});
test("two tabs, 25 ticks each, keep all 50", () => {
  const disk = new FakeStorage(), a = tab(disk), b = tab(disk);
  for (let i = 0; i < 25; i++) {
    a.store.write(hand(true, T0 + i, "reading", days(i)));
    b.store.write(hand(true, T0 + i, "cat", days(i)));
  }
  assert.equal(Object.keys(tab(disk).store.current().ticks).length, 50);
});
test("a tab that saved over a stale copy is repaired by the other tab", () => {
  // Chromium can hand a tab an old copy for a few ms, so B's save can drop A's tick.
  const disk = new FakeStorage(), a = tab(disk), b = tab(disk);
  b.store.write(hand(true, T0, "cat"));
  const stale = disk.getItem(KEY);
  a.store.write(hand(true, T0, "reading"));
  disk.setItem(KEY, stale);                          // B's save lands, without A's tick
  assert.equal(a.store.absorb(), true);              // A hears the storage event
  const now = tab(disk).store.current();
  assert.ok(tick(now, "reading") && tick(now, "cat"));
  const settled = disk.getItem(KEY);
  b.store.absorb(); a.store.absorb();
  assert.equal(disk.getItem(KEY), settled, "the tabs do not write back and forth");
});
test("a tap reads the whole store again only when another tab has saved", () => {
  // Counted, not timed: a busy machine made a timed version fail (2026-12-26).
  const disk = new FakeStorage(), t = tab(disk), other = tab(disk);
  t.store.write(hand(true, T0));
  let before = t.parses;
  for (let i = 1; i <= 5; i++) t.store.write(hand(i % 2 === 0, T0 + i));
  assert.equal(t.parses - before, 0);
  other.store.write(hand(true, T0, "cat"));
  before = t.parses;
  t.store.write(hand(true, T0 + 9));
  assert.equal(t.parses - before, 1);
  assert.ok(tick(t.store.current(), "cat"));
});
function days(i) { return tab.days.addDays("2026-01-01", i); }
tab.days = tab().days;
test("of two starting habits, the one that began first is kept", () => {
  const start = from => doc(d => store.setHabit(d, { id: "reading", name: "Reading", rules: [{ from, due: { kind: "daily" }, target: null }] }, 1));
  const early = start("2026-12-01"), late = start("2026-12-20");
  assert.equal(store.merge(early, late).habits.reading.rules[0].from, "2026-12-01");
  assert.equal(store.merge(late, early).habits.reading.rules[0].from, "2026-12-01");
});
test("a starting habit loses to any edit you made", () => {
  const yours = doc(d => store.setHabit(d, { id: "reading", name: "Read a book" }, T0));
  const starting = doc(d => store.setHabit(d, { id: "reading", name: "Reading" }, 1));
  assert.equal(store.merge(starting, yours).habits.reading.name, "Read a book");
});
