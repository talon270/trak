import test from "node:test";
import assert from "node:assert/strict";
import { FakeStorage, plain, tab } from "./load.mjs";

const UID = "11111111-2222-3333-4444-555555555555", DAY = "2026-12-26";
const FILES = ["days", "rules", "store", "habits", "copies", "supa", "sync"];

// Postgres keeps object keys by length, then by bytes.
const jsonb = v => Array.isArray(v) ? v.map(jsonb) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map(k => [k, jsonb(v[k])])) : v;

/* trak's two tables, as PostgREST answers for them. before(method, table) may act as another device would. */
function cloud() {
  const c = { row: null, backups: [], log: [], down: false, before: null, nextId: 1 };
  const reply = (status, body = null) => ({ ok: status < 400, status, json: async () => jsonb(body) });
  c.fetch = async (url, init) => {
    const u = new URL(url), table = u.pathname.replace("/rest/v1/", ""), method = init.method;
    c.log.push(method + " " + table);
    if (c.down) throw new TypeError("Failed to fetch");
    const forced = c.before && c.before(method, table);
    if (forced) return reply(forced, { message: "forced" });
    const body = init.body && JSON.parse(init.body);
    if (table === "trak_state") {
      if (method === "GET") return reply(200, c.row ? [{ doc: c.row.doc, rev: c.row.rev }] : []);
      if (method === "POST") { if (c.row) return reply(409); c.row = body; return reply(201); }
      if (!c.row || u.searchParams.get("rev") !== "eq." + c.row.rev) return reply(200, []);
      c.row = { ...c.row, ...body };
      return reply(200, [{ rev: c.row.rev }]);
    }
    if (table === "trak_backups") {
      if (method === "POST") { c.backups.push({ id: c.nextId++, doc: body.doc }); return reply(201); }
      if (method === "GET") return reply(200, c.backups.map(b => ({ id: b.id })).reverse().slice(+u.searchParams.get("offset")));
      const ids = u.searchParams.get("id").slice(4, -1).split(",").map(Number);
      c.backups = c.backups.filter(b => !ids.includes(b.id));
      return reply(204);
    }
    return reply(404);
  };
  return c;
}
function device(c, { signedIn = true, disk = new FakeStorage() } = {}) {
  if (signedIn) disk.setItem("trak.auth.demo", JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: Date.now() + 36e5, user_id: UID, email: "me@example.com" }));
  const t = tab(disk, FILES, { fetch: c.fetch, setTimeout, clearTimeout });
  t.config.projects.push({ name: "demo", url: "https://demo.supabase.co", key: "public-key", holds: ["trak"] });
  return Object.assign(t, { disk });
}
const habit = (id, name = id, from = "2026-12-01") => ({ id, name, source: null, order: 0, rules: [{ from, due: { kind: "daily" }, target: null }], pauses: [], removed: null });
const add = (t, id, name) => t.store.write(s => t.store.setHabit(s, habit(id, name)));
const tick = (t, id, day = DAY, on = true) => t.store.write(s => t.store.setHand(s, id, day, on));
const ticks = doc => Object.keys(plain(doc).ticks).sort();
const writes = c => c.log.filter(x => !x.startsWith("GET"));

