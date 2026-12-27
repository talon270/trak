"""B8 check: copies in and out, the page with no network, and what the service worker keeps.

Run: python3 tests/browser_keep.py          (TRAK_SHOTS=folder saves screenshots)
"""
from __future__ import annotations

import csv
import io
import json
import re

from browser_today import DAILY, disc, dot, enter, focused, habit, on, open_page
from common import ROOT, SHOTS, check, layout, run_parts

TWO = [habit("reading", "Reading", DAILY), habit("cat", "CAT, prep", DAILY)]
DONE = {"reading": ["2026-12-22", "2026-12-23"], "cat": ["2026-12-24"]}


def setup(page) -> None:
    page.click('nav a[href="#/setup"]')


def saved(page, button: str) -> tuple[str, str]:
    with page.expect_download() as d:
        page.get_by_role("button", name=button).click()
    return d.value.suggested_filename, open(d.value.path(), encoding="utf-8", newline="").read()


def load(page, text: str, name: str = "x.json") -> str:
    page.set_input_files("#load-file", {"name": name, "mimeType": "application/json", "buffer": text.encode()})
    page.locator("#found").wait_for()
    return page.inner_text("#found p")


def data(page) -> dict:
    return page.evaluate("JSON.parse(localStorage['trak.v1'])")


def files(browser, http: str) -> None:
    page, errs = open_page(browser, http, TWO, DONE)
    setup(page)
    check("no backup yet, and the page says so", "No backup made on this device" in page.inner_text("#copies"), page.inner_text("#copies"))
    name, backup = saved(page, "Save a backup")
    check("the backup is named by its day", name == "trak-backup-2026-12-26.json", name)
    check("now it gives the age of the last one", "Last backup made here: today" in page.inner_text("#copies"), page.inner_text("#copies"))
    name, table = saved(page, "Save as a table")
    rows = list(csv.reader(io.StringIO(table.removeprefix("\ufeff"))))
    check("the CSV opens with one row per tick", name == "trak-ticks-2026-12-26.csv" and len(rows) == 4 and {len(r) for r in rows} == {6} and rows[3][1] == "CAT, prep", rows)

    other, errs2 = open_page(browser, http, [])
    setup(other)
    check("with no habits there is nothing to save", other.get_by_role("button", name="Save a backup").is_disabled())
    text = load(other, backup)
    check("a backup says what it adds before it does", "from Sat 26 Dec" in text and "2 habits and 3 ticks" in text, text)
    check("and has added nothing yet", other.evaluate("Object.keys(Trak.store.current().habits).length") == 0)
    other.get_by_role("button", name="Add them").click()
    a, b = data(page), data(other)
    check("an empty profile then holds the same data", a == b, (a, b))
    check("the page says so, and draws it", "2 habits and 3 ticks added" in other.inner_text("#toast") and on(dot(other, "reading", "2026-12-23")), other.inner_text("#toast"))
    check("the second time it adds nothing", "Nothing new" in load(other, backup) and other.get_by_role("button", name="Add them").is_hidden(), other.inner_text("#found"))

    other.click('nav a[href="#/today"]')
    dot(other, "reading", "2026-12-23").click()
    setup(other)
    check("a newer answer here is not undone by an old file", "Nothing new" in load(other, backup), other.inner_text("#found"))
    before = data(other)
    for what, text, words in (("a cut-off file", backup[:200], "cut off"), ("another app's backup", '{"sessions":[]}', "not a trak backup"),
                              ("a newer backup", backup.replace('"v":1', '"v":2'), "newer"), ("a damaged one", backup.replace("2026-12-22", "2026-13-99"), "damaged")):
        got = load(other, text)
        check(f"{what} is refused with its reason", words in got and other.get_by_role("button", name="Add them").is_hidden(), got)
    check("and nothing changed", data(other) == before)
    other.get_by_role("button", name="Close").click()
    check("the answer can be closed", other.locator("#found").is_hidden())
    check("no console errors", errs == [] and errs2 == [], (errs, errs2))


