/* TRAK · SETUP — the habits you keep, and the four offered on the first run.
 * · form        one form for a new habit, an edit and an offer
 * · renderOffer first run only: four habits, each ticked, editable, and with its reason. Hidden while yours are on the way
 * · render      your habits, their load, and the removed ones
 * · renderCloud one sign-in for each Supabase project
 * · renderCopies backup, table, a damaged copy, and whether the browser keeps the data
 */
(function () {
  "use strict";
  const { days, rules, store, habits, copies, supa, sources, sync, config, ui } = window.Trak;
  const { $, el, button, list, short, clip } = ui;
  const STUDY_TARGET = 25;   // one Pomodoro; you picked it on 2026-12-26
  const DAILY = { kind: "daily" };

  /* ---------- the form ---------- */
  // A radio or a checkbox drawn as a tool. The input covers the tool, so the whole of it is the target.
  const pick = (type, name, value, text, checked) =>
    el("label", { className: "tool pick" }, el("input", { type, name, value, checked }), el("span", { textContent: text }));
  const group = (legend, ...kids) => el("fieldset", { className: "group" }, el("legend", { className: "plate", textContent: legend }), el("div", { className: "line" }, ...kids));
  const field = (text, input) => el("label", { className: "field" }, el("span", { className: "plate", textContent: text }), input);

  // now: { name, source, due, target }. save(next) stores it; close() removes the form.
  function form(now, save, close) {
    const { due } = now;
    const name = el("input", { type: "text", name: "name", value: now.name, required: true, pattern: ".*\\S.*", title: "Give it a name", autocomplete: "off" });
    const dayPicks = el("fieldset", { className: "line" }, ...days.NAMES.map((n, i) => pick("checkbox", "day", i + 1, n, due.kind === "days" && due.days.includes(i + 1))));
    const times = el("fieldset", {}, field("Times", el("input", { type: "number", name: "n", min: 1, max: 7, value: due.n || 4, required: true })));
    const minutes = el("fieldset", {}, field("Minutes", el("input", { type: "number", name: "target", min: 1, max: 1440, value: now.target || STUDY_TARGET, required: true })));
    const note = el("p", { className: "plate note" });
    note.setAttribute("role", "status");
    const f = el("form", { className: "form" },
      field("Name", name),
      group("How often", pick("radio", "kind", "daily", "Every day", due.kind === "daily"), pick("radio", "kind", "days", "Set days", due.kind === "days"), pick("radio", "kind", "weekly", "Times a week", due.kind === "weekly"), dayPicks, times),
      group("Ticked by", pick("radio", "source", "", "By hand", !now.source), pick("radio", "source", "study", "Study", now.source === "study"), pick("radio", "source", "helth", "Helth", now.source === "helth"), minutes),
      note,
      el("div", { className: "line" }, button("Save", null, { type: "submit" }), button("Cancel", close)));

    function read() {
      const e = f.elements, kind = e.kind.value, source = e.source.value || null;
      const next = kind === "days" ? { kind, days: [...f.querySelectorAll("[name=day]:checked")].map(b => +b.value) } : kind === "weekly" ? { kind, n: +e.n.value } : { kind };
      return { name: name.value, source, due: next, target: source === "study" ? +e.target.value : null };
    }
    function show(problem = "") {
      const next = read();
      // Disabled as well as hidden: a hidden empty number would block Save without a word.
      for (const [box, on] of [[dayPicks, next.due.kind === "days"], [times, next.due.kind === "weekly"], [minutes, next.source === "study"]]) box.hidden = box.disabled = !on;
      note.textContent = problem || (now.running && !rules.sameDue(due, next.due) ? "The count starts again today. Your earlier ticks stay." : "");
      note.hidden = !note.textContent;
    }
    f.addEventListener("input", () => show());
    f.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); close(); } });
    f.addEventListener("submit", e => {
      e.preventDefault();
      const next = read();
      if (next.due.kind === "days" && !next.due.days.length) return show("Pick at least one day.");
      save(next);
    });
    show();
    return f;
  }
  // Open the form in this box, or close it. The focus goes to the name, and back to the button afterwards.
  function openForm(box, opener, now, save) {
    if (box.firstChild) return box.querySelector("[name=name]").focus();
    const close = () => { box.replaceChildren(); opener.focus(); };
    box.append(form(now, next => { save(next); close(); }, close));
    box.querySelector("[name=name]").focus();
  }

  /* ---------- the first run ---------- */
  // Their ids are fixed, so starting on two devices before signing in still gives one of each.
  const offers = [
    { id: "reading", name: "Reading", source: null, due: DAILY, target: null, why: "You named it first." },
    { id: "cat", name: "CAT prep", source: null, due: DAILY, target: null, why: "The CAT site keeps no copy that this page can read." },
    { id: "study", name: "Studying", source: "study", due: DAILY, target: STUDY_TARGET, why: "Ticks itself when Study has the minutes." },
    { id: "workout", name: "Workout", source: "helth", due: { kind: "weekly", n: 4 }, target: null, why: "Ticks itself when Helth has a workout. A moved one still counts." }
  ].map(o => ({ ...o, on: true }));

  function renderOffer(s) {
    const first = !Object.keys(s.habits).length;
    $("#offer").hidden = !first || sync.waiting();
    if (!first) return $("#offers").replaceChildren();
    list($("#offers"), offers.map(o => o.id), id => {
      const o = offers.find(x => x.id === id), box = el("div"), label = pick("checkbox", "offer", id, "", true);
      label.firstChild.addEventListener("change", e => { o.on = e.target.checked; renderOffer(s); });
      const edit = button("Edit", () => openForm(box, edit, o, next => { Object.assign(o, next, { name: next.name.trim() }); renderOffer(s); }));
      return el("li", {}, el("div", { className: "line" }, label, edit), el("p", { className: "plate" }), box);
    }).forEach((li, i) => {
      const o = offers[i];
      li.querySelector(".pick span").textContent = o.name;
      li.querySelector("p").textContent = `${habits.describe({ source: o.source, rules: [o] })}. ${o.why}`;
    });
    const n = offers.filter(o => o.on).length;
    $("#start").disabled = !n;
    $("#start").textContent = n ? `Start with ${n === 1 ? "this one" : "these " + n}` : "Tick at least one";
  }
  // The stamp 1: a starting habit is a default. If another device has these already, yours win when it syncs.
  $("#start").addEventListener("click", () => ui.commit(s => offers.filter(o => o.on).forEach((o, i) => store.setHabit(s, habits.create(o, days.today(), i), 1))));

  /* ---------- your habits ---------- */
  const rowOf = id => [...$("#habits").children].find(li => li.dataset.key === id);
  const buttonIn = (id, text) => [...(rowOf(id)?.querySelectorAll("button") || [])].find(b => b.textContent === text);

  // One edit to one habit, undone as a whole. make(habit, today) returns the new one.
  function change(id, make, text, focus) {
    let old;
    ui.commit(s => { old = s.habits[id]; store.setHabit(s, make(old, days.today())); }, text, s => store.setHabit(s, old), focus);
  }
  function editHabit(id, opener, box) {
    const h = store.current().habits[id], { due, target } = h.rules.at(-1);
    openForm(box, opener, { name: h.name, source: h.source, due, target, running: h.rules[0].from < days.today() },
      next => change(id, (now, day) => habits.edit(now, day, next), `${clip(next.name.trim())} saved`, () => opener.focus()));
  }
  function moveHabit(id, step) {
    ui.commit(s => habits.move(rules.active(s), id, step).forEach(h => store.setHabit(s, h)));
    const [here, other] = step < 0 ? ["Up", "Down"] : ["Down", "Up"], b = buttonIn(id, here);
    (b.disabled ? buttonIn(id, other) : b).focus();
  }
  function makeRow(id) {
    const box = el("div"), edit = button("Edit", () => editHabit(id, edit, box));
    const rest = button("Pause", () => {
      const h = store.current().habits[id], paused = rules.pausedSince(h, days.today());
      change(id, paused ? habits.resume : habits.pause, `${clip(h.name)} ${paused ? "is due again" : "paused. Its days are not counted until you resume"}`, () => rest.focus());
    });
    const gone = button("Remove", () => change(id, habits.remove, `${clip(store.current().habits[id].name)} removed. Its ticks are kept`, () => buttonIn(id, "Remove")?.focus()));
    return el("li", {}, el("div", { className: "about" }, el("b", { className: "plate name" }), el("p", { className: "plate" })),
      el("div", { className: "line" }, edit, button("Up", () => moveHabit(id, -1)), button("Down", () => moveHabit(id, 1)), rest, gone), box);
  }

  function render(s) {
    renderOffer(s);
    renderCloud();
    renderCopies(s);
    const active = rules.active(s), today = days.today();
    list($("#habits"), active.map(h => h.id), makeRow).forEach((li, i) => {
      const h = active[i], since = rules.pausedSince(h, today), [name, about] = li.firstChild.children, [edit, up, down, rest, gone] = li.children[1].children;
      name.textContent = h.name;
      about.textContent = habits.describe(h) + (since ? ` · paused since ${short(since)}` : "");
      rest.textContent = since ? "Resume" : "Pause";
      up.disabled = i === 0; down.disabled = i === active.length - 1;
      for (const [b, verb] of [[edit, "Edit"], [up, "Up"], [down, "Down"], [rest, rest.textContent], [gone, "Remove"]]) b.setAttribute("aria-label", `${verb}: ${h.name}`);
    });
    $("#load").textContent = active.length ? habits.load(s) : "No habits yet";
    const removed = Object.values(s.habits).filter(h => h.removed).sort((a, b) => a.removed < b.removed ? 1 : -1);
    $("#removed-box").hidden = !removed.length;
    list($("#removed"), removed.map(h => h.id), id => el("li", { className: "line" }, el("span", { className: "plate name" }),
      button("Bring back", () => { change(id, habits.bringBack, `${clip(store.current().habits[id].name)} is back`); buttonIn(id, "Edit")?.focus(); })))
      .forEach((li, i) => { li.firstChild.textContent = `${removed[i].name}, removed ${short(removed[i].removed)}`; });
  }

  /* ---------- the cloud ---------- */
  const REFUSED = { password: "The email and the password do not match.", offline: "No answer from the cloud. Check the network.", busy: "The cloud is busy. Try again in a minute." };
  function makeAccount(p) {
    const c = supa.holding(p.holds[0]), note = el("p", { className: "plate note", role: "alert", hidden: true });
    const say = text => { note.textContent = text; note.hidden = !text; };
    const input = (type, autocomplete) => el("input", { type, required: true, autocomplete });
    const email = input("email", "username"), password = input("password", "current-password");
    const send = button("Sign in", null, { type: "submit" });
    const f = el("form", { className: "form" }, field("Email", email), field("Password", password), note, el("div", { className: "line" }, send));
    f.addEventListener("submit", async e => {
      e.preventDefault();
      say(""); send.disabled = true;
      try { await c.signIn(email.value.trim(), password.value); password.value = ""; }
      catch (err) { say(REFUSED[err.kind] || "The cloud refused the request."); }
      send.disabled = false;
      renderCloud();
      if (c.state() === "in") { ui.read(true); sync.run(); ui.render(); }
    });
    // The read that follows drops the copy of the cloud that was kept here.
    const out = button("Sign out", async () => { await c.signOut(); renderCloud(); ui.read(true); sync.run(); ui.render(); });
    return el("li", {}, el("p", { className: "plate" }), f, el("div", { className: "line" }, out));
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
      return el("li", { className: "line" }, el("p", { className: "plate", textContent: `Damaged data from ${dayOfTime(time)}` }),
        button("Save the damaged copy", () => ui.saveFile(`trak-damaged-${days.today()}.txt`, "text/plain", text)),
        button("Remove the damaged copy", () => ui.commit(() => localStorage.removeItem(key), "Damaged copy removed", () => localStorage.setItem(key, text))));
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
  $("#keep-ask").addEventListener("click", async () => renderKeep(await navigator.storage.persist()));
  renderKeep();

  $("#add").addEventListener("click", () => openForm($("#new"), $("#add"), { name: "", source: null, due: DAILY, target: null }, next => {
    const h = habits.create(next, days.today(), 0);
    const ok = ui.commit(s => { h.order = Math.max(-1, ...rules.active(s).map(x => x.order)) + 1; store.setHabit(s, h); });
    if (ok) ui.tell(`${clip(h.name)} added. That makes ${habits.load(store.current()).replace(/ (is|are) due/, " due")}`);
  }));

  window.Trak.setup = { render };
})();