test("the first device with data makes the row", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  tick(a, "reading");
  await a.sync.run();
  assert.equal(c.row.rev, 1);
  assert.equal(c.row.user_id, UID);
  assert.deepEqual(ticks(c.row.doc), ["reading|" + DAY]);
  assert.equal(a.sync.state().error, null);
});
test("an empty second device gets everything and sends nothing", async () => {
  const c = cloud(), a = device(c), b = device(c);
  add(a, "reading");
  tick(a, "reading");
  await a.sync.run();
  c.log.length = 0;
  await b.sync.run();
  assert.deepEqual(Object.keys(plain(b.store.current()).habits), ["reading"]);
  assert.deepEqual(ticks(b.store.current()), ["reading|" + DAY]);
  assert.deepEqual(writes(c), []);
});
test("nothing new sends nothing, though the cloud gives keys back in another order", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  tick(a, "reading");
  await a.sync.run();
  c.log.length = 0;
  await a.sync.run();
  assert.deepEqual(c.log, ["GET trak_state"]);
});
test("each device's changes reach the other", async () => {
  const c = cloud(), a = device(c), b = device(c);
  add(a, "reading");
  await a.sync.run();
  await b.sync.run();
  tick(a, "reading", "2026-12-24");
  tick(b, "reading", "2026-12-25");
  await a.sync.run();
  await b.sync.run();
  await a.sync.run();
  const both = ["reading|2026-12-24", "reading|2026-12-25"];
  assert.deepEqual(ticks(a.store.current()), both);
  assert.deepEqual(ticks(b.store.current()), both);
  assert.deepEqual(ticks(c.row.doc), both);
});
test("a row that moved between the read and the write keeps both changes", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  await a.sync.run();
  tick(a, "reading", "2026-12-24");
  c.before = (method, table) => {
    if (method !== "PATCH" || table !== "trak_state") return;
    c.before = null;                                     // another device saves first, once
    c.row.doc.ticks["reading|2026-12-25"] = { hand: { on: true, at: Date.now() } };
    c.row.rev++;
  };
  await a.sync.run();
  assert.deepEqual(ticks(c.row.doc), ["reading|2026-12-24", "reading|2026-12-25"]);
  assert.deepEqual(ticks(a.store.current()), ["reading|2026-12-24", "reading|2026-12-25"]);
  assert.equal(a.sync.state().error, null);
});
test("it retries a lost race three times, then says so", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  await a.sync.run();
  await new Promise(r => setTimeout(r, 2));
  tick(a, "reading");
  c.log.length = 0;
  c.before = method => { if (method === "PATCH") c.row.rev++; };
  await a.sync.run();
  assert.equal(c.log.filter(x => x === "PATCH trak_state").length, 4);
  assert.equal(a.sync.state().error, "race");
  assert.equal(a.sync.state().pending, 1);
});
test("two devices that both find no row make one row", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  c.before = method => {
    if (method !== "POST") return;
    c.before = null;                                     // the other device's row lands first
    c.row = { user_id: UID, rev: 1, doc: { v: 1, habits: { cat: { ...habit("cat"), at: 5 } }, ticks: {}, settings: { at: 0 } } };
  };
  await a.sync.run();
  assert.deepEqual(Object.keys(c.row.doc.habits).sort(), ["cat", "reading"]);
  assert.equal(a.sync.state().error, null);
});
for (const [name, doc, error] of [
  ["a newer row", { v: 2, habits: {}, ticks: {}, settings: { at: 0 } }, "newer"],
  ["a damaged row", { v: 1, habits: "gone", ticks: {}, settings: { at: 0 } }, "cloud"],
  ["an empty row", {}, "cloud"]
]) test(name + " is left exactly as it is", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  c.row = { user_id: UID, rev: 7, doc };
  const mine = a.disk.getItem("trak.v1");
  await a.sync.run();
  assert.equal(a.sync.state().error, error);
  assert.deepEqual(writes(c), []);
  assert.deepEqual(c.row.doc, doc);
  assert.equal(a.disk.getItem("trak.v1"), mine, "and nothing of it is merged in");
});
test("no network loses nothing and counts what waits", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  await a.sync.run();
  c.down = true;
  await new Promise(r => setTimeout(r, 2));
  tick(a, "reading", "2026-12-24");
  tick(a, "reading", "2026-12-25");
  await a.sync.run();
  assert.equal(a.sync.state().error, "offline");
  assert.equal(a.sync.state().pending, 2);
  c.down = false;
  await a.sync.run();
  assert.equal(a.sync.state().error, null);
  assert.equal(a.sync.state().pending, 0);
  assert.equal(ticks(c.row.doc).length, 2);
});
test("a change made while a run is sending goes out too", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  let second;
  c.before = method => {
    if (method !== "POST") return;
    c.before = null;                                     // a tap lands after the document to send was taken
    tick(a, "reading");
    second = a.sync.run();
  };
  await a.sync.run();
  await second;
  assert.deepEqual(ticks(c.row.doc), ["reading|" + DAY]);
});
test("backups: at most one in five minutes, and ten are kept", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  await a.sync.run();
  tick(a, "reading", "2026-12-01");
  await a.sync.run();
  assert.equal(c.backups.length, 1, "the second send came too soon for another");
  for (let d = 2; d <= 13; d++) {
    a.disk.setItem("trak.sync.v1", JSON.stringify({ ...JSON.parse(a.disk.getItem("trak.sync.v1")), copied: 0 }));
    tick(a, "reading", `2026-12-${String(d).padStart(2, "0")}`);
    await a.sync.run();
  }
  assert.equal(c.backups.length, 10);
  assert.equal(Object.keys(c.backups.at(-1).doc.ticks).length, 13, "the newest is kept");
});
test("a backup that fails does not fail the sync", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  c.before = (method, table) => table === "trak_backups" ? 500 : 0;
  await a.sync.run();
  assert.equal(a.sync.state().error, null);
  assert.equal(c.row.rev, 1);
});
test("signed out: nothing is asked, and the page is told it is on its own", async () => {
  const c = cloud(), a = device(c, { signedIn: false });
  add(a, "reading");
  await a.sync.run();
  assert.deepEqual(c.log, []);
  assert.equal(a.sync.state(), null);
});
test("an ended sign-in is said, and nothing is asked", async () => {
  const c = cloud(), a = device(c);
  a.disk.setItem("trak.auth.demo", JSON.stringify({ email: "me@example.com" }));
  add(a, "reading");
  await a.sync.run();
  assert.equal(a.sync.state().error, "expired");
  assert.deepEqual(c.log, []);
});
test("a table that is not there is said", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  c.before = () => 404;
  await a.sync.run();
  assert.equal(a.sync.state().error, "missing");
});
test("only trak's own two tables are ever named", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  await a.sync.run();
  tick(a, "reading");
  await a.sync.run();
  assert.deepEqual([...new Set(c.log.map(x => x.split(" ")[1]))].sort(), ["trak_backups", "trak_state"]);
});
test("signing in again clears the old warning at once, not when the run ends", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  c.before = () => { a.disk.setItem("trak.auth.demo", JSON.stringify({ email: "me@example.com" })); c.before = null; return 401; };
  await a.sync.run();
  assert.equal(a.sync.state().error, "expired");
  a.disk.setItem("trak.auth.demo", JSON.stringify({ access_token: "b", refresh_token: "s", expires_at: Date.now() + 36e5, user_id: UID }));
  const run = a.sync.run();
  assert.equal(a.sync.state().error, null);
  await run;
});
test("a browser that cannot save is not blamed on the cloud, and nothing is sent", async () => {
  const c = cloud(), a = device(c);
  add(a, "reading");
  a.disk.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
  await a.sync.run();
  assert.equal(a.sync.state().error, "full");
  assert.deepEqual(writes(c), []);
});
