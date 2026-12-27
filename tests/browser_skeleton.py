"""B1 check: the empty app runs end to end, from disk and from a server, in both themes.

Run: python3 tests/browser_skeleton.py          (TRAK_SHOTS=folder saves screenshots)
"""
from __future__ import annotations

import pathlib

from common import FILE, SHOTS, check, run_parts

GROUND = {"light": "rgb(242, 241, 236)", "dark": "rgb(9, 9, 9)"}   # --page
# Which colour is read on which, and the least contrast it may have.
PAIRS = [("ink", "page", 7), ("dim", "page", 4.5), ("dim", "panel", 4.5), ("onred", "red", 4.5), ("ink", "part", 7), ("red", "page", 3)]


def ground(page) -> str:
    return page.evaluate("getComputedStyle(document.body).backgroundColor")


def contrast(page, a: str, b: str) -> float:
    rgb = page.evaluate("""ks => ks.map(k => { const e = document.createElement('i'), c = new OffscreenCanvas(1, 1).getContext('2d'); e.style.color = `var(--${k})`; document.body.append(e);
        c.fillStyle = getComputedStyle(e).color; e.remove(); c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); })""", [a, b])
    light = [sum(w * (v / 255 / 12.92 if v / 255 <= .04045 else ((v / 255 + .055) / 1.055) ** 2.4) for w, v in zip((.2126, .7152, .0722), x)) for x in rgb]
    return (max(light) + .05) / (min(light) + .05)


def open_page(browser, url: str, scheme: str = "light", size: tuple[int, int] = (1920, 1080), **kw):
    ctx = browser.new_context(color_scheme=scheme, viewport={"width": size[0], "height": size[1]}, **kw)
    page = ctx.new_page()
    errs: list[str] = []
    hosts: set[str] = set()
    page.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
    page.on("console", lambda m: m.type == "error" and errs.append(m.text))
    page.on("request", lambda r: hosts.add(r.url.split("/")[2]) if r.url.startswith("http") else None)
    page.goto(url)
    page.click("#start", timeout=3000)
    page.wait_for_selector("#today button", timeout=3000)
    return page, errs, hosts


def desktop(browser, where: str, url: str) -> None:
    for scheme in ("light", "dark"):
        tag = f"{where} {scheme}"
        page, errs, hosts = open_page(browser, url, scheme)
        reading = page.locator('#today button[data-habit="reading"]')
        check(f"{tag}: starts not done", reading.get_attribute("aria-pressed") == "false")
        reading.click()
        check(f"{tag}: a tap ticks it", reading.get_attribute("aria-pressed") == "true")
        page.reload()
        page.wait_for_selector("#today button")
        check(f"{tag}: the tick survives a reload", reading.get_attribute("aria-pressed") == "true")
        check(f"{tag}: the four habits are kept", page.locator("#today button").count() == 4 and page.locator("#start").is_hidden())
        check(f"{tag}: no sample data is left", "sample" not in page.inner_text("body"), page.inner_text("#status"))
        first = page.locator('#grids .hist[data-key="reading"]')
        check(f"{tag}: a first day counts what is done, and no day before it", first.locator(".count").inner_text() == "1 of 1 day" and first.get_attribute("data-note") == "Starts today" and page.locator('#grids [data-s="open"]:not([data-today])').count() == 0, first.inner_text())
        check(f"{tag}: every edge has a line", all(w in page.inner_text("#status") for w in ("Study", "Helth", "on this device only")), page.inner_text("#status"))
        check(f"{tag}: the week names its days", first.locator(".letters").text_content() == "MTWTFSS" and all((first.locator(".dot").nth(i).get_attribute("aria-label") or "").startswith(d) for i, d in ((0, "Mon"), (2, "Wed"), (6, "Sun"))), first.locator(".letters").text_content())
        share = page.evaluate("(b => (Math.max(...b.map(x => x.right)) - Math.min(...b.map(x => x.left))) / innerWidth)([...document.querySelectorAll('.disc, nav, h1')].map(e => e.getBoundingClientRect()))")
        check(f"{tag}: at least 65% of 1920 px", share >= .65, share)
        check(f"{tag}: the right ground colour", ground(page) == GROUND[scheme], ground(page))
        faint = {f"{a} on {b}": round(r, 2) for a, b, least in PAIRS if (r := contrast(page, a, b)) < least}
        check(f"{tag}: every colour is readable on its ground", faint == {}, faint)
        check(f"{tag}: no console errors", errs == [], errs)
        check(f"{tag}: no other host is asked", all(h.startswith("127.0.0.1") for h in hosts), hosts)
        if SHOTS and where == "http":
            page.wait_for_timeout(300)
            page.screenshot(path=SHOTS / f"skeleton-{scheme}-1920.png")


