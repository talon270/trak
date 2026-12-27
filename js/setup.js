/* TRAK · SETUP — the habits you keep, and the four offered on the first run.
 * · draw        a habit is its week: a black disc for each day it asks for, or "4 a week" in words
 * · form        one form for a new habit, an edit and an offer
 * · renderOffer first run only: four habits to take or leave, each editable and with its reason. Hidden while yours are on the way
 * · render      your habits, their load, and the removed ones
 * · renderCloud one sign-in for each Supabase project; signIn leads to the one that holds an app
 * · renderCopies backup, table, a damaged copy, and whether the browser keeps the data
 */
(function () {
  "use strict";
  const { days, rules, store, habits, copies, supa, sources, sync, config, ui } = window.Trak;
  const { $, el, button, list, short, clip } = ui;
  const STUDY_TARGET = 25;   // one Pomodoro; you picked it on 2026-12-26
  const DAILY = { kind: "daily" };
  const LETTERS = days.NAMES.map(n => n[0]), WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  /* ---------- a habit as its week ---------- */
  // The weekdays a habit asks for. "4 a week" has no days of its own.
  const asked = due => due.kind === "daily" ? [1, 2, 3, 4, 5, 6, 7] : due.days || [];
  const makeWeek = (tag, props) => el("div", { className: "week" }, ...LETTERS.map(t => el(tag, { className: "dot day", "data-letter": t, ...props })));
  const makeHabit = (...ends) => el("li", { className: "habit" },
    el("div", { className: "when" }, makeWeek("span", { ariaHidden: "true" }), el("p", { className: "times" })), el("div", {}, el("h3"), el("p")), ...ends);
  function draw(li, { name, source, due, target }, more) {
    const [{ children: [week, times] }, about] = li.children, weekly = due.kind === "weekly";
    [...week.children].forEach((x, i) => { x.dataset.s = asked(due).includes(i + 1) ? "on" : "no"; });
    week.hidden = weekly; times.hidden = !weekly; times.textContent = weekly ? `${due.n} a week` : "";
    about.firstChild.textContent = name;
    about.lastChild.textContent = [`${weekly ? "On any days" : habits.often(due)}, ${habits.ticker(source, target)}`, more].filter(Boolean).join(". ");
  }

  /* ---------- the form ---------- */
  const field = (text, ...kids) => el("div", { className: "field" }, el("span", { textContent: text }), ...kids);
  const label = (text, input) => el("label", { className: "field" }, el("span", { textContent: text }), input);
  const line = (...kids) => el("div", { className: "line" }, ...kids);

  // now: { name, source, due, target, running }. save(next) stores it; close() removes the form; more: other buttons, under a line.
  function form(now, save, close, more) {
    let { due, source } = now;
    const name = el("input", { type: "text", name: "name", value: now.name, required: true, pattern: ".*\\S.*", title: "Give it a name", autocomplete: "off" });
    const minutes = el("input", { type: "number", min: 1, max: 1440, value: now.target || STUDY_TARGET, required: true, ariaLabel: "Minutes" });
    const fixed = button("On set days", () => { if (due.kind === "weekly") due = DAILY; show(); }), any = button("On any days", () => { if (due.kind !== "weekly") due = { kind: "weekly", n: 4 }; show(); });
    const week = makeWeek("button", { type: "button" }), said = el("p", { role: "status" }), warn = el("p", { className: "warn", role: "alert", hidden: true });
    const by = [[null, "You"], ...Object.entries(habits.SOURCES)].map(([id, text]) => [id, button(text, () => { source = id; show(); })]);
    const target = line("after", minutes, "minutes");
    [...week.children].forEach((b, i) => b.addEventListener("click", () => {
      if (due.kind === "weekly") due = { kind: "weekly", n: i + 1 };
      else {
        const old = asked(due), picked = old.includes(i + 1) ? old.filter(d => d !== i + 1) : [...old, i + 1].sort();
        due = picked.length === 7 ? DAILY : { kind: "days", days: picked };
      }
      show();
    }));
    function show(problem = "") {
      const weekly = due.kind === "weekly";
      fixed.setAttribute("aria-pressed", !weekly); any.setAttribute("aria-pressed", weekly);
      [...week.children].forEach((b, i) => {
        b.dataset.letter = weekly ? i + 1 : LETTERS[i];
        b.setAttribute("aria-pressed", weekly ? due.n === i + 1 : asked(due).includes(i + 1));
        b.setAttribute("aria-label", weekly ? `${i + 1} a week` : WEEKDAYS[i]);
      });
      said.textContent = habits.often(due) || "No days yet";
      for (const [id, b] of by) b.setAttribute("aria-pressed", id === source);
      target.hidden = minutes.disabled = source !== "study";   // disabled as well: a hidden empty number would block Save without a word
      warn.textContent = problem || (now.running && !rules.sameDue(now.due, due) ? "The count starts again today. Your earlier ticks stay." : "");
      warn.hidden = !warn.textContent;
    }
    const f = el("form", { className: "form" }, label("Name", name), field("How often", line(fixed, any), week, said), field("Ticked by", line(...by.map(([, b]) => b)), target),
      warn, line(button("Save", null, { type: "submit" }), button("Cancel", close)), ...(more.length ? [el("div", { className: "line after" }, ...more)] : []));
    f.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); close(); } });
    f.addEventListener("submit", e => {
      e.preventDefault();
      if (due.kind === "days" && !due.days.length) return show("Pick at least one day.");
      save({ name: name.value, source, due, target: source === "study" ? +minutes.value : null });
    });
    show();
    return f;
  }
  // Open the form in this box, or close it. The focus goes to the name, and back to the button afterwards.
  function openForm(box, opener, now, save, more = () => []) {
    const close = () => { box.replaceChildren(); opener.setAttribute("aria-expanded", "false"); opener.focus(); };
    if (box.firstChild) return close();
    box.append(form(now, next => { save(next); close(); }, close, more(close)));
    opener.setAttribute("aria-expanded", "true");
    box.querySelector("[name=name]").focus();
  }

  /* ---------- the first run ---------- */
  // Their ids are fixed, so starting on two devices before signing in still gives one of each.
  const offers = [
    { id: "reading", name: "Reading", source: null, due: DAILY, target: null, why: "You named it first." },
    { id: "cat", name: "CAT prep", source: null, due: DAILY, target: null, why: "The CAT site keeps no copy that this page can read." },
    { id: "study", name: "Studying", source: "study", due: DAILY, target: STUDY_TARGET, why: "The minutes come from the app itself." },
    { id: "workout", name: "Workout", source: "helth", due: { kind: "weekly", n: 4 }, target: null, why: "A workout you move to another day still counts." }
  ].map(o => ({ ...o, on: true }));

  function renderOffer(s) {
    const first = !Object.keys(s.habits).length;
    $("#offer").hidden = !first || sync.waiting();
    if (!first) return $("#offers").replaceChildren();
    list($("#offers"), offers.map(o => o.id), id => {
      const o = offers.find(x => x.id === id), box = el("div", { className: "box" }), again = () => renderOffer(store.current());
      const take = button("Include", () => { o.on = !o.on; again(); });
      const edit = button("Edit", () => openForm(box, edit, o, next => { Object.assign(o, next, { name: next.name.trim(), why: "" }); again(); }), { "aria-expanded": "false" });   // the reason was for the habit as offered
      return makeHabit(line(take, edit), box);
    }).forEach((li, i) => {
      const o = offers[i], [take, edit] = li.children[2].children;
      draw(li, o, o.why);
      li.toggleAttribute("data-out", !o.on);
      take.setAttribute("aria-pressed", o.on); take.setAttribute("aria-label", `Include ${o.name}`); edit.setAttribute("aria-label", `Edit ${o.name}`);
    });
    const n = offers.filter(o => o.on).length;
    $("#start").disabled = !n;
    $("#start").textContent = n ? `Start with ${n === 1 ? "this one" : "these " + n}` : "Include at least one";
  }
  // The stamp 1: a starting habit is a default. If another device has these already, yours win when it syncs.
  $("#start").addEventListener("click", () => {
    if (!ui.commit(s => offers.filter(o => o.on).forEach((o, i) => store.setHabit(s, habits.create(o, days.today(), i), 1)))) return;
    scrollTo(0, 0); $("#discs .disc").focus({ preventScroll: true });
  });

  /* ---------- your habits ---------- */
  const editOf = id => [...$("#habits").children].find(li => li.dataset.key === id)?.querySelector(".btn");   // a row's first button is Edit

  // One edit to one habit, undone as a whole. make(habit, today) returns the new one.
  function change(id, make, text, focus = () => editOf(id)?.focus()) {
    let old;
    ui.commit(s => { old = s.habits[id]; store.setHabit(s, make(old, days.today())); }, text, s => store.setHabit(s, old), focus);
  }
  function makeRow(id) {
    const box = el("div", { className: "box" });
    const edit = button("Edit", () => {
      const h = store.current().habits[id], { due, target } = h.rules.at(-1), paused = rules.pausedSince(h, days.today());
      const move = step => () => {
        ui.commit(s => habits.move(rules.active(s), id, step).forEach(x => store.setHabit(s, x)));
        const [here, other] = step < 0 ? [up, down] : [down, up];   // a row that moves loses the focus
        (here.disabled ? other : here).focus();
      };
      const up = button("Move up", move(-1), { "data-step": -1 }), down = button("Move down", move(1), { "data-step": 1 });
      openForm(box, edit, { name: h.name, source: h.source, due, target, running: h.rules[0].from < days.today() },
        next => change(id, (now, day) => habits.edit(now, day, next), `${clip(next.name.trim())} saved`),
        close => [up, down,
          button(paused ? "Resume" : "Pause", () => { close(); change(id, paused ? habits.resume : habits.pause, `${clip(h.name)} ${paused ? "is due again" : "paused. Its days are not counted until you resume"}`); }),
          button("Remove", () => { change(id, habits.remove, `${clip(h.name)} removed. Its ticks are kept`); $("#add").focus(); })]);
      render(store.current());   // which of the two can move
    }, { "aria-expanded": "false" });
    return makeHabit(edit, box);
  }

  function render(s) {
    renderOffer(s);
    renderCloud();
    renderCopies(s);
    const active = rules.active(s), today = days.today();
    list($("#habits"), active.map(h => h.id), makeRow).forEach((li, i) => {
      const h = active[i], since = rules.pausedSince(h, today);
      draw(li, { ...h, ...h.rules.at(-1) }, since && `Paused since ${short(since)}`);
      li.children[2].setAttribute("aria-label", `Edit ${h.name}`);
      for (const b of li.querySelectorAll("[data-step]")) b.disabled = i === (b.dataset.step < 0 ? 0 : active.length - 1);
    });
    $("#load").textContent = active.length ? habits.load(s) : "No habits yet";
    const removed = Object.values(s.habits).filter(h => h.removed).sort((a, b) => a.removed < b.removed ? 1 : -1);
    $("#removed-box").hidden = !removed.length;
    list($("#removed"), removed.map(h => h.id), id => el("li", {}, el("span"),
      button("Bring back", () => { change(id, habits.bringBack, `${clip(store.current().habits[id].name)} is back`); editOf(id)?.focus(); })))
      .forEach((li, i) => { li.firstChild.textContent = `${removed[i].name}, removed ${short(removed[i].removed)}`; });
  }

  /* ---------- the cloud ---------- */
  const REFUSED = { password: "The email and the password do not match.", offline: "No answer from the cloud. Check the network.", busy: "The cloud is busy. Try again in a minute." };
  function makeAccount(p) {
    const c = supa.holding(p.holds[0]), warn = el("p", { className: "warn", role: "alert", hidden: true });
    const say = text => { warn.textContent = text; warn.hidden = !text; };
    const input = (type, autocomplete) => el("input", { type, required: true, autocomplete });
    const email = input("email", "username"), password = input("password", "current-password");
    const send = button("Sign in", null, { type: "submit" });
    const f = el("form", { className: "form" }, label("Email", email), label("Password", password), warn, line(send));
    // The button you pressed goes away, and the focus with it. The next one takes it, unless you have moved on meanwhile.
    const next = to => { if (li.contains(document.activeElement) || document.activeElement === document.body) to.focus(); };
    f.addEventListener("submit", async e => {
      e.preventDefault();
      say(""); send.disabled = true;
      try { await c.signIn(email.value.trim(), password.value); password.value = ""; }
      catch (err) { say(REFUSED[err.kind] || "The cloud refused the request."); }
      send.disabled = false;
      renderCloud();
      if (c.state() === "in") { ui.read(true); sync.run(); ui.render(); next(out); }
      else next(password);
    });
    // The read that follows drops the copy of the cloud that was kept here.
    const out = button("Sign out", async () => { await c.signOut(); renderCloud(); ui.read(true); sync.run(); ui.render(); next(send); });
    const li = el("li", {}, el("p"), f, line(out));
    return li;
  }
  function renderCloud() {
    $("#cloud-none").hidden = config.projects.length > 0;
    list($("#cloud"), config.projects.map(p => p.name), name => makeAccount(config.projects.find(p => p.name === name))).forEach((li, i) => {
      const p = config.projects[i], c = supa.holding(p.holds[0]), state = c.state(), [text, f, out] = li.children;
      const apps = p.holds.filter(id => sources.APPS[id]).map(id => sources.APPS[id].name).join(" and "), syncs = p.holds.includes("trak");
      const jobs = [syncs && "keep your ticks in step", apps && `read ${apps} from your other devices`].filter(Boolean).join(" and ");
      text.textContent = state === "in" ? [`Signed in as ${c.email()}.`, syncs && "Your ticks stay in step.", apps && `Reads ${apps}, and never changes them.`].filter(Boolean).join(" ")
        : state === "expired" ? `The sign-in has ended. Sign in again to ${jobs}.` : `Sign in to ${jobs}.`;
      if (state === "expired" && !f.elements[0].value) f.elements[0].value = c.email();
      f.hidden = state === "in"; out.hidden = state !== "in";
    });
  }
  // The form of the project that holds this app, at the first field that is still empty.
  function signIn(app) {
    const li = [...$("#cloud").children].find(x => x.dataset.key === supa.holding(app).name), [email, password] = li.querySelectorAll("input");
    (email.value ? password : email).focus();
  }

  /* ---------- copies ---------- */
  const BACKUP_KEY = "trak.backup.at";   // this device only: when a backup was last made here
  const MAX_BYTES = 2e7;                 // five years of ticks are 0.6 MB
  const BAD = {
    unreadable: "This file is cut off or is not a backup. Nothing was loaded.",
    other: "This is not a trak backup. Nothing was loaded.",
    newer: "This backup is from a newer trak. Reload the page, then load it again.",
    damaged: "This backup is damaged. Nothing was loaded."
  };
  let found = null;                      // the file you picked: { made, doc } or { error }
  const amount = n => [n.habits && ui.plural(n.habits, "habit"), n.ticks && ui.plural(n.ticks, "tick")].filter(Boolean).join(" and ");
  const dayOfTime = t => days.label(days.dayOf(t));

  function renderCopies(s) {
    const none = !Object.keys(s.habits).length;
    let made = 0;
    try { made = Number(localStorage.getItem(BACKUP_KEY)); } catch (e) {}
    $("#save-backup").disabled = $("#save-table").disabled = none;
    $("#backed-up").textContent = !made ? "No backup made on this device yet." : `Last backup made here: ${days.dayOf(made) === days.today() ? "today" : dayOfTime(made)}.`;
    $("#found").hidden = !found;
    if (found) {
      const add = found.doc ? amount(copies.news(s, found.doc)) : "";
      $("#found p").textContent = found.error ? BAD[found.error] : `${found.made ? `This backup is from ${dayOfTime(found.made)}. ` : ""}${add ? `It adds or changes ${add}. Where both have an answer, the newer one stays.` : "Nothing new: this page has all of it, or a newer answer."}`;
      $("#found-add").hidden = !add;
    }
    list($("#damaged"), store.damaged(), key => {
      const time = Number(key.split("-").at(-1)), text = localStorage.getItem(key);
      return el("li", { className: "line" }, el("p", { textContent: `Damaged data from ${dayOfTime(time)}` }),
        button("Save the damaged copy", () => ui.saveFile(`trak-damaged-${days.today()}.txt`, "text/plain", text)),
        button("Remove the damaged copy", () => {
          ui.commit(() => localStorage.removeItem(key), "Damaged copy removed", () => localStorage.setItem(key, text), () => $("#damaged .btn")?.focus());
          $("#load-file").focus();
        }));
    });
  }
  $("#save-backup").addEventListener("click", () => {
    ui.saveFile(`trak-backup-${days.today()}.json`, "application/json", copies.backup(store.current()));
    try { localStorage.setItem(BACKUP_KEY, Date.now()); } catch (e) {}
    renderCopies(store.current());
  });
  $("#save-table").addEventListener("click", () => ui.saveFile(`trak-ticks-${days.today()}.csv`, "text/csv;charset=utf-8", copies.csv(store.current())));
  $("#load-file").addEventListener("change", async e => {
    const [file] = e.target.files;
    if (!file) return;
    found = file.size > MAX_BYTES ? { error: "other" } : copies.read(await file.text());
    e.target.value = "";                 // so that the same file can be picked again
    renderCopies(store.current());
  });
  const closeFound = () => { found = null; renderCopies(store.current()); $("#load-file").focus(); };
  $("#found-close").addEventListener("click", closeFound);
  $("#found-add").addEventListener("click", () => {
    const { doc } = found, add = amount(copies.news(store.current(), doc));
    if (ui.commit(s => Object.assign(s, store.merge(s, doc)), `${add} added`)) closeFound();
  });

  // A browser may throw a site's data away when the disk is full, unless it agreed to keep it.
  async function renderKeep(asked) {
    const can = !!navigator.storage?.persisted, kept = can && await navigator.storage.persisted();
    $("#keep").hidden = !can;
    $("#keep-ask").hidden = kept || asked === true;
    $("#keep p").textContent = kept || asked ? "This browser keeps this data until you clear it."
      : asked === false ? "The browser did not agree. Installing the page helps. Until then, make backups." : "This browser may clear the data when the disk is full.";
  }
  $("#keep-ask").addEventListener("click", async () => {
    const asked = await navigator.storage.persist(), here = document.activeElement === $("#keep-ask");
    await renderKeep(asked);
    if (here && $("#keep-ask").hidden) $("#load-file").focus();
  });
  renderKeep();

  $("#add").addEventListener("click", () => openForm($("#new"), $("#add"), { name: "", source: null, due: DAILY, target: null }, next => {
    const h = habits.create(next, days.today(), 0);
    const ok = ui.commit(s => { h.order = Math.max(-1, ...rules.active(s).map(x => x.order)) + 1; store.setHabit(s, h); });
    if (ok) ui.tell(`${clip(h.name)} added. That makes ${habits.load(store.current()).replace(/ (is|are) due/, " due")}`);
  }));

  window.Trak.setup = { render, signIn };
})();
