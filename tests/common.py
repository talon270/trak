"""Shared by the browser tests: a quiet local server, one browser launcher, one check list."""
from __future__ import annotations

import functools
import http.server
import os
import pathlib
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

from playwright.sync_api import Playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(os.environ["TRAK_SHOTS"]) if os.environ.get("TRAK_SHOTS") else None
FILE = (ROOT / "index.html").as_uri()

_results: list[bool] = []


def check(name: str, ok: object, got: object = "") -> None:
    _results.append(bool(ok))
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else f"  got {got!r}"))


# What must hold on every screen at every size. Each list names what breaks its rule.
# Text is measured from the top of its tallest letter to the foot of its lowest one, and only where it is drawn: a line box is taller.
LAYOUT = r"""async () => {
  await document.fonts.ready;
  const bad = { small: [], cut: [], over: [], out: [], print: [], scroll: [] }, stage = document.querySelector('#stage').getBoundingClientRect();
  const finger = stage.width <= 640 || matchMedia('(pointer: coarse)').matches, name = e => (e.ariaLabel || e.textContent).trim().slice(0, 40);
  const shown = e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.on') && !getComputedStyle(e).clipPath.includes('50%');
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const texts = [], pen = new OffscreenCanvas(1, 1).getContext('2d'), walk = document.createTreeWalker(document.querySelector('#page'), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode, e = t.parentElement, words = t.textContent;
    if (!words.trim() || !shown(e)) continue;
    const r = document.createRange(), css = getComputedStyle(e), box = e.getBoundingClientRect(), hides = css.overflow === 'hidden';
    r.selectNodeContents(t); pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const ink = pen.measureText(words), up = ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent, down = ink.fontBoundingBoxAscent + ink.actualBoundingBoxDescent;
    const lines = [...r.getClientRects()].filter(b => b.width).map(b => ({ left: b.left, right: hides ? Math.min(b.right, box.right) : b.right, top: b.top + up, bottom: b.top + down })).filter(b => !hides || b.top < box.bottom - 1);
    for (const b of lines) texts.push([b, words.trim().slice(0, 40), e]);
    if (parseFloat(css.fontSize) < 15) bad.print.push(name(e));
    if (e.matches('.off b') && words.length <= 30 && new Set([...r.getClientRects()].map(b => b.top)).size > 3) bad.cut.push(words);   // a disc shows three lines
    // A word of up to 12 letters always has room, so it never breaks inside.
    for (const w of words.matchAll(/[^\s-]+/g)) {
      if (w[0].length > 12) continue;
      r.setStart(t, w.index); r.setEnd(t, w.index + w[0].length);
      if (new Set([...r.getClientRects()].map(b => b.top)).size > 1) bad.cut.push('broken in two: ' + w[0]);
    }
  }
  texts.forEach(([a, x, p], i) => texts.slice(i + 1).forEach(([b, y, q]) => { if (p !== q && hit(a, b)) bad.over.push(x + ' / ' + y); }));
  const controls = [...document.querySelectorAll('#page :is(button, a, input, .btn)')].filter(shown).map(e => {
    const b = e.getBoundingClientRect(), shadow = e.matches('.btn') ? 5 : 0; return [{ left: b.left, top: b.top, right: b.right + shadow, bottom: b.bottom + shadow, side: Math.min(b.width, b.height) }, e]; });
  controls.forEach(([a, e], i) => {
    for (const [b, x, p] of texts) if (!e.contains(p) && hit(a, b)) bad.over.push(x + ' / ' + name(e));
    for (const [b, f] of controls.slice(i + 1)) if (hit(a, b)) bad.over.push(name(e) + ' / ' + name(f));
    if (a.side < (e.matches('.dots .dot') && !finger ? 26 : 43.9)) bad.small.push(name(e) + ' ' + a.side);
    if (e.matches('.btn') && e.scrollWidth > e.clientWidth + 1) bad.cut.push(name(e));
    if (a.right > stage.right + 1 || a.left < stage.left - 1) bad.out.push(name(e));
    const f = e.closest('.form')?.getBoundingClientRect();
    if (f && (a.right > f.right - 8 || a.left < f.left + 8)) bad.out.push('of its form: ' + name(e));
  });
  for (const [b, x] of texts) if (b.right > stage.right + 1 || b.left < stage.left - 1) bad.out.push(x);
  for (const d of document.querySelectorAll('.disc')) {
    const c = d.querySelector('.off').getBoundingClientRect(), r = c.width / 2;
    for (const [b, x, p] of texts) if (d.contains(p) && [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].some(([px, py]) => Math.hypot(px - c.left - r, py - c.top - r) > r)) bad.cut.push('by its disc: ' + x);
  }
  for (const e of document.querySelectorAll('#toast .btn')) if (e.checkVisibility() && Math.min(e.offsetWidth, e.offsetHeight) < 44) bad.small.push(name(e));
  for (const e of document.querySelectorAll('body *')) if (/auto|scroll/.test(getComputedStyle(e).overflow)) bad.scroll.push(e.id || e.className);
  if (document.documentElement.scrollWidth > innerWidth) bad.out.push('the page scrolls sideways');
  return Object.fromEntries(Object.entries(bad).map(([k, v]) => [k, [...new Set(v)].slice(0, 5)]));
}"""
RULES = {"small": "every target is 44 px, and a dot under a mouse 26", "cut": "no text is cut", "over": "nothing overlaps",
         "out": "nothing leaves the page or its form", "print": "no text under 15 px", "scroll": "no box scrolls inside the page"}


