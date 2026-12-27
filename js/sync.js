/* TRAK · SYNC — this app's own cloud row, one for each account.
 * · run      read the row, merge it into this browser, and send only what the row lacks
 * · soon     run 800 ms after a change, so that a burst of taps is one send
 * · state    what the page says about it; waiting: the first answer has not arrived yet
 * · onChange app.js draws the page again when a run ends
 *
 * The row is only ever replaced by a document that holds all it held: a write names the rev it read,
 * and a row that moved is read and merged again. A row this page cannot read is left as it is.
 */
(function () {
  "use strict";
  const { store, copies, supa } = window.Trak;
  const KEY = "trak.sync.v1";   // this device only: { at: the cloud held all this browser had at this time, copied: last backup }
  const DEBOUNCE_MS = 800, RETRIES = 3, KEEP = 10, BACKUP_EVERY_MS = 5 * 60000;
  const ROWS = "/rest/v1/trak_state", COPIES = "/rest/v1/trak_backups";
  const fail = kind => Object.assign(new Error(kind), { kind });

  const meta = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const keep = more => { try { localStorage.setItem(KEY, JSON.stringify({ ...meta(), ...more })); } catch (e) {} };
  const client = () => supa.holding("trak");
  // The same document as one text, whatever order its keys came in.
  const text = doc => store.canon(store.merge(doc, store.blank()));

  // False = another device wrote since the row was read.
  async function send(c, row, doc) {
    const body = { doc, written_at: new Date().toISOString() };
    if (row) return !!(await c.patch(`${ROWS}?user_id=eq.${c.user()}&rev=eq.${Number(row.rev)}&select=rev`, { ...body, rev: row.rev + 1 }))?.length;
    try { await c.post(ROWS, { ...body, user_id: c.user(), rev: 1 }); }
    catch (e) { if (e.kind === "conflict") return false; throw e; }
    return true;
  }
  // The guard against a bad merge: the last ten sends, at most one in five minutes.
  async function backup(c, doc) {
    if (Date.now() - (meta().copied || 0) < BACKUP_EVERY_MS) return;
    try {
      await c.post(COPIES, { user_id: c.user(), doc });
      keep({ copied: Date.now() });
      const old = await c.get(`${COPIES}?select=id&user_id=eq.${c.user()}&order=id.desc&offset=${KEEP}`);
      if (old.length) await c.del(`${COPIES}?id=in.(${old.map(x => Number(x.id)).join(",")})`);
    } catch (e) {}   // a backup that fails must not make a good send look failed
  }
  // shortcut: the whole row is read on each run. Ask for rev first if 0.6 MB a focus (5 years) starts to cost.
  async function once(c) {
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      const [row] = await c.get(`${ROWS}?select=doc,rev&user_id=eq.${c.user()}`);
      if (row) {
        const why = copies.flaw(row.doc);
        if (why) throw fail(why === "newer" ? "newer" : "cloud");
      }
      const at = Date.now(), saved = store.write(s => { if (row) Object.assign(s, store.merge(s, row.doc)); });
      if (!saved.ok) throw fail(saved.reason);
      const doc = store.current();
      if (row && text(doc) === text(row.doc)) return keep({ at });
      if (await send(c, row, doc)) { keep({ at }); return backup(c, doc); }
    }
    throw fail("race");
  }

  let running = null, again = false, error = null, timer = 0;
  async function pass(c) {
    do {
      again = false;
      try { await once(c); error = null; }
      catch (e) { error = e.kind || "busy"; if (!e.kind) console.error(e); }
    } while (again && !error);
  }
  function run() {
    const c = client();
    if (!c || c.state() !== "in") {
      if (!c || c.state() === "out") { error = null; try { localStorage.removeItem(KEY); } catch (e) {} }
      return Promise.resolve();
    }
    if (error === "expired") error = null;   // you have signed in since
    again = true;   // something may have changed since a run in flight read it
    return running ||= pass(c).finally(() => { running = null; sync.onChange(); });
  }
  function soon() { clearTimeout(timer); timer = setTimeout(run, DEBOUNCE_MS); }

  // Entries stamped since the cloud last held everything.
  function pending(since) {
    const { habits, ticks } = store.current();
    return Object.values(habits).filter(h => h.at > since).length +
      Object.values(ticks).filter(t => Math.max(t.hand?.at || 0, t.auto?.at || 0) > since).length;
  }
  function state() {
    const c = client(), signed = c ? c.state() : "out";
    if (signed === "out") return null;
    const { at = 0 } = meta();
    return { at, running: !!running, error: signed === "expired" ? "expired" : error, pending: pending(at) };
  }
  const waiting = () => !!running && !meta().at;

  const sync = window.Trak.sync = { run, soon, state, waiting, onChange() {} };
})();
