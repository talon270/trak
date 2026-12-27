/* TRAK · APP — the Today view, reading Study and Helth, the sync line, and starting up. Setup is in setup.js.
 * · discOf    what the disc of one habit says about today; dotOf: what one of its 35 dots says
 * · Elements are made once and then patched, never rebuilt: a rebuilt disc would lose its
 *   focus and restart its motion on every tap
 * · A disc's day is patched too, so none can keep yesterday's date after 04:00
 * · The page draws what the store holds, so a tick that was not saved is never drawn as done
 * · renderLines  what needs an answer stands on top, the rest at the foot of the page
 * · read      asks both apps; prove stores what their sessions prove, before each drawing
 */
(function () {
  "use strict";
  const { days, rules, store, supa, sources, sync, calendar, theme, ui, setup } = window.Trak;
  const { $, el, button, list, plural, short, clip, say, commit } = ui;
  const APP_URL = "https://talon270.github.io/trak/";
  const APPS = Object.keys(sources.APPS), STALE_MS = 24 * 36e5;
  const WEEKS = 5, SPAN = 7 * WEEKS, MAX_COLS = 6;
  const MIN_DOT = matchMedia("(pointer: coarse)").matches ? 44 : 26;   // px, for a finger or for a mouse. 24 is the least a target may be
  const LETTERS = days.NAMES.map(n => n[0]);
  const reads = Object.fromEntries(APPS.map(id => [id, sources.last(id)]));

  let drawn = null;       // the day the page shows as today
  let back = 0;           // how many times five weeks before now the grids start
  let missing = [];       // the days the gap line names
  let pointed = null;     // the dot that the line under its grid is about
  const spot = {};        // habit id -> the day whose dot takes the Tab key

  /* ---------- one habit today ---------- */
  const sessionsOf = h => reads[h.source]?.sessions || [];
  const minutesOn = (h, day) => sessionsOf(h).filter(x => x.day === day).reduce((n, x) => n + x.min, 0);
  const clock = t => new Date(t).toTimeString().slice(0, 5);
  // "25 min in Study, 09:00": what ticked this day, so that a timer you forgot to stop shows.
  function proofOf(s, h, day) {
    const { auto } = s.ticks[h.id + "|" + day] || {};
    if (!auto) return "";
    const app = sources.APPS[auto.app].name, min = auto.min && `${auto.min} min`;
    if (sources.gone(s, h, reads[h.source]).includes(day)) return min ? `${min}, no longer in ${app}` : `No longer in ${app}`;
    const first = Math.min(...sessionsOf(h).filter(x => auto.ids.includes(x.id)).map(x => x.at));
    return (min ? `${min} in ${app}` : app) + (first < Infinity ? `, ${clock(first)}` : "");
  }
  function discOf(s, h, today) {
    const { target, due } = rules.ruleOn(h, today), state = rules.dayState(s, h, today, reads), done = state === "done";
    const proof = proofOf(s, h, today), refused = !!proof && !done, open = state === "open" && !refused, min = target ? minutesOn(h, today) : 0;
    // Before today's first good read, "0 of 25 min" would be a guess.
    const dark = open && !min && !!h.source && (reads[h.source]?.goodAt || 0) < days.begin(today), unread = dark && `${sources.APPS[h.source].name} not read today`;
    const w = due.kind === "weekly" && rules.week(s, h, today), week = w && `${w.done} of ${w.due} this week`;
    const parts = done ? [week, proof, !week && !proof && "Done"]
      : state === "paused" ? [`Paused since ${short(rules.pausedSince(h, today))}`]
      : refused ? ["Unticked by you"]
      : w ? [week, unread || (open && `${plural(w.daysLeft, "day")} left`)]
      : [unread || (!open ? "Not due today" : target ? `${min} of ${target} min` : "Not yet")];
    return { state, done, parts: parts.filter(Boolean), dark, share: open && target ? Math.min(1, min / target) : 0 };
  }
  // The longest word sets the size, so a word breaks only when it would be smaller than the line under it.
  function nameSize(name) {
    const word = Math.max(...name.split(/\s+/).map(w => [...w].length)), all = [...name].length;
    return Math.max(.084, Math.min(.142, 1.28 / word, all > 22 ? .088 : all > 12 ? .118 : 1));
  }
  const words = () => [el("b"), el("small")];
  const makeDisc = () => el("li", {}, el("button", { type: "button", className: "disc" },
    el("span", { className: "face" }, el("span", { className: "off" }, ...words()), el("span", { className: "on", ariaHidden: "true" }, ...words()))));
  function renderDiscs(s, today, all) {
    list($("#discs"), all.map(h => h.id), makeDisc).forEach((li, i) => {
      const h = all[i], b = li.firstChild, d = discOf(s, h, today), note = d.parts.join(", ");
      Object.assign(b.dataset, { habit: h.id, day: today, s: d.state });
      b.toggleAttribute("data-dark", d.dark);
      b.setAttribute("aria-pressed", d.done);
      b.setAttribute("aria-label", `${h.name} today: ${d.done && note !== "Done" ? "done, " : ""}${note}`);
      b.style.setProperty("--share", d.share);
      b.style.setProperty("--name", nameSize(h.name));
      for (const { children: [name, small] } of b.firstChild.children) {
        name.textContent = h.name;
        small.replaceChildren(...note.split(/(?<=,) /).flatMap((t, j) => [j ? " " : "", el("span", { textContent: t })]));   // a line breaks after a comma first
      }
    });
  }

  /* ---------- five weeks ---------- */
  const WORDS = { done: "done", late: "done, added later", open: "not done yet", missed: "not done", unread: "not read", paused: "paused", before: "before the start", free: "nothing due" };
  // mark: how the dot is drawn; word: what it means, for the line under the grid and read aloud.
  function dotOf(s, h, day, today) {
    if (day > today) return { mark: "future", word: "still to come" };
    const state = rules.dayState(s, h, day, reads);
    if (state === "done") return rules.isLate(s.ticks[h.id + "|" + day], day) ? { mark: "late", word: WORDS.late } : { mark: "done", word: WORDS.done };
    if (day === today && discOf(s, h, day).dark) return { mark: "unread", word: "not read yet" };
    const rest = state === "free" && rules.ruleOn(h, day).due.kind === "weekly";
    return { mark: { missed: "open", before: "free" }[state] || state, word: rest ? "rest day" : WORDS[state] };
  }
  const makeGrid = () => el("li", { className: "hist" }, el("h3"),
    el("div", { className: "axis", ariaHidden: "true" }, ...Array.from({ length: WEEKS }, () => el("span"))),
    el("div", { className: "letters", ariaHidden: "true" }, ...LETTERS.map(textContent => el("span", { textContent }))),
    el("div", { className: "dots", role: "group" }, ...Array.from({ length: SPAN }, () => el("button", { type: "button", className: "dot" }))),
    el("p", { className: "count" }, el("b"), el("span")), el("p", { className: "note" }));

  const isWeekly = h => h.rules.at(-1).due.kind === "weekly";
  // What you need to judge the number above it.
  function noteOf(s, h, c, today, span) {
    const paused = rules.pausedSince(h, today), gone = sources.gone(s, h, reads[h.source]).length;
    // The score of "4 a week" leaves out sessions. This line speaks of days, so it counts the dashed dots.
    const dark = isWeekly(h) ? span.filter(d => d >= (c.since || "") && rules.dayState(s, h, d, reads) === "unread").length : c.unread;
    const text = [!c.since ? (isWeekly(h) ? "last 5 weeks" : "last 30 days") : c.since === today ? "starts today" : "since " + short(c.since),
      paused && `paused since ${short(paused)}`, c.late && `${c.late} added later`, dark && `${plural(dark, "day")} not read`,
      gone && `${gone} no longer in ${sources.APPS[h.source].name}`].filter(Boolean).join(", ");
    return text[0].toUpperCase() + text.slice(1);
  }
  function renderGrids(s, today, all) {
    const first = days.addDays(days.weekStart(today), -7 * (WEEKS - 1) - SPAN * back), span = Array.from({ length: SPAN }, (_, i) => days.addDays(first, i)), seen = new Set();
    list($("#grids"), all.map(h => h.id), makeGrid).forEach((li, i) => {
      const h = all[i], [name, axis, , dots, count, note] = li.children, c = rules.score(s, h, reads), unit = isWeekly(h) ? "session" : "day";
      name.textContent = h.name;
      dots.setAttribute("aria-label", `${h.name}, five weeks. Arrow keys move by day and by week`);
      [...axis.children].forEach((row, w) => { row.textContent = !back && w === WEEKS - 1 ? "This week" : short(span[7 * w]); });
      if (!span.includes(spot[h.id]) || spot[h.id] > today) spot[h.id] = span.findLast(d => d <= today);
      span.forEach((day, j) => {
        const b = dots.children[j], { mark, word } = dotOf(s, h, day, today);
        Object.assign(b.dataset, { habit: h.id, day, s: mark });
        b.toggleAttribute("data-today", day === today);
        b.disabled = day > today; b.tabIndex = day === spot[h.id] ? 0 : -1;
        b.setAttribute("aria-pressed", mark === "done" || mark === "late");
        b.setAttribute("aria-label", `${days.label(day)}, ${word}`);
        seen.add(mark);
      });
      // The score is about the days up to now. Over older weeks the number counts what they show.
      count.firstChild.textContent = back ? span.filter(d => rules.isOn(s.ticks[h.id + "|" + d])).length : c.done;
      count.lastChild.textContent = back ? " done" : c.due ? ` of ${plural(c.due, unit)}` : ` ${unit}s so far`;
      li.dataset.note = back ? "In these five weeks" : noteOf(s, h, c, today, span);
      note.textContent = li.dataset.note;
    });
    $("#later").hidden = !back;
    $("#span").textContent = `${short(first)} to ${short(back ? span.at(-1) : today)}`;
    renderKey(seen);
    point(pointed);
  }
  // The line under a grid names the day you point at or stand on.
  function point(b) {
    pointed = b?.isConnected && !b.disabled ? b : null;
    const li = pointed?.closest(".hist");
    for (const x of $("#grids").children) if (x !== li) x.lastChild.textContent = x.dataset.note;
    if (!li) return;
    const s = store.current(), h = s.habits[b.dataset.habit], { day } = b.dataset;
    // rules.week goes by the rule of the Sunday. A week in which "4 a week" ended has no count of its own.
    const w = [day, days.addDays(days.weekStart(day), 6)].every(d => rules.ruleOn(h, d).due.kind === "weekly") && rules.week(s, h, day);
    li.lastChild.textContent = `${days.label(day)}: ${dotOf(s, h, day, drawn).word}${w && w.due ? `. ${w.done} of ${w.due} that week` : ""}`;
  }
  const KEY = { done: "Done", late: "Added later", open: "Not done", unread: "Not read", paused: "Paused", free: "Nothing due", future: "To come", today: "Today" };
  // Only the marks that stand on the page.
  function renderKey(seen) {
    list($("#key"), Object.keys(KEY).filter(k => ["done", "open", "today"].includes(k) || seen.has(k)), k => el("li", {},
      el("span", { className: "dot", "data-s": k === "today" ? "open" : k, ...(k === "today" && { "data-today": "" }) }), KEY[k]));
  }

  /* ---------- what needs an answer, and where the ticks came from ---------- */
  const WHY = { offline: "no network", busy: "the cloud did not answer", expired: "the sign-in has ended", shape: "its data has changed", empty: "nothing in the cloud yet" };
  const NOT_SYNCED = {
    busy: "the cloud did not answer", race: "another device kept saving", expired: "the sign-in has ended",
    cloud: "the copy in the cloud is damaged, so it was left alone", missing: "the cloud has no table for trak yet",
    full: "this browser's storage is full", damaged: "this browser cannot save", blocked: "this browser cannot save"
  };
  const when = t => days.dayOf(t) === days.today() ? clock(t) : `${days.label(days.ymd(new Date(t)))}, ${clock(t)}`;
  // Each line: { text, red: it stands on top, ended: the app whose sign-in has ended }.
  function readLine(id) {
    const r = reads[id], { name } = sources.APPS[id];
    if (!r) return { text: `${name}: reading` };
    if (!r.error) return { text: `${name} read ${when(r.goodAt)}, ${r.places.join(" and ")}` };
    const why = r.error === "absent" ? "not in this browser" + (supa.holding(id) ? ", and you are not signed in" : "") : WHY[r.error] || "the cloud refused";
    return { text: `${name} not read${r.goodAt ? " since " + when(r.goodAt) : ""}: ${why}`, ended: r.error === "expired" && id,
      red: ["shape", "expired"].includes(r.error) || (r.goodAt > 0 && Date.now() - r.goodAt > STALE_MS) };
  }
  // What trak's own cloud row has to say.
  function syncLine() {
    const s = sync.state();
    if (!s) return { text: "Your ticks: on this device only" };
    if (!s.error) return { text: s.at ? `Your ticks: synced ${when(s.at)}` : "Your ticks: syncing" };
    if (s.error === "newer") return { text: "This page is older than your data. Reload. Nothing is sent until you do", red: true };
    const waiting = s.pending ? `, ${plural(s.pending, "change")} to send` : "", stale = s.at > 0 && Date.now() - s.at > STALE_MS;
    if (s.error === "offline") return { text: `Offline. Saved on this device${waiting}`, red: stale };
    return { text: `Not synced${s.at ? " since " + when(s.at) : ""}: ${NOT_SYNCED[s.error] || "the cloud refused"}${waiting}`, ended: s.error === "expired" && "trak",
      red: stale || !["busy", "race"].includes(s.error) };
  }
  // Always there, with its age. A red one stands on top: ticks that stopped arriving must not look like days you missed.
  function renderLines(s, all) {
    const lines = [...APPS.filter(id => all.some(h => h.source === id)).map(readLine), syncLine()];
    const bars = lines.filter(x => x.red).map(x => ({ key: x.text, text: x.text, keys: x.ended ? [["Sign in again", () => { go("#/setup"); setup.signIn(x.ended); }]] : [] }));
    missing = rules.gaps(s);
    // "Wed 23, Thu 24 and Fri 25 Dec": the month once, unless it changes on the way.
    const names = missing.map((d, i) => { const next = missing[i + 1]; return next && next.slice(0, 7) === d.slice(0, 7) ? days.label(d).slice(0, -4) : days.label(d); });
    if (missing.length) bars.push({ key: "gap" + missing, text: `Nothing ticked on ${[names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" and ")}`, keys: [["Fill in", fillGap], ["Nothing to add", noneInGap]] });
    list($("#lines"), bars.map(x => x.key), key => {
      const { text, keys } = bars.find(x => x.key === key);
      return el("li", { className: "slab line" }, el("p", { textContent: text + "." }), ...keys.map(([t, fn]) => button(t, fn)));
    });
    $("#lines").hidden = !bars.length;
    list($("#status"), lines.filter(x => !x.red).map(x => x.text), textContent => el("li", { textContent }));
  }
  const dotFor = (id, day) => document.querySelector(`#grids .dot[data-habit="${CSS.escape(id)}"][data-day="${day}"]`);
  function fillGap() {
    const day = missing[0], { id } = rules.owed(store.current(), day)[0];
    back = 0; spot[id] = day; render();
    dotFor(id, day).focus({ focusVisible: true });   // after a mouse click the frame would not show, and you could not see which day is meant
  }
  function noneInGap() {
    const s = store.current(), edits = missing.flatMap(d => rules.owed(s, d).map(h => [h.id, d, false]));
    change(edits, "Marked as nothing done", () => $('#lines [data-key^="gap"] .btn')?.focus());
    if (document.activeElement === document.body) $("#discs .disc").focus({ preventScroll: true });   // the line went, and took the focus with it
  }

  /* ---------- Study and Helth ---------- */
  function prove() {
    const each = (s, fn) => APPS.map(id => reads[id] ? fn(s, id, reads[id].sessions) : 0);
    if (each(store.current(), (s, id, sessions) => sources.evidence(s, id, sessions).length).some(Boolean)) {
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

  /* ---------- drawing ---------- */
  // After midnight the day still runs, so the page says until when.
  function renderDate() {
    const today = days.today(), night = new Date().getHours() < days.DAY_START_HOUR;
    $("#date").replaceChildren(new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(days.date(today)).replace(",", ""),
      ...(night ? [el("small", { textContent: ` until ${clock(days.begin(today))}` })] : []));
  }
  // Only a tap moves anything: a new day, other weeks or an automatic tick are simply there.
  function render(moving = false) {
    document.body.classList.toggle("still", !moving);
    prove();
    const s = store.current(), today = days.today(), all = rules.active(s), n = all.length;
    drawn = today;
    renderDate();
    const left = all.filter(h => rules.dayState(s, h, today, reads) === "open").length;
    document.title = left ? `${left} left, trak` : "trak";
    $("#board").hidden = $("#key").hidden = !n;
    $("#none").hidden = n > 0 || !Object.keys(s.habits).length;   // with none at all, the first run is offered
    renderDiscs(s, today, all); renderGrids(s, today, all); renderLines(s, all);
    setup.render(s);
    fit();
    if (!moving) { void document.body.offsetWidth; document.body.classList.remove("still"); }   // settle first, then allow motion
  }
  ui.render = render;

  // As many discs in a line as keep a dot at MIN_DOT, then even lines: five that do not fit become three and two.
  function fit() {
    const page = $("#page"), all = [...$("#grids").children], n = all.length, dot = $("#grids .dot");
    if (!dot || !dot.offsetWidth) return;                 // nothing to lay out, or Setup is open
    page.style.setProperty("--around", page.offsetHeight - $("#board").offsetHeight + "px");   // the bars and the key wrap as they like
    let cols = Math.min(n, MAX_COLS);
    const set = () => { page.style.setProperty("--cols", cols); return dot.getBoundingClientRect().width; };
    while (set() < MIN_DOT && cols > 1) cols--;
    cols = Math.ceil(n / Math.ceil(n / cols)); set();
    page.toggleAttribute("data-lines", n > cols);
    all.forEach((li, i) => li.toggleAttribute("data-first", i % cols === 0));   // it carries the dates
  }
  const sizes = new ResizeObserver(fit);
  for (const q of [".top", "#lines", ".foot"]) sizes.observe($(q));

  /* ---------- changes, and taking one back ---------- */
  // edits: [habit id, day, on]. One change, one toast, one undo.
  function change(edits, text, focus) {
    let old;
    commit(s => {
      old = edits.map(([id, day]) => [id, day, (s.ticks[id + "|" + day] || {}).hand]);
      for (const [id, day, on] of edits) store.setHand(s, id, day, on);
    }, text, s => old.forEach(([id, day, hand]) => store.restore(s, id, day, hand)), focus);
  }
  // The page can stay open past 04:00, and a laptop that slept runs its timers late. True = the page had to be redrawn.
  function turn() {
    if (days.today() === drawn) return false;
    render(); read();
    return true;
  }
  function tap(b) {
    const onToday = b.matches(".disc"), on = b.getAttribute("aria-pressed") !== "true", { habit: id, day: written } = b.dataset;
    const turned = turn();
    // A disc means today, whatever day it was drawn on. If it showed yesterday's tick, the redraw is the answer.
    if (turned && onToday && (!on || !b.isConnected)) return;
    const s = store.current(), { name } = s.habits[id], day = onToday ? drawn : written;
    const late = on && day < drawn && !s.ticks[id + "|" + day]?.auto;   // as rules.isLate: a day an app has proved is never late
    if (!onToday) pointed = dotFor(id, day);
    change([[id, day, on]], `${clip(name)} ${on ? "ticked" : "unticked"} for ${days.label(day)}${late ? ", added later" : ""}`, () => b.focus());
  }

  /* ---------- the two views, and starting up ---------- */
  function show() {
    const setup = location.hash === "#/setup", moved = $("#setup").hidden === setup;
    $("#setup").hidden = !setup; $("#today-view").hidden = setup;
    for (const a of document.querySelectorAll("nav a"))
      a.hash === (setup ? "#/setup" : "#/today") ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    if (moved) { scrollTo(0, 0); fit(); }
  }
  function go(view) { location.hash = view; show(); }
  function showTheme() {
    for (const b of document.querySelectorAll("[data-theme-choice]"))
      b.setAttribute("aria-pressed", String(b.dataset.themeChoice === theme.get()));
  }
  function showRing() {
    const time = $("#ring-time").value;
    if (time) $("#ring-google").href = calendar.googleLink({ time, url: APP_URL });
  }

  document.addEventListener("click", e => {
    const mark = e.target.closest(".disc, #grids .dot"), choice = e.target.closest("[data-theme-choice]");
    if (mark) tap(mark);
    if (choice) { theme.set(choice.dataset.themeChoice); showTheme(); }
  });
  const grids = $("#grids"), STEP = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  grids.addEventListener("pointerover", e => point(e.target.closest(".dot:enabled")));
  grids.addEventListener("pointerleave", () => point(grids.querySelector(".dot:focus-visible")));
  grids.addEventListener("focusout", () => point(null));
  // One Tab stop for each grid, on the day you were last at.
  grids.addEventListener("focusin", e => {
    const { habit, day } = e.target.dataset;
    if (!day) return;
    spot[habit] = day;
    for (const b of e.target.parentElement.children) b.tabIndex = b === e.target ? 0 : -1;
    point(e.target);
  });
  grids.addEventListener("keydown", e => {
    if (!STEP[e.key] || !e.target.matches(".dot")) return;
    e.preventDefault();
    const all = [...e.target.parentElement.children], next = all[all.indexOf(e.target) + STEP[e.key]];
    if (next && !next.disabled) next.focus();
  });
  $("#earlier").addEventListener("click", () => { back++; render(); });
  $("#later").addEventListener("click", () => { back--; render(); if (!back) $("#earlier").focus(); });
  $("#first").addEventListener("click", () => {
    go("#/setup");
    const open = $("#new [name=name]");   // a second press of Add would close the form, with what you typed in it
    open ? open.focus() : $("#add").click();
  });
  $("#ring-time").addEventListener("input", showRing);
  $("#ring-file").addEventListener("click", () => {
    const time = $("#ring-time").value;
    if (time) ui.saveFile("trak-reminder.ics", "text/calendar;charset=utf-8", calendar.file({ time, url: APP_URL }));
  });

  setInterval(() => turn() || renderDate(), 15000);
  const returned = () => { if (document.visibilityState === "visible") { turn(); read(); sync.run(); } };
  addEventListener("focus", returned);
  document.addEventListener("visibilitychange", returned);
  addEventListener("online", returned);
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