def damaged(browser, http: str) -> None:
    page, errs = open_page(browser, http, TWO, DONE)
    page.evaluate("localStorage['trak.v1'] = '{\"v\":1,\"hab'")
    page.reload()
    check("damaged data: the banner says what to do", "Load a backup in Setup" in page.inner_text("#banner"), page.inner_text("#banner"))
    setup(page)
    name, text = saved(page, "Save the damaged copy")
    check("the damaged copy can be taken out whole", text == '{"v":1,"hab' and name == "trak-damaged-2026-12-26.txt", (name, text))
    here = enter(page.get_by_role("button", name="Remove the damaged copy"))
    check("removed: the banner goes, and the focus moves on", page.locator("#banner").is_hidden() and page.locator("#damaged li").count() == 0 and here == "load-file", here)
    here = enter(page.locator("#undo"))
    check("Undo puts the copy back, and the focus with it", page.locator("#banner").is_visible() and page.locator("#damaged li").count() == 1 and here == "Save the damaged copy", here)

    for says, asked, words in ((False, False, "did not agree"), (False, True, "keeps this data")):
        page.add_init_script(f"navigator.storage.persisted = async () => {str(says).lower()}; navigator.storage.persist = async () => {str(asked).lower()};")
        page.reload()
        check(f"the browser may clear the data, and the page says so ({asked})", "may clear" in page.inner_text("#keep"), page.inner_text("#keep"))
        page.get_by_role("button", name="Ask it to keep the data").click()
        page.get_by_text(words).wait_for()
        check(f"its answer is shown: {words}", words in page.inner_text("#keep"), page.inner_text("#keep"))
    check("once it agreed there is nothing left to ask, and the focus moves on", page.get_by_role("button", name="Ask it to keep the data").is_hidden() and focused(page) == "load-file", focused(page))
    check("no console errors", errs == [], errs)


def offline(browser, http: str) -> None:
    page, errs = open_page(browser, http, TWO, DONE, workers="allow")
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    page.reload()
    page.context.route("https://demo.supabase.co/**", lambda r: r.fulfill(json={"private": 1}, headers={"access-control-allow-origin": "*"}))
    shelf = re.search(r'CACHE = "(.+?)"', (ROOT / "sw.js").read_text())[1]
    got = page.evaluate("""async shelf => { const a = await (await fetch('https://demo.supabase.co/rest/v1/x')).json(); await fetch('PLAN-trak.md');
        const c = await caches.open(shelf); return [a.private, (await c.keys()).map(r => r.url)]; }""", shelf)
    base = http.removesuffix("index.html")
    shell = {base + f for f in ["", "index.html", "manifest.webmanifest", *(str(p.relative_to(ROOT)) for d in ("css", "js") for p in (ROOT / d).iterdir()), *(f"icons/{p.name}" for p in (ROOT / "icons").iterdir())]}
    check("the worker keeps the app's own files and no reply from the cloud", got[0] == 1 and set(got[1]) == shell, set(got[1]) ^ shell)
    page.context.set_offline(True)
    page.reload()
    check("the page opens with the network off, ticks and all", on(dot(page, "reading", "2026-12-23")))
    disc(page, "reading").click()
    page.reload()
    check("a tick made with no network is kept", on(disc(page, "reading")))
    setup(page)
    check("a backup needs no network", "2026-12-26" in saved(page, "Save a backup")[1])
    page.context.set_offline(False)
    cdp = page.context.new_cdp_session(page)
    # In a private window nothing can be installed; that is the test's own window, not the app.
    bad = [e["errorId"] for e in cdp.send("Page.getInstallabilityErrors")["installabilityErrors"] if e["errorId"] != "in-incognito"]
    check("the browser finds nothing against installing it", bad == [], bad)
    m = json.loads((ROOT / "manifest.webmanifest").read_text())
    check("the manifest names it, starts it and gives both icon sizes", m["name"] and m["start_url"] and m["display"] == "standalone" and {i["sizes"] for i in m["icons"]} >= {"192x192", "512x512"}, m)
    check("no console errors", errs == [], errs)


def fit(browser, http: str) -> None:
    for scheme, size in (("light", (1920, 1080)), ("dark", (360, 740)), ("light", (1200, 800))):
        tag = f"{scheme} {size[0]}"
        page, errs = open_page(browser, http, TWO, DONE, scheme=scheme, size=size)
        setup(page)
        backup = json.loads(saved(page, "Save a backup")[1])
        backup["ticks"]["reading|2026-12-10"] = {"hand": {"on": True, "at": 1}}
        page.evaluate("localStorage['trak.v1.unreadable-1798000000000'] = 'x'")
        page.reload()
        load(page, json.dumps(backup))
        layout(page, tag)
        if SHOTS:
            page.screenshot(path=SHOTS / f"keep-{scheme}-{size[0]}.png", full_page=True)
        check(f"{tag}: no console errors", errs == [], errs)
        page.context.close()


if __name__ == "__main__":
    run_parts({"files": files, "damaged": damaged, "offline": offline, "fit": fit})
