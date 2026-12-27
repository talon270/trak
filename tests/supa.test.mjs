import test from "node:test";
import assert from "node:assert/strict";
import { FakeStorage, plain, tab } from "./load.mjs";

const PROJECT = { name: "demo", url: "https://demo.supabase.co", key: "public-key", holds: ["study", "helth"] };
const UID = "11111111-2222-3333-4444-555555555555", AUTH = "trak.auth.demo";
/* fetch that answers from a list and records what it was asked. An answer is [status, body] or "down". */
function net(...answers) {
  const log = [];
  const fetch = async (url, init) => {
    log.push({ url, ...init });
    const a = answers.shift();
    if (a === "down" || !a) throw new TypeError("Failed to fetch");
    return { ok: a[0] < 400, status: a[0], json: async () => a[1] };
  };
  return { fetch, log };
}
const session = (n, expires_in = 3600) => [200, { access_token: "access" + n, refresh_token: "refresh" + n, expires_in, user: { id: UID, email: "me@example.com" } }];
function open(n, disk = new FakeStorage()) { return { disk, c: tab(disk, ["days", "rules", "store", "supa"], { fetch: n.fetch }).supa.client(PROJECT) }; }
const kind = async p => { try { await p; return "no error"; } catch (e) { return e.kind; } };

