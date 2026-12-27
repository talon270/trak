/* TRAK · UI — what both views share.
 * · el, list   make an element; make a parent's children match a list of keys
 * · say        the banner that stays while nothing can be saved
 * · tell       a toast with nothing to undo
 * · saveFile   hand the browser a file to save
 * · commit     the one way a view changes data: save, redraw, send, say what happened, offer Undo for 6 s
 *
 * What you typed reaches the page through textContent only.
 */
(function () {
  "use strict";
  const { store, days, sync } = window.Trak;
  const $ = s => document.querySelector(s);

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) k in e ? (e[k] = v) : e.setAttribute(k, v);
    e.append(...kids);
    return e;
  }
  const button = (textContent, onclick, props) => el("button", { type: "button", className: "tool", textContent, onclick, ...props });

  // Make the children match these keys, in this order. Only a child that is out of place moves: a moved one loses its focus.
  function list(parent, keys, make) {
    parent.style.setProperty("--n", keys.length);   // the tall layout caps its height by it
    for (const c of [...parent.children]) if (!keys.includes(c.dataset.key)) c.remove();
    keys.forEach((key, i) => {
      let e = [...parent.children].find(c => c.dataset.key === key);
      if (!e) { e = make(key); e.dataset.key = key; }
      if (parent.children[i] !== e) parent.insertBefore(e, parent.children[i] || null);
    });
    return [...parent.children];
  }
  const tapes = (parent, texts) => list(parent, texts, t => el("li", { className: /^\d+ of \d+$/.test(t) ? "tape count" : "tape", textContent: t }));

  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const short = day => days.label(day).slice(4);   // "24 Dec"
  const NAME_MAX = 32;                             // in a toast: the day after the name must stay readable
  const clip = name => { const c = [...name]; return c.length > NAME_MAX ? c.slice(0, NAME_MAX - 1).join("") + "…" : name; };

  function saveFile(name, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    el("a", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Why nothing is being saved. Each stays on screen until it is no longer true.
  const PROBLEMS = {
    full: "Not saved: this browser's storage is full.",
    newer: "This page is older than your data. Reload to update it. Nothing is saved until you do.",
    damaged: "Your saved data cannot be read, and there is no room to keep a copy of it. Nothing is saved.",
    blocked: "This browser does not let the page save. Nothing you tick is kept."
  };
  function say(result) {
    const why = result && !result.ok ? result.reason : store.problem();
    const text = PROBLEMS[why] || (store.damaged().length ? "Your saved data was damaged. The damaged copy is kept in this browser. Load a backup in Setup, under Copies." : "");
    $("#banner").textContent = text; $("#banner").hidden = !text;
  }

  const UNDO_MS = 6000, STEP_MS = 100;
  let undoable = null, left = 0, timer = 0;

  /* fn(state) makes the change; back(state) takes it back; focus() says where the focus goes after Undo.
     Without back the toast only tells. */
  function commit(fn, text, back, focus) {
    const r = store.write(fn);
    say(r); ui.render(true); sync.soon();
    closeToast();
    if (r.ok && text) toast(text, back && { back, focus });
    return r.ok;
  }
  function toast(text, undo) {
    undoable = undo || null; left = UNDO_MS;
    $("#toast span").textContent = text; $("#undo").hidden = !undo; $("#toast").hidden = false;
    timer = setInterval(() => { if (!$("#toast").matches(":hover, :focus-within") && (left -= STEP_MS) <= 0) closeToast(); }, STEP_MS);
  }
  function closeToast() { clearInterval(timer); undoable = null; $("#toast").hidden = true; }
  function undo() {
    if (!undoable) return;
    const { back, focus } = undoable, inToast = $("#toast").contains(document.activeElement);
    closeToast();
    say(store.write(back)); ui.render(true); sync.soon();
    if (inToast && focus) focus();
  }
  $("#undo").addEventListener("click", undo);
  addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z" || !undoable || e.target.closest("input, textarea, select")) return;
    e.preventDefault(); undo();
  });

  const ui = window.Trak.ui = { $, el, button, list, tapes, plural, short, clip, saveFile, say, commit, tell: text => { closeToast(); toast(text); }, render() {}, read() {} };   // app.js supplies render and read
})();
