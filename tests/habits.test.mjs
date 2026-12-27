import test from "node:test";
import assert from "node:assert/strict";
import { plain, tab } from "./load.mjs";

const { days, habits, rules, store } = tab();
const NOW = new Date(2026, 11, 26, 12).getTime(), TODAY = "2026-12-26";
const DAILY = { kind: "daily" }, WEEKLY4 = { kind: "weekly", n: 4 };
const made = (more = {}, from = "2026-12-01") => habits.create({ id: "h", name: "H", source: null, due: DAILY, target: null, ...more }, from, 0);
const fields = h => ({ name: h.name, source: h.source, due: h.rules.at(-1).due, target: h.rules.at(-1).target });
function score(h, now = NOW, done = []) {
  const s = store.blank();
  store.setHabit(s, h, now);
  for (const d of done) store.setHand(s, h.id, d, true, now);
  const { done: got, due, since } = rules.score(s, s.habits[h.id], {}, now);
  return { text: `${got} of ${due}`, since };
}

test("a new target starts today; earlier days keep the old one", () => {
  const h = made({ source: "study", target: 25 }), next = habits.edit(h, TODAY, { ...fields(h), target: 50 });
  assert.equal(rules.ruleOn(next, "2026-12-25").target, 25);
  assert.equal(rules.ruleOn(next, TODAY).target, 50);
  assert.equal(h.rules.length, 1, "the habit it was given is not changed");
});
test("a rule changed twice in one day leaves one rule for that day", () => {
  let h = made();
  h = habits.edit(h, TODAY, { ...fields(h), due: WEEKLY4 });
  h = habits.edit(h, TODAY, { ...fields(h), due: { kind: "weekly", n: 5 } });
  assert.deepEqual(plain(h.rules.map(r => [r.from, r.due.n ?? 0])), [["2026-12-01", 0], [TODAY, 5]]);
});
test("a rule changed and changed back leaves no trace, so the count does not restart", () => {
  const h = made(), there = habits.edit(h, TODAY, { ...fields(h), due: WEEKLY4 }), back = habits.edit(there, TODAY, fields(h));
  assert.deepEqual(plain(back.rules), plain(h.rules));
  assert.equal(score(there).since, TODAY);
  assert.equal(score(back).since, "2026-12-01");
});
test("a new name changes only the name, without its outer spaces", () => {
  const h = made(), next = habits.edit(h, TODAY, { ...fields(h), name: "  Read a book " });
  assert.deepEqual(plain(next), { ...plain(h), name: "Read a book" });
});
test("a rule that came back from the cloud with its keys in another order is still the same rule", () => {
  const h = { ...made({ due: WEEKLY4 }), rules: [{ target: null, due: { n: 4, kind: "weekly" }, from: "2026-12-01" }] };
  assert.equal(habits.edit(h, TODAY, { ...fields(h), due: WEEKLY4 }).rules.length, 1);
  const twice = { ...h, rules: [...h.rules, { from: "2026-12-14", due: { kind: "weekly", n: 4 }, target: 30 }] };
  assert.equal(score(twice).since, "2026-12-01", "a new target alone does not restart the count");
});
test("three paused days leave the count, and the day you resume is due again", () => {
  const h = habits.resume(habits.pause(made(), TODAY), "2026-12-29");
  assert.deepEqual(plain(h.pauses), [{ from: "2026-12-26", to: "2026-12-28" }]);
  assert.equal(score(h, new Date(2026, 11, 30, 12).getTime()).text, "0 of 26");     // 1 to 25, and the 29th
  assert.equal(rules.pausedSince(h, "2026-12-28"), "2026-12-26");
  assert.equal(rules.pausedSince(h, "2026-12-29"), null);
});
test("paused and resumed on one day leaves nothing", () => {
  assert.deepEqual(plain(habits.resume(habits.pause(made(), TODAY), TODAY).pauses), []);
});
test("pausing twice is pausing once", () => {
  assert.equal(habits.pause(habits.pause(made(), TODAY), "2026-12-27").pauses.length, 1);
});
test("days while a habit was removed are not missed", () => {
  const h = habits.bringBack(habits.remove(made(), TODAY), "2026-12-31");
  assert.equal(h.removed, null);
  assert.equal(score(h, new Date(2027, 0, 1, 12).getTime(), ["2026-12-20"]).text, "1 of 24");   // 3 to 25 Dec, and the 31st
});
test("removed and brought back on one day leaves nothing", () => {
  assert.deepEqual(plain(habits.bringBack(habits.remove(made(), TODAY), TODAY)), plain(made()));
});
test("two devices that both added a habit show them in one order", () => {
  const a = { ...made(), id: "a", order: 4 }, b = { ...made(), id: "b", order: 4 };
  const order = list => { const s = store.blank(); for (const h of list) store.setHabit(s, h, NOW); return rules.active(s).map(h => h.id).join(); };
  assert.equal(order([a, b]), order([b, a]));
});
test("moving a habit swaps it with its neighbour, and the ends stay put", () => {
  const s = store.blank();
  ["a", "b", "c"].forEach(id => store.setHabit(s, { ...made(), id, order: 7 }, NOW));   // equal orders, as after a merge
  const move = (id, step) => { for (const h of habits.move(rules.active(s), id, step)) store.setHabit(s, h, NOW); return rules.active(s).map(h => h.id).join(); };
  assert.equal(move("c", -1), "a,c,b");
  assert.equal(move("a", 1), "c,a,b");
  assert.equal(move("c", -1), "c,a,b");
  assert.equal(move("b", 1), "c,a,b");
  assert.equal(habits.move(rules.active(s), "c", -1).length, 0, "nothing to save");
});
test("every new habit gets its own id, safe to use in a tick's key", () => {
  const ids = Array.from({ length: 1000 }, () => habits.create({ name: "x", source: null, due: DAILY, target: null }, TODAY, 0).id);
  assert.equal(new Set(ids).size, 1000);
  assert.ok(ids.every(id => /^[a-z0-9]+$/.test(id)));
});
test("a habit is described in words: how often, and who ticks it", () => {
  assert.equal(habits.often(DAILY), "Every day");
  assert.equal(habits.often({ kind: "days", days: [1, 3, 5] }), "Mon, Wed, Fri");
  assert.equal(habits.often(WEEKLY4), "4 a week, on any days");
  assert.equal(habits.ticker(null, null), "you tick it");
  assert.equal(habits.ticker("helth", null), "Helth ticks it");
  assert.equal(habits.ticker("study", 25), "Study ticks it at 25\u00a0min");
});