test("signing in keeps the tokens and never the password", async () => {
  const n = net(session(1)), { disk, c } = open(n);
  await c.signIn("me@example.com", "hunter2");
  assert.equal(c.state(), "in");
  assert.ok(![...disk.map.values()].join().includes("hunter2"));
  assert.ok(!n.log[0].url.includes("hunter2"));
});
test("a wrong password says so and keeps nothing", async () => {
  const { disk, c } = open(net([400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }]));
  assert.equal(await kind(c.signIn("me@example.com", "nope")), "password");
  assert.equal(c.state(), "out");
  assert.equal(disk.getItem(AUTH), null);
});
test("a request carries the token to its own project only, with no cookie and no referrer", async () => {
  const n = net(session(1), [200, []]), { c } = open(n);
  await c.signIn("a", "b");
  await c.get("/rest/v1/x");
  const r = n.log[1];
  assert.equal(r.url, "https://demo.supabase.co/rest/v1/x");
  assert.equal(r.headers.Authorization, "Bearer access1");
  assert.deepEqual([r.credentials, r.referrerPolicy, r.redirect, r.cache], ["omit", "no-referrer", "error", "no-store"]);
});
test("an old token is renewed first, and only once for two requests at a time", async () => {
  const n = net(session(1, 30), session(2), [200, []], [200, []]), { c } = open(n);
  await c.signIn("a", "b");
  await Promise.all([c.get("/a"), c.get("/b")]);
  assert.equal(n.log.filter(r => r.url.includes("refresh_token")).length, 1);
  assert.ok(n.log.slice(2).every(r => r.headers.Authorization === "Bearer access2"));
});
test("no network while renewing is not a sign-out", async () => {
  const { disk, c } = open(net(session(1, 30), "down"));
  await c.signIn("a", "b");
  assert.equal(await kind(c.get("/a")), "offline");
  assert.equal(c.state(), "in");
  assert.ok(disk.getItem(AUTH).includes("refresh1"));
});
test("a server fault while renewing is not a sign-out either", async () => {
  const { c } = open(net(session(1, 30), [503, null]));
  await c.signIn("a", "b");
  assert.equal(await kind(c.get("/a")), "busy");
  assert.equal(c.state(), "in");
});
test("a refused renewal ends the session, and the address stays for the form", async () => {
  const { disk, c } = open(net(session(1, 30), [400, { error_code: "refresh_token_already_used" }]));
  await c.signIn("a", "b");
  assert.equal(await kind(c.get("/a")), "expired");
  assert.equal(c.state(), "expired");
  assert.equal(c.email(), "me@example.com");
  assert.ok(!/access1|refresh1/.test(disk.getItem(AUTH)));
});
test("a refused token is renewed once, then the request is tried again", async () => {
  const n = net(session(1), [401, null], session(2), [200, [{ ok: 1 }]]), { c } = open(n);
  await c.signIn("a", "b");
  assert.deepEqual(plain(await c.get("/a")), [{ ok: 1 }]);
});
test("another tab's new token is used, not renewed a second time", async () => {
  const disk = new FakeStorage(), n = net(session(1, 30), session(2), [200, []], [200, []]);
  const a = open(n, disk).c, b = open(n, disk).c;
  await a.signIn("a", "b");
  await a.get("/a");
  await b.get("/b");
  assert.equal(n.log.at(-1).headers.Authorization, "Bearer access2");
});
test("two tabs that renew at the same moment spend one token between them", async () => {
  let last = Promise.resolve();        // the browser's own lock: one holder at a time, across tabs
  const navigator = { locks: { request: (name, fn) => (last = last.then(fn)) } };
  const disk = new FakeStorage(), n = net(session(1, 30), session(2), [200, []], [200, []]);
  const [a, b] = [0, 0].map(() => tab(disk, ["days", "rules", "store", "supa"], { fetch: n.fetch, navigator }).supa.client(PROJECT));
  await a.signIn("a", "b");
  await Promise.all([a.get("/a"), b.get("/b")]);
  assert.equal(n.log.filter(r => r.url.includes("refresh_token")).length, 1);
});
test("signing out ends this session only, never Study's or Helth's", async () => {
  const n = net(session(1), [204, null]), { disk, c } = open(n);
  await c.signIn("a", "b");
  await c.signOut();
  assert.equal(n.log[1].url, "https://demo.supabase.co/auth/v1/logout?scope=local");
  assert.equal(disk.getItem(AUTH), null);
});
test("signing out works with no network", async () => {
  const { c } = open(net(session(1), "down"));
  await c.signIn("a", "b");
  await c.signOut();
  assert.equal(c.state(), "out");
});
test("the reader can only read, and only your row of its one table", async () => {
  const n = net(session(1), [200, []]), { c } = open(n);
  await c.signIn("a", "b");
  const { supa } = tab(new FakeStorage(), ["days", "rules", "store", "supa"]);
  const r = supa.reader(c, "study_state");
  assert.deepEqual(plain(Object.keys(r)), ["get"]);
  assert.ok(Object.isFrozen(r));
  await r.get("updated_at");
  const { url, method } = n.log[1];
  assert.equal(method, "GET");
  assert.equal(url, `https://demo.supabase.co/rest/v1/study_state?select=updated_at&user_id=eq.${UID}&limit=1`);
});
test("no file of the app can write to Study's or Helth's data", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const files = readdirSync(new URL("../js/", import.meta.url)).map(f => [f, readFileSync(new URL("../js/" + f, import.meta.url), "utf8")]);
  const naming = files.filter(([, t]) => /studyTracker\.v1|ironframe\.state\.v1|study_state|wellness_state/.test(t)).map(([f]) => f);
  assert.deepEqual(naming, ["sources.js"], "one file knows their names");
  const reader = files.find(([f]) => f === "sources.js")[1];
  assert.deepEqual(reader.match(/(setItem|removeItem)\([^,)]*/g), ["setItem(CACHE_KEY"], "and writes only its own cache");
  assert.ok(!/\bfetch\(|"(POST|PUT|PATCH|DELETE)"/.test(reader), "and sends nothing itself");
});
test("a write carries its body, asks for what it needs back, and tries once more after a refused token", async () => {
  const n = net(session(1), [401, null], session(2), [201, null], [200, [{ rev: 2 }]], [204, null]), { c } = open(n);
  await c.signIn("a", "b");
  await c.post("/rest/v1/t", { x: 1 });
  assert.deepEqual(plain(await c.patch("/rest/v1/t?id=eq.1", { x: 2 })), [{ rev: 2 }]);
  await c.del("/rest/v1/t?id=in.(1)");
  const [, , , post, patch, del] = n.log;
  assert.deepEqual([post.method, post.body, post.headers.Prefer], ["POST", '{"x":1}', "return=minimal"]);
  assert.equal(post.headers.Authorization, "Bearer access2");
  assert.deepEqual([patch.method, patch.headers.Prefer], ["PATCH", "return=representation"]);
  assert.equal(del.method, "DELETE");
});
test("a row that is already there is a conflict", async () => {
  const { c } = open(net(session(1), [409, { code: "23505" }]));
  await c.signIn("a", "b");
  assert.equal(await kind(c.post("/rest/v1/t", {})), "conflict");
});
