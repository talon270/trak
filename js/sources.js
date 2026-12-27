/* TRAK · SOURCES — reads Study and Helth, and never writes to them.
 * · parse          one copy of an app's data, checked. Anything unknown makes it a failed read, not zero minutes
 * · join           this browser's copy and the cloud's, one entry per session
 * · evidence       the ticks those sessions prove; applyEvidence stores them
 * · gone           days whose proof is no longer in the app
 * · read           both copies, with the time of the last good read
 *
 * Kept from each session: its id, time, day and minutes. Notes and exercises are never stored here.
 */
(function () {
  "use strict";
  const { days, rules, store, supa } = window.Trak;
  const KEEP_DAYS = 60;                  // twice the 30 days that are counted
  const CACHE_KEY = "trak.reads.v1";     // this device only, never synced
  const APPS = {
    study: { name: "Study", key: "studyTracker.v1", table: "study_state", version: "updated_at", select: "sessions:data->sessions,deleted:data->deleted" },
    helth: { name: "Helth", key: "ironframe.state.v1", table: "wellness_state", version: "rev", select: "sessions:doc->ironframe->sessions" }
  };

  /* ---------- the shape of each app's sessions ---------- */
  const isDay = x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const calendarDay = t => days.ymd(new Date(t));
  const SHAPE = {
    study: x => typeof x.id === "string" && Number.isFinite(x.startedAt) && Number.isFinite(x.minutes) &&
      { id: x.id, at: x.startedAt, min: x.minutes, day: days.dayOf(x.startedAt), edited: x.editedAt || 0 },
    helth: x => {
      const at = Date.parse(x.dateISO);
      if (!Number.isFinite(at) || (x.dayKey != null && !isDay(x.dayKey))) return null;
      // A workout typed in later has its own training day. One saved the same night follows the 04:00 rule.
      const day = x.dayKey && x.dayKey !== calendarDay(at) ? x.dayKey : days.dayOf(at);
      return { id: x.id ?? "at:" + x.dateISO, at, min: 0, day, edited: x.updatedAt || "", ...(x.completed === false && { off: true }) };
    }
  };
  function parse(app, raw) {
    if (!raw || !Array.isArray(raw.sessions)) return { ok: false, sessions: [], deleted: {} };
    const sessions = raw.sessions.map(x => (x && SHAPE[app](x)) || null);
    return { ok: !sessions.includes(null), sessions: sessions.filter(Boolean), deleted: raw.deleted && typeof raw.deleted === "object" ? raw.deleted : {} };
  }
  function join(a, b, now = Date.now()) {
    const out = new Map(), first = days.addDays(days.today(now), -KEEP_DAYS);
    const deletedAt = id => Math.max(Number(a?.deleted[id]) || 0, Number(b?.deleted[id]) || 0);
    for (const x of [...(a?.sessions || []), ...(b?.sessions || [])])
      if (!out.has(x.id) || x.edited > out.get(x.id).edited) out.set(x.id, x);
    // Study's own rule: a deletion holds unless the session was edited after it.
    return [...out.values()].filter(x => x.day >= first && !(deletedAt(x.id) && deletedAt(x.id) >= x.edited));
  }

  /* ---------- what the sessions prove ---------- */
  const autosOf = (state, habit) => Object.entries(state.ticks).filter(([k, t]) => t.auto && k.startsWith(habit.id + "|")).map(([k, t]) => [k.slice(habit.id.length + 1), t]);

  function evidence(state, app, sessions, now = Date.now()) {
    const today = days.today(now), out = [];
    for (const h of rules.active(state).filter(x => x.source === app)) {
      const counted = new Map(autosOf(state, h).flatMap(([day, t]) => (t.auto.ids || []).map(id => [id, day])));
      const byDay = new Map();
      for (const x of sessions) {
        if (x.off) continue;
        const day = counted.get(x.id) || x.day;     // once counted for a day, always for that day
        byDay.set(day, [...(byDay.get(day) || []), x]);
      }
      for (const [day, list] of byDay) {
        if (day < h.rules[0].from || day > today) continue;
        const { target } = rules.ruleOn(h, day), old = (state.ticks[h.id + "|" + day] || {}).auto;
        const min = list.reduce((n, x) => n + x.min, 0), ids = list.map(x => x.id).sort();
        if (!old && app === "study" && !(target && min >= target)) continue;
        // Only a fuller proof is worth a write: merge() keeps the fuller one, so devices settle.
        if (old && !(min > old.min || (min === old.min && ids.length > old.ids.length))) continue;
        out.push([h.id, day, { app, min, target: old ? old.target : target, ids }]);
      }
    }
    return out;
  }
  function applyEvidence(state, app, sessions, now = Date.now()) {
    const list = evidence(state, app, sessions, now);
    for (const [id, day, proof] of list) store.setAuto(state, id, day, proof, now);
    return list.length;
  }
  // Days that rest on an app's proof alone, which a good read no longer finds.
  function gone(state, habit, read, now = Date.now()) {
    if (!read || !read.ok || !habit.source) return [];
    const have = new Map(read.sessions.map(x => [x.id, x])), first = days.addDays(days.today(now), -KEEP_DAYS);
    return autosOf(state, habit).filter(([day, { hand, auto }]) => {
      if (day < first || auto.app !== habit.source || (hand && hand.on !== null)) return false;
      const left = auto.ids.filter(id => have.has(id)).map(id => have.get(id));
      return !left.length || left.reduce((n, x) => n + x.min, 0) < auto.min;
    }).map(([day]) => day);
  }

  /* ---------- reading ---------- */
  function cached() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; } }
  // The last read of an app, to paint before the new one arrives.
  function last(id) { const c = cached()[id]; return c && Array.isArray(c.sessions) ? { ...c, ok: !c.error } : null; }

  function readHere(id) {
    let text = null;
    try { text = localStorage.getItem(APPS[id].key); } catch (e) {}
    if (!text) return null;
    try { return parse(id, JSON.parse(text)); } catch (e) { return parse(id, null); }
  }
  // Ask for the version first, and download the sessions only when it changed.
  async function readCloud(id, client, before) {
    const { table, version, select } = APPS[id], from = supa.reader(client, table);
    const [head] = await from.get(version) || [];
    if (!head) throw Object.assign(new Error("no row"), { kind: "empty" });
    if (before && before.ok && before.version === head[version]) return before;
    const [row] = await from.get(`${version},${select}`) || [];
    return { version: head[version], ...parse(id, row) };
  }
  async function read(id) {
    const client = supa.holding(id), joined = client && client.state() !== "out", old = cached()[id] || {};
    const here = readHere(id);
    let cloud = joined ? old.cloud || null : null, error = null;
    if (joined) try { cloud = await readCloud(id, client, cloud); } catch (e) {
      if (e.kind === "empty") cloud = null;                      // this app never went to the cloud,
      if (e.kind !== "empty" || !here) error = e.kind || "busy";   // so the copy in this browser is all there is
    }
    else if (!here) error = "absent";
    if ((here && !here.ok) || (cloud && !cloud.ok)) error = "shape";
    const now = Date.now(), sessions = join(here, cloud, now);
    const out = { goodAt: error ? old.goodAt || 0 : now, error, sessions, places: [here && "this browser", cloud && !error && "cloud"].filter(Boolean) };
    try {
      const slim = cloud && { ...cloud, sessions: join(cloud, null, now) };
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ...cached(), [id]: { ...out, cloud: slim } }));
    } catch (e) {}   // a full store only costs the head start
    return { ...out, ok: !error };
  }

  window.Trak.sources = { APPS, parse, join, evidence, applyEvidence, gone, last, read };
})();
