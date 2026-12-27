/* TRAK · APP — the Today view, the week board, reading Study and Helth, the sync line, and starting up. Setup is in setup.js.
 * · Elements are made once and then patched, never rebuilt: a rebuilt slot would lose its
 *   focus and restart its motion on every tap
 * · A slot's day is patched too, so no slot can keep yesterday's date after 04:00
 * · The page draws what the store holds, so a tick that was not saved is never drawn as done
 * · read      asks both apps; prove stores what their sessions prove, before each drawing
 */
(function () {
  "use strict";
  const { days, rules, store, supa, sources, sync, calendar, theme, ui, setup } = window.Trak;
  const { $, el, list, tapes, plural, short, clip, say, commit } = ui;
  const APP_URL = "https://talon270.github.io/trak/";
  const APPS = Object.keys(sources.APPS), STALE_MS = 24 * 36e5;
  const reads = Object.fromEntries(APPS.map(id => [id, sources.last(id)]));

  const makeSlot = () => el("button", { type: "button", className: "slot" },
    el("span", { className: "part" }), el("span", { className: "face" }), el("span", { className: "face hang", ariaHidden: "true" }));
  // front: the lines on the outline; back: the lines on the tool that hangs over it.
  function patchSlot(b, { habit, day, state, front, back, share = 0, name, frozen }) {
    Object.assign(b.dataset, { habit: habit.id, day, state });
    b.disabled = !!frozen;
    b.setAttribute("aria-pressed", String(state === "done"));
    b.setAttribute("aria-label", `${habit.name}, ${name}`);
    if (share > 0 && state !== "done") { b.dataset.part = ""; b.style.setProperty("--share", Math.min(1, share)); }
    else delete b.dataset.part;
    const [, face, hang] = b.children;
    for (const [box, lines] of [[face, front], [hang, back]])
      box.replaceChildren(...lines.map((t, i) => el(i ? "small" : "b", { textContent: t })));
  }

  const WORDS = { done: "done", open: "not done", missed: "not done", free: "nothing due", unread: "not read", paused: "paused", before: "before the start" };
  const sessionsOf = h => reads[h.source]?.sessions || [];
  const minutesOn = (h, day) => sessionsOf(h).filter(x => x.day === day).reduce((n, x) => n + x.min, 0);
  const clock = t => new Date(t).toTimeString().slice(0, 5);
  // "25 min · Study · 09:00": what ticked this day, so that a timer you forgot to stop shows.
  function proofOf(s, h, day) {
    const { auto } = s.ticks[h.id + "|" + day] || {};
    if (!auto) return "";
    const app = sources.APPS[auto.app].name, first = Math.min(...sessionsOf(h).filter(x => auto.ids.includes(x.id)).map(x => x.at));
    const end = sources.gone(s, h, reads[h.source]).includes(day) ? "no longer in " + app : first < Infinity && clock(first);
    return [auto.min && auto.min + " min", app, end].filter(Boolean).join(" · ");
  }
  const isWeekly = h => h.rules.at(-1).due.kind === "weekly";

  // The main number first, then everything you need to judge it.
  function countTapes(s, h, monday) {
    const c = rules.score(s, h, reads), out = [], here = monday === days.weekStart(days.today());
    if (c.due) out.push(`${c.done} of ${c.due}`);
    if (isWeekly(h)) { const w = rules.week(s, h, monday); if (w.due) out.push(`${w.done} of ${w.due} ${here ? "this" : "that"} week`); }
    const since = rules.pausedSince(h, days.today());
    if (since) out.push(`paused since ${short(since)}`);
    if (c.late) out.push(`${c.late} added later`);
    if (c.unread) out.push(`${plural(c.unread, "day")} not read`);
    const gone = sources.gone(s, h, reads[h.source]).length;
    if (gone) out.push(`${gone} no longer in ${sources.APPS[h.source].name}`);
    out.push(!c.since ? (isWeekly(h) ? "last 4 weeks" : "last 30 days") : c.since === days.today() ? "starts today" : "since " + short(c.since));
    return out;
  }

  let drawn = null;       // the day the page shows as today
  let shown = null;       // the Monday of an earlier week, or null for this week
  let missing = [];       // the days the gap line names

  // Only a tap moves anything: a new day, another week or an automatic tick is simply there.
  function render(moving = false) {
    document.body.classList.toggle("still", !moving);
    prove();
    const s = store.current(), today = days.today(), habits = rules.active(s);
    drawn = today;
    if (shown && shown >= days.weekStart(today)) shown = null;
    $("#date").textContent = days.label(today);
    setup.render(s);
    for (const box of document.querySelectorAll("#today-view > section")) box.hidden = !habits.length;
    $("#none").hidden = habits.length > 0 || !Object.keys(s.habits).length;
    renderToday(s, today, habits);
    renderWeek(s, today, habits);
    renderGap(s);
    renderReads(habits);
    if (!moving) { void document.body.offsetWidth; document.body.classList.remove("still"); }   // settle first, then allow motion
  }

  ui.render = render;

  function renderToday(s, today, habits) {
    const due = habits.filter(h => rules.isDue(s, h, today));
    $("#rest").hidden = due.length > 0;
    list($("#today"), due.map(h => h.id), () => el("li", {}, makeSlot())).forEach((li, i) => {
      const h = due[i], { target } = rules.ruleOn(h, today), state = rules.dayState(s, h, today, reads);
      const min = target ? minutesOn(h, today) : 0, proof = proofOf(s, h, today), refused = !!proof && state !== "done", w = isWeekly(h) && rules.week(s, h, today);
      // Before today's first good read, "0 of 25 min" would be a guess.
      const dark = h.source && (reads[h.source]?.goodAt || 0) < days.begin(today) ? `${sources.APPS[h.source].name} not read today` : "";
      const part = w ? `${w.done} of ${w.due} this week` : target ? (!min && dark) || `${min} of ${target} min` : "";
      patchSlot(li.firstChild, {
        habit: h, day: today, state, share: target && !refused ? min / target : 0,
        front: [h.name, refused ? "Unticked by you" : w ? `${part}, ${dark || plural(w.daysLeft, "day") + " left"}` : part || "Tap when done"],
        back: [h.name, ...(w ? [`Done, ${part}`] : proof ? [] : ["Done"]), ...(proof ? [proof] : [])],
        name: [WORDS[state], part, refused ? "unticked by you" : proof].filter(Boolean).join(", ")
      });
    });
    const met = habits.filter(h => isWeekly(h) && !due.includes(h) && rules.dayState(s, h, today, reads) !== "paused");
    $("#met-box").hidden = !met.length;
    tapes($("#met"), met.map(h => { const w = rules.week(s, h, today); return `${h.name}: ${w.done} of ${w.due}`; }));
  }

  function renderWeek(s, today, habits) {
    const monday = shown || days.weekStart(today), week = Array.from({ length: 7 }, (_, i) => days.addDays(monday, i));
    $("#h-week").textContent = shown ? "Week of " + days.label(monday) : "This week";
    $("#week-later").hidden = $("#week-now").hidden = !shown;
    const [, ...rows] = list($("#week"), ["head", ...habits.map(h => h.id)], key => key === "head"
      ? el("li", { className: "row names", ariaHidden: "true" },   // each slot says its day aloud itself
        el("div", { className: "days" }, ...days.NAMES.map(n => el("span", { textContent: n }))))
      : el("li", { className: "row" }, el("span", { className: "name plate" }),
        el("div", { className: "days" }, ...week.map(makeSlot)), el("ul", { className: "score tapes" })));
    rows.forEach((row, i) => {
      const h = habits[i], [name, slots, score] = row.children;
      name.textContent = h.name;
      week.forEach((day, j) => {
        const state = rules.dayState(s, h, day, reads), late = rules.isLate(s.ticks[h.id + "|" + day], day), n = String(days.date(day).getDate());
        patchSlot(slots.children[j], {
          habit: h, day, state, frozen: day > today,
          front: [state === "unread" ? n + "?" : n], back: late ? [n, "added later"] : [n],
          name: `${days.label(day)}, ${WORDS[state]}${late ? ", added later" : ""}`
        });
      });
      tapes(score, countTapes(s, h, monday));
    });
  }

  /* ---------- Study and Helth ---------- */
  const WHY = { offline: "no network", busy: "the cloud did not answer", expired: "sign in again in Setup", shape: "its data has changed", empty: "nothing in the cloud yet" };
  const when = t => days.dayOf(t) === days.today() ? clock(t) : `${days.label(days.ymd(new Date(t)))}, ${clock(t)}`;
  const NOT_SYNCED = {
    busy: "the cloud did not answer", race: "another device kept saving", expired: "sign in again",
    cloud: "the copy in the cloud is damaged, so it was left alone", missing: "the cloud has no table for trak yet",
    full: "this browser's storage is full", damaged: "this browser cannot save", blocked: "this browser cannot save"
  };
  const AGAIN = "Sign in again";   // drawn as a button to Setup, not as text
  // What trak's own cloud row has to say: [text, red].
  function syncLines() {
    const s = sync.state();
    if (!s) return [["Your ticks: on this device only"]];
    if (!s.error) return [[s.at ? `Your ticks: synced ${when(s.at)}` : "Your ticks: syncing"]];
    if (s.error === "newer") return [["This page is older than your data. Reload. Nothing is sent until you do", true]];
    const waiting = s.pending ? `, ${plural(s.pending, "change")} to send` : "", stale = s.at > 0 && Date.now() - s.at > STALE_MS;
    if (s.error === "offline") return [[`Offline. Saved on this device${waiting}`, stale]];
    const line = [`Not synced${s.at ? " since " + when(s.at) : ""}: ${NOT_SYNCED[s.error] || "the cloud refused"}${waiting}`, stale || !["busy", "race"].includes(s.error)];
    return s.error === "expired" ? [line, [AGAIN, true]] : [line];
  }
  // Always there, with its age. A red one stands above the tiles: ticks that stopped arriving must not look like days you missed.
  function renderReads(habits) {
    const lines = APPS.filter(id => habits.some(h => h.source === id)).map(id => {
      const r = reads[id], { name } = sources.APPS[id];
      if (!r) return [`${name}: reading`];
      if (!r.error) return [`${name} read ${when(r.goodAt)}, ${r.places.join(" and ")}`];
      const why = r.error === "absent" ? "not in this browser" + (supa.holding(id) ? ", and you are not signed in" : "") : WHY[r.error] || "the cloud refused";
      const red = ["shape", "expired"].includes(r.error) || (r.goodAt > 0 && Date.now() - r.goodAt > STALE_MS);
      return [`${name} not read${r.goodAt ? " since " + when(r.goodAt) : ""}: ${why}`, red];
    });
    lines.push(...syncLines());
    for (const [box, className, red] of [["#unread", "tag", true], ["#reads", "tape", false]]) {
      const texts = lines.filter(x => !!x[1] === red).map(x => x[0]);
      list($(box), texts, textContent => textContent === AGAIN
        ? el("li", {}, el("a", { className: "tool", href: "#/setup", textContent }))
        : el("li", { className, textContent }));
      $(box).hidden = !texts.length;
    }
  }
  function prove() {
    const each = (s, fn) => APPS.map(id => reads[id] ? fn(s, id, reads[id].sessions) : 0);
    if (each(store.current(), (s, id, list) => sources.evidence(s, id, list).length).some(Boolean)) {
      say(store.write(s => { each(s, sources.applyEvidence); }));
      sync.soon();
    }
  }
  let reading = null, again = false;
  // now: something changed, so a read that is already running is too old. Otherwise one at a time is enough.
  function read(now = false) {
    again ||= now;
    return reading ||= (async () => {
      do {
        again = false;
        await Promise.all(APPS.map(async id => { reads[id] = await sources.read(id); }));
        render();
      } while (again);
    })().finally(() => { reading = null; });
  }
  ui.read = read;

  function renderGap(s) {
    missing = rules.gaps(s);
    $("#gap").hidden = !missing.length;
    // "Wed 23, Thu 24 and Fri 25 Dec": the month once, unless it changes on the way.
    const names = missing.map((d, i) => { const next = missing[i + 1]; return next && next.slice(0, 7) === d.slice(0, 7) ? days.label(d).slice(0, -4) : days.label(d); });
    $("#gap .plate").textContent = "Nothing ticked on " + [names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" and ");
  }

  /* ---------- changes, and taking one back ---------- */
  // edits: [habit id, day, on]. One change, one toast, one undo.
  function change(edits, text) {
    let old;
    commit(s => {
      old = edits.map(([id, day]) => [id, day, (s.ticks[id + "|" + day] || {}).hand]);
      for (const [id, day, on] of edits) store.setHand(s, id, day, on);
    }, text, s => old.forEach(([id, day, hand]) => store.restore(s, id, day, hand)), () => focusSlot(edits[0][0], edits[0][1]));
  }
  const focusSlot = (id, day) => [...document.querySelectorAll("#today-view .slot")].find(b => b.dataset.habit === id && b.dataset.day === day)?.focus();

  // The page can stay open past 04:00, and a laptop that slept runs its timers late. True = the page had to be redrawn.
  function turn() {
    if (days.today() === drawn) return false;
    render(); read();
    return true;
  }
  function tap(b) {
    const onToday = !!b.closest("#today"), on = b.getAttribute("aria-pressed") !== "true", written = b.dataset.day;
    const turned = turn();
    // A Today tile means today, whatever day it was drawn on. If it showed yesterday's tick, the redraw is the answer.
    if (turned && onToday && (!on || !b.isConnected)) return;
    const habit = store.current().habits[b.dataset.habit], day = onToday ? drawn : written;
    change([[habit.id, day, on]], `${clip(habit.name)} ${on ? "ticked" : "unticked"} for ${days.label(day)}${on && day < drawn ? ", added later" : ""}`);
  }

  function goWeek(n) { shown = days.addDays(shown || days.weekStart(drawn), 7 * n); render(); if (!shown) $("#week-earlier").focus(); }
  function fillGap() {
    const day = missing[0], habit = rules.owed(store.current(), day)[0];
    shown = days.weekStart(day); render(); focusSlot(habit.id, day);
  }
  function noneInGap() {
    const s = store.current();
    change(missing.flatMap(d => rules.owed(s, d).map(h => [h.id, d, false])), "Marked as nothing done");
  }

  function show() {
    const setup = location.hash === "#/setup";
    $("#setup").hidden = !setup; $("#today-view").hidden = setup;
    for (const a of document.querySelectorAll("nav a"))
      a.hash === (setup ? "#/setup" : "#/today") ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  }
  function showTheme() {
    for (const b of document.querySelectorAll("[data-theme-choice]"))
      b.setAttribute("aria-pressed", String(b.dataset.themeChoice === theme.get()));
  }
  function showRing() {
    const time = $("#ring-time").value;
    if (time) $("#ring-google").href = calendar.googleLink({ time, url: APP_URL });
  }

  const onClick = { "#week-earlier": () => goWeek(-1), "#week-later": () => goWeek(1), "#week-now": () => goWeek(520), "#gap-fill": fillGap, "#gap-none": noneInGap };
  for (const [id, fn] of Object.entries(onClick)) $(id).addEventListener("click", fn);
  setInterval(turn, 15000);
  const back = () => { if (document.visibilityState === "visible") { turn(); read(); sync.run(); } };
  addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
  addEventListener("online", back);

  document.addEventListener("click", e => {
    const slot = e.target.closest(".slot");
    if (slot) return tap(slot);
    const choice = e.target.closest("[data-theme-choice]");
    if (choice) { theme.set(choice.dataset.themeChoice); showTheme(); }
  });
  $("#ring-time").addEventListener("input", showRing);
  $("#ring-file").addEventListener("click", () => {
    const time = $("#ring-time").value;
    if (time) ui.saveFile("trak-reminder.ics", "text/calendar;charset=utf-8", calendar.file({ time, url: APP_URL }));
  });
  addEventListener("hashchange", show);
  addEventListener("storage", e => {
    if (e.key === store.KEY) { store.absorb(); say(); render(); }
    else if (APPS.some(id => sources.APPS[id].key === e.key)) read(true);
    else if (e.key?.startsWith("trak.auth.")) { read(true); sync.run(); }
  });

  sync.onChange = () => render();
  // The first sync starts before the first drawing, so that an empty page knows your habits may be on the way.
  show(); showTheme(); showRing(); say(); sync.run(); render(); read();

  // From disk there is no worker and no manifest: browsers refuse both on file://.
  if (location.protocol !== "file:" && "serviceWorker" in navigator) {
    document.head.append(el("link", { rel: "manifest", href: "manifest.webmanifest" }));
    navigator.serviceWorker.register("sw.js");
  }
})();
