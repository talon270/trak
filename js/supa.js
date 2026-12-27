/* TRAK · SUPA — sign-in and requests to Supabase, one client per project.
 * · trak signs in for itself: a renewal token works once, so sharing Study's or Helth's
 *   would sign those apps out
 * · reader()  the guard for "never write to Study or Helth": it can get, and nothing else.
 *             post, patch and del are for trak's own two tables
 * · A lost network is never treated as a sign-out; only a refusal from the server is
 *
 * The password goes to the project's own address and is kept nowhere. The tokens are in localStorage,
 * where any page on this address can read them; a page with no server of its own has no safer place.
 */
(function () {
  "use strict";
  const RENEW_EARLY_MS = 60000, TIMEOUT_MS = 10000;
  const fail = (kind, message) => Object.assign(new Error(message || kind), { kind });

  function client({ name, url, key }) {
    const KEY = "trak.auth." + name;
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
    const keep = a => localStorage.setItem(KEY, JSON.stringify(a));
    const fresh = a => a.access_token && a.expires_at - RENEW_EARLY_MS > Date.now();

    async function send(method, path, { body, token, prefer } = {}) {
      let r;
      try {
        r = await fetch(url + path, {
          method, headers: { apikey: key, "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }), ...(prefer && { Prefer: prefer }) },
          body: body && JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
          cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error"
        });
      } catch (e) { throw fail("offline"); }
      const data = await r.json().catch(() => null);
      if (r.ok) return data;
      throw fail(r.status === 401 ? "refused" : r.status === 404 ? "missing" : r.status === 409 ? "conflict" : r.status === 429 || r.status >= 500 ? "busy" : "rejected", data && (data.msg || data.message));
    }
    function store(j) {
      if (!j || typeof j.access_token !== "string" || typeof j.refresh_token !== "string" || !/^[0-9a-f-]{36}$/.test(j.user?.id)) throw fail("busy", "an answer without a session");
      keep({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, user_id: j.user.id, email: j.user.email });
      return j.access_token;
    }

    async function signIn(email, password) {
      let j;
      try { j = await send("POST", "/auth/v1/token?grant_type=password", { body: { email, password } }); }
      catch (e) { throw ["rejected", "refused"].includes(e.kind) ? fail("password") : e; }
      store(j);
    }
    // scope=local ends this one session. Without it Supabase ends every session you have, Study's and Helth's too.
    async function signOut() {
      const { access_token } = load();
      localStorage.removeItem(KEY);
      if (access_token) await send("POST", "/auth/v1/logout?scope=local", { token: access_token }).catch(() => {});
    }

    let renewing = null;
    const lock = fn => navigatorLocks() ? navigatorLocks().request(KEY, fn) : fn();   // two tabs must not spend one renewal token
    async function renew(spent) {
      const a = load();
      if (fresh(a) && a.access_token !== spent) return a.access_token;                // another tab has just done it
      if (!a.refresh_token) throw fail(a.email ? "expired" : "out");
      try { return store(await send("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: a.refresh_token } })); }
      catch (e) {
        if (!["rejected", "refused"].includes(e.kind)) throw e;
        keep({ email: a.email });
        throw fail("expired");
      }
    }
    function token(spent) {
      const a = load();
      if (fresh(a) && a.access_token !== spent) return a.access_token;
      return renewing ||= Promise.resolve(lock(() => renew(spent))).finally(() => { renewing = null; });
    }
    async function call(method, path, more) {
      const t = await token();
      try { return await send(method, path, { ...more, token: t }); }
      catch (e) { if (e.kind !== "refused") throw e; }
      // The server refused a token that looked good: renew once. A refused write was not done, so it is safe to send again.
      return send(method, path, { ...more, token: await token(t) });
    }
    const get = path => call("GET", path);
    const post = (path, body) => call("POST", path, { body, prefer: "return=minimal" });
    const patch = (path, body) => call("PATCH", path, { body, prefer: "return=representation" });
    const del = path => call("DELETE", path);

    return {
      name, signIn, signOut, get, post, patch, del, email: () => load().email || "", user: () => load().user_id,
      state: () => { const a = load(); return a.refresh_token ? "in" : a.email ? "expired" : "out"; }
    };
  }
  const navigatorLocks = () => typeof navigator === "object" && navigator.locks;

  const reader = (c, table) => Object.freeze({ get: select => c.get(`/rest/v1/${table}?select=${select}&user_id=eq.${c.user()}&limit=1`) });

  // The client of the project that holds this app's data, or null while none is set up.
  const made = new Map();
  function holding(app) {
    const p = window.Trak.config.projects.find(x => x.holds.includes(app));
    if (p && !made.has(p)) made.set(p, client(p));
    return p ? made.get(p) : null;
  }

  window.Trak.supa = { client, reader, holding };
})();