def phone(browser, http: str) -> None:
    page, errs, _ = open_page(browser, http, "light", (360, 740))
    for view in ("today", "setup"):
        page.click(f'nav a[href="#/{view}"]')
        wide = page.evaluate("document.documentElement.scrollWidth")
        check(f"{view}: no sideways scroll", wide <= 360, wide)
        small = page.evaluate("""[...document.querySelectorAll('button, a, input, select')]
            .filter(e => e.offsetParent).map(e => [e.textContent.trim().slice(0, 20), e.getBoundingClientRect()])
            .filter(([, r]) => r.width < 43.5 || r.height < 43.5).map(([t, r]) => [t, r.width, r.height])""")
        check(f"{view}: targets are 44 px", small == [], small)
        inner = page.evaluate("""[...document.querySelectorAll('body *')]
            .filter(e => /auto|scroll/.test(getComputedStyle(e).overflowX + getComputedStyle(e).overflowY)).map(e => e.id || e.className)""")
        check(f"{view}: no box scrolls inside the page", inner == [], inner)
        close = page.evaluate("""[...document.querySelectorAll('h2, .hist h3')].filter(h => h.offsetHeight > 1).flatMap(h => {
            const top = h.getBoundingClientRect().top;
            return [...document.querySelectorAll('.disc, .dot, .btn, input, .note')].filter(e => e.offsetParent && !e.closest('header'))
              .map(e => top - e.getBoundingClientRect().bottom).filter(d => d > -10 && d < 16).map(d => [h.textContent, d]); })""")
        check(f"{view}: no heading touches what is above it", close == [], close)
        if SHOTS:
            page.wait_for_timeout(300)
            page.screenshot(path=SHOTS / f"skeleton-{view}-360.png", full_page=True)
    check("no console errors", errs == [], errs)


def setup(browser, http: str) -> None:
    page, errs, _ = open_page(browser, http)
    page.click('nav a[href="#/setup"]')
    page.click('button[data-theme-choice="dark"]')
    check("the theme switch works", ground(page) == GROUND["dark"], ground(page))
    page.reload()
    page.wait_for_selector("#setup button")
    check("the theme survives a reload", ground(page) == GROUND["dark"], ground(page))
    page.fill("#ring-time", "21:30")
    href = page.get_attribute("#ring-google", "href") or ""
    check("the Google link carries time and repeat",
          href.startswith("https://calendar.google.com/calendar/render?") and "T213000" in href and "FREQ%3DDAILY" in href, href)
    with page.expect_download() as dl:
        page.click("#ring-file")
    ics = pathlib.Path(dl.value.path()).read_bytes().decode()
    lines = ics.split("\r\n")
    check("the calendar file is whole", lines[0] == "BEGIN:VCALENDAR" and "RRULE:FREQ=DAILY" in lines and "T213000" in ics and lines[-2] == "END:VCALENDAR", ics)
    check("no calendar line is over 75 bytes", all(len(x.encode()) <= 75 for x in lines), max(len(x.encode()) for x in lines))
    check("no console errors", errs == [], errs)


def trouble(browser, http: str) -> None:
    """What the page shows when a save cannot happen, and when another tab saves."""
    page, errs, _ = open_page(browser, http)
    other = page.context.new_page()
    other.goto(http)
    other.click('#today button[data-habit="cat"]')
    page.wait_for_selector('#today button[data-habit="cat"][aria-pressed="true"]', timeout=3000)
    check("a tick in one tab shows in the other", True)
    other.close()
    reading = page.locator('#today button[data-habit="reading"]')
    page.evaluate("() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }")
    reading.click()
    check("a full store: not drawn as done", reading.get_attribute("aria-pressed") == "false")
    check("a full store: the banner says so", "storage is full" in page.inner_text("#banner"), page.inner_text("#banner"))
    page.reload()
    page.evaluate("localStorage.setItem('trak.v1', JSON.stringify({v: 2, habits: {}, ticks: {}}))")
    page.reload()
    check("newer data: the banner says to reload", "older than your data" in page.inner_text("#banner"), page.inner_text("#banner"))
    page.evaluate("localStorage.setItem('trak.v1', '{\"v\":1,\"hab')")
    page.reload()
    check("damaged data: the banner says the copy is kept", "damaged copy is kept" in page.inner_text("#banner"), page.inner_text("#banner"))
    kept = page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('trak.v1.unreadable-')).map(k => localStorage[k])")
    check("damaged data: the copy is whole", kept == ['{"v":1,"hab'], kept)
    check("no console errors", errs == [], errs)


def offline(browser, http: str) -> None:
    page, _, _ = open_page(browser, http)
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    page.reload()
    page.wait_for_selector("#today button")
    page.context.set_offline(True)
    page.reload()
    page.wait_for_selector("#today button", timeout=3000)
    check("opens with the network off", page.locator("#today button").count() > 0)
    page, _, _ = open_page(browser, FILE, reduced_motion="reduce")
    moving = page.evaluate("""[...document.querySelectorAll('body *')]
        .filter(e => ['', '::before', '::after'].some(part => getComputedStyle(e, part).transitionDuration.split(',').some(d => parseFloat(d) > 0))).map(e => e.className)""")
    check("reduced motion: nothing moves", moving == [], moving)


if __name__ == "__main__":
    run_parts({
        "disk": lambda b, http: desktop(b, "file", FILE),
        "server": lambda b, http: desktop(b, "http", http),
        "phone": phone, "setup": setup, "trouble": trouble, "offline": offline,
    })