def layout(page, tag: str) -> None:
    bad = page.evaluate(LAYOUT)
    for key, rule in RULES.items():
        check(f"{tag}: {rule}", bad[key] == [], bad[key])


def sweep(page, tag: str, sizes) -> None:
    """The same rules on one page at many sizes: one line for all of them."""
    bad = []
    for w, h in sizes:
        page.set_viewport_size({"width": w, "height": h})
        page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        bad += [f"{w}x{h}, {key}: {x}" for key, found in page.evaluate(LAYOUT).items() for x in found]
    check(f"{tag}: every rule holds at {len(sizes)} sizes", bad == [], bad[:5])


def run_parts(parts: dict) -> None:
    """Run each part in its own process, two at a time: `python3 test.py` runs all, `python3 test.py NAME` one."""
    from playwright.sync_api import sync_playwright
    if len(sys.argv) > 1:
        with sync_playwright() as pw:
            browser = launch(pw)
            parts[sys.argv[1]](browser, serve())
            for ctx in browser.contexts:      # closing the browser over open pages hung in two parts (2026-12-26)
                for page in ctx.pages:
                    page.close()
                ctx.close()
            browser.close()
        sys.exit(0 if _results and all(_results) else 1)
    def start(name: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, "-B", sys.argv[0], name], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=90)

    # Two, not all: on a busy 4-core machine five browsers took 36 s where one took 15 s.
    with ThreadPoolExecutor(2) as pool:
        jobs = dict(zip(parts, pool.map(start, parts)))
    total = good = 0
    crashed = []
    for name, job in jobs.items():
        out = job.stdout
        lines = out.splitlines()
        total += sum(x.startswith(("ok   ", "FAIL ")) for x in lines)
        good += sum(x.startswith("ok   ") for x in lines)
        bad = [x for x in lines if x.startswith("FAIL ")]
        print(f"{name}: {sum(x.startswith('ok   ') for x in lines)} ok, {len(bad)} failed")
        print(*bad, sep="\n", end="\n" if bad else "")
        if job.returncode and not bad:
            crashed.append(name)
            print(out[-1500:])
    print(f"\n{good} of {total} checks pass" + (f"; CRASHED: {', '.join(crashed)}" if crashed else ""))
    sys.exit(1 if crashed or good != total or not total else 0)


def launch(pw: Playwright):
    # The headless shell does the same work in half the time of the full browser (2.0 s against 4.0 s, 2026-12-26).
    # Named by path because this Playwright version asks for a download that is not on this machine.
    shells = sorted((pathlib.Path.home() / ".cache/ms-playwright").glob("chromium_headless_shell-*/*/chrome-headless-shell"))
    return pw.chromium.launch(executable_path=str(shells[-1]) if shells else "/usr/bin/chromium")


def serve() -> str:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a: object) -> None: ...

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}/index.html"
