import test from "node:test";
import assert from "node:assert/strict";
import { tab } from "./load.mjs";

const { days } = tab();
const at = (y, m, d, h, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();

test("the day turns at 04:00, to the second", () => {
  assert.equal(days.dayOf(at(2026, 12, 29, 3, 59, 59)), "2026-12-28");
  assert.equal(days.dayOf(at(2026, 12, 29, 4, 0, 0)), "2026-12-29");
  assert.equal(days.dayOf(at(2026, 12, 29, 23, 59)), "2026-12-29");
});
test("a late night over new year belongs to the old year", () => {
  assert.equal(days.dayOf(at(2027, 1, 1, 1, 30)), "2026-12-31");
});
test("a bare day comes back unchanged", () => {
  assert.equal(days.dayOf("2026-10-01"), "2026-10-01");
});
test("a UTC timestamp is read in local time", () => {
  assert.equal(days.dayOf(new Date(at(2026, 10, 1, 5)).toISOString()), "2026-10-01");
});
test("two years of days step by one, clock changes included", () => {
  let day = "2026-01-01";
  for (let i = 1; i <= 730; i++) {
    const next = days.addDays(day, 1);
    assert.ok(next > day, `${day} -> ${next}`);
    assert.equal(days.addDays(next, -1), day);
    assert.equal(days.weekday(next), days.weekday(day) % 7 + 1);
    const [y, m, d] = next.split("-").map(Number);
    assert.equal(days.dayOf(at(y, m, d, 4)), next);
    assert.equal(days.dayOf(at(y, m, d, 1, 30)), day);
    assert.equal(days.dayOf(days.begin(next)), next);
    assert.equal(days.dayOf(days.begin(next) - 1), day);
    day = next;
  }
  assert.equal(day, "2028-01-01");
});
test("a week starts on Monday", () => {
  assert.equal(days.weekStart("2026-12-26"), "2026-12-21");
  assert.equal(days.weekStart("2026-12-21"), "2026-12-21");
  assert.equal(days.weekStart("2026-12-27"), "2026-12-21");
  assert.equal(days.weekStart("2027-01-01"), "2026-12-28");
});
