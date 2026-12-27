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


def layout(page, tag: str) -> None:
    """What must hold on every screen at every size: big targets, nothing cut, nothing on top of anything else."""
    small = page.evaluate("""[...document.querySelectorAll('button, a, input')].filter(e => e.offsetParent || e.closest('#toast'))
        .map(e => [e.textContent.trim().slice(0, 20), e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.width < 43.5 || r.height < 43.5)).map(([t, r]) => [t, r.width, r.height])""")
    check(f"{tag}: every target is 44 px", small == [], small)
    wide = page.evaluate("document.documentElement.scrollWidth")
    check(f"{tag}: no sideways scroll", wide <= page.viewport_size['width'], wide)
    cut = page.evaluate("""[...document.querySelectorAll('.face > *, .tape, .plate, .tool')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.textContent)""")
    check(f"{tag}: no text is cut", cut == [], cut)
    # Text by its range, not its box: squeezed text runs out of its box and over its neighbour.
    over = page.evaluate("""() => {
        const text = e => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect();
          if (getComputedStyle(e).overflow !== 'hidden') return t;
          const box = e.getBoundingClientRect(); return { left: t.left, right: t.right, top: t.top, bottom: Math.min(t.bottom, box.bottom) }; };   // lines cut off are not drawn
        const all = [...document.querySelectorAll('main :is(.slot, .tape, .tool, .plate, h2, .names span, input:not(.pick input))')].filter(e => e.offsetParent)
          .map(e => [e.ariaLabel || e.textContent, e.matches('.slot, .tape, .tool, input') ? e.getBoundingClientRect() : text(e)]);
        return all.flatMap(([n, a], i) => all.slice(i + 1).filter(([, b]) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).map(([m]) => n + ' / ' + m)); }""")
    check(f"{tag}: nothing overlaps", over == [], over[:4])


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
