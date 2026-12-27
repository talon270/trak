"""B5 check: starting, adding, editing, pausing and removing habits, driven with real clicks and keys.

Run: python3 tests/browser_setup.py          (TRAK_SHOTS=folder saves screenshots)
"""
from __future__ import annotations

import re

from browser_today import DAILY, THREE, disc, dot, enter, habit, open_page, said, score, span
from common import SHOTS, check, layout, run_parts, sweep

STUDY = {**habit("study", "Studying", DAILY, source="study"), "rules": [{"from": "2026-12-01", "due": DAILY, "target": 25}]}


def saved(page, id: str) -> dict:
    return page.evaluate("id => Trak.store.parse(localStorage['trak.v1']).doc.habits[id]", id)


def row(page, id: str):
    return page.locator(f'#habits > li[data-key="{id}"]')


def press(page, id: str, name: str) -> None:
    """Edit stands in the row. All the rest about a habit is in its form."""
    if name == "Edit" or row(page, id).locator("form").count() == 0:
        row(page, id).locator("> .btn").click()
    if name != "Edit":
        row(page, id).get_by_role("button", name=name, exact=True).click()


def go(page, view: str) -> None:
    page.click(f'nav a[href="#/{view}"]')


def first(browser, http: str) -> None:
    page, errs = open_page(browser, http, [])
    offer = page.locator("#offer")
    check("the first run offers four, all included", offer.locator('[aria-label^="Include"][aria-pressed="true"]').count() == 4)
    why = offer.locator("h3 + p").all_inner_texts()
    check("each says why", len(why) == 4 and all(re.search(r"tick(s)? it.*?\. [A-Z].+\.$", w) for w in why), why)
    offer.get_by_role("button", name="Include CAT prep").click()
    offer.get_by_role("button", name="Include Workout").click()
    check("the button counts them", page.inner_text("#start") == "Start with these 2", page.inner_text("#start"))
    offer.get_by_role("button", name="Edit Reading").click()
    form = offer.locator("form")
    form.get_by_label("Name").fill("Read a novel")
    form.get_by_role("button", name="On any days").click()
    form.get_by_role("button", name="5 a week").click()
    form.get_by_role("button", name="Save").click()
    check("an offer can be edited before you start", "Read a novel" in offer.inner_text() and "5 a week" in offer.inner_text(), offer.inner_text())
    check("and its reason goes, which was for the habit as offered", "You named it first" not in offer.inner_text(), offer.inner_text())
    here = enter(page.locator("#start"))
    check("Start by keyboard: the focus goes on to the first disc", here.startswith("Read a novel today"), here)
    names = page.locator("#discs .off b").all_inner_texts()
    check("only the two you kept are added", names == ["Read a novel", "Studying"], names)
    check("the edited one keeps its fixed id", saved(page, "reading")["name"] == "Read a novel" and saved(page, "reading")["rules"] == [{"from": "2026-12-26", "due": {"kind": "weekly", "n": 5}, "target": None}], saved(page, "reading"))
    page.reload()
    check("the offer does not come back", offer.is_hidden() and page.locator("#discs .disc").count() == 2)

    page, errs2 = open_page(browser, http, [], size=(390, 844))
    page.click("#start")
    check("on a phone, Start leaves you at the top, with today", page.evaluate("scrollY") == 0 and disc(page, "reading").is_visible(), page.evaluate("scrollY"))
    page, errs3 = open_page(browser, http, [])
    for name in ("Reading", "CAT prep", "Studying", "Workout"):
        page.get_by_role("button", name=f"Include {name}").click()
    check("nothing included: Start is off, and says why", page.locator("#start").is_disabled() and page.inner_text("#start") == "Include at least one", page.inner_text("#start"))
    check("no console errors", errs + errs2 + errs3 == [], errs + errs2 + errs3)


def edit(browser, http: str) -> None:
    page, errs = open_page(browser, http, THREE + [STUDY], {"reading": span("2026-12-01", 25)})
    page.evaluate("""list => { localStorage.setItem('studyTracker.v1', '{"sessions":[],"deleted":{}}'); Trak.store.write(s => { for (const d of list) Trak.store.setAuto(s, 'study', d, { app: 'study', min: 30, target: 25, ids: [d] }); }); }""", span("2026-12-20", 6))
    page.reload()
    before = score(page, "study")
    go(page, "setup")
    press(page, "study", "Edit")
    form = row(page, "study").locator("form")
    form.get_by_label("Minutes").fill("50")
    form.get_by_role("button", name="Save").click()
    check("25 to 50 min: the old ticks stay", score(page, "study") == before and "6 of 25" in before, [before, score(page, "study")])
    check("today asks for 50", said(page, "study") == "0 of 50 min", said(page, "study"))
    check("the form closes and Edit has the focus", form.count() == 0 and page.evaluate("document.activeElement.textContent") == "Edit", page.evaluate("document.activeElement.textContent"))

    press(page, "reading", "Edit")
    form = row(page, "reading").locator("form")
    warn = form.locator(".warn")
    check("no warning while nothing changed", warn.is_hidden())
    week = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    form.get_by_role("button", name="Monday").click()
    check("a new due rule says the count restarts", "starts again today" in warn.inner_text(), warn.inner_text())
    form.get_by_role("button", name="Monday").click()
    check("the old rule again takes the warning back", warn.is_hidden())
    for d in week:
        form.get_by_role("button", name=d).click()
    form.get_by_role("button", name="Save").click()
    check("set days without a day is refused, in words", form.count() == 1 and "Pick at least one day" in warn.inner_text(), warn.inner_text())
    for d in ("Monday", "Saturday"):
        form.get_by_role("button", name=d).click()
    form.get_by_role("button", name="Save").click()
    check("Mon and Sat are saved", saved(page, "reading")["rules"][-1] == {"from": "2026-12-26", "due": {"kind": "days", "days": [1, 6]}, "target": None}, saved(page, "reading"))
    check("the count restarts today", "Starts today" in score(page, "reading"), score(page, "reading"))
    page.keyboard.press("Control+z")
    check("the edit can be undone", "25 of 25" in score(page, "reading") and len(saved(page, "reading")["rules"]) == 1, score(page, "reading"))

    press(page, "cat", "Edit")
    form = row(page, "cat").locator("form")
    form.get_by_label("Name").fill("   ")
    form.get_by_role("button", name="Save").click()
    check("an empty name is not saved", form.count() == 1 and saved(page, "cat")["name"] == "CAT prep")
    form.get_by_label("Name").fill("Something else")
    page.keyboard.press("Escape")
    check("Escape closes the form and saves nothing", form.count() == 0 and saved(page, "cat")["name"] == "CAT prep")
    press(page, "cat", "Edit")
    form.get_by_label("Name").fill("Half typed")
    page.clock.run_for(20 * 3600 * 1000)
    check("a new day does not wipe a half-filled form", page.inner_text("#date") == "Sunday 27 December" and form.get_by_label("Name").input_value() == "Half typed")
    form.get_by_label("Name").press("Enter")
    check("Enter saves", saved(page, "cat")["name"] == "Half typed")
    check("no console errors", errs == [], errs)


def rest(browser, http: str) -> None:
    """Pause for 3 days, and remove for 5: neither may turn into missed days."""
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 25), "cat": span("2026-12-01", 25)})
    go(page, "setup")
    press(page, "reading", "Pause")
    check("a paused habit says so in Setup and under its weeks", "Paused since 26 Dec" in row(page, "reading").inner_text() and "paused since 26 Dec" in score(page, "reading"), [row(page, "reading").inner_text(), score(page, "reading")])
    check("today asks for it no more", said(page, "reading") == "Paused since 26 Dec" and disc(page, "reading").get_attribute("data-s") == "paused" and page.title() == "2 left, trak", [said(page, "reading"), page.title()])
    page.clock.fast_forward(3 * 24 * 3600 * 1000)
    page.clock.run_for(16000)
    check("three days later it is Tuesday", page.inner_text("#date") == "Tuesday 29 December", page.inner_text("#date"))
    press(page, "reading", "Resume")
    check("the three paused days are not counted", "25 of 25" in score(page, "reading") and said(page, "reading") == "Not yet", [score(page, "reading"), said(page, "reading")])
    old = dot(page, "reading", "2026-12-28")
    check("the weeks show them as paused", old.get_attribute("aria-label") == "Mon 28 Dec, paused" and old.get_attribute("data-s") == "paused", old.get_attribute("aria-label"))
    check("CAT prep, not paused, did miss them", "25 of 28" in score(page, "cat"), score(page, "cat"))

    press(page, "cat", "Remove")
    check("a removed habit leaves today and the weeks", disc(page, "cat").count() == 0 and page.locator('#grids .hist[data-key="cat"]').count() == 0)
    check("the toast says the ticks are kept", "ticks are kept" in page.inner_text("#toast"), page.inner_text("#toast"))
    page.click("#undo")
    check("Undo brings it back as it was", "25 of 28" in score(page, "cat"), score(page, "cat"))
    press(page, "cat", "Remove")
    page.reload()
    page.clock.fast_forward(24 * 3600 * 1000)
    page.clock.run_for(16000)
    page.locator("#removed li", has_text="CAT prep").get_by_role("button", name="Bring back").click()
    check("brought back a day later: that day is not missed", "25 of 28" in score(page, "cat"), score(page, "cat"))
    for id in ("reading", "cat", "workout"):
        press(page, id, "Remove")
    go(page, "today")
    check("with every habit removed, the page says what to do", "Setup" in page.inner_text("#none") and page.locator("#offer").is_hidden(), page.inner_text("#today-view"))
    page.click("#first")
    check("and its button opens the form for a new one", page.evaluate("document.activeElement.name") == "name" and page.locator("#new form").count() == 1)
    page.keyboard.type("Half a na")
    go(page, "today")
    page.click("#first")
    page.keyboard.type("me")
    check("a form that is open already keeps what you typed", page.locator("#new [name=name]").input_value() == "Half a name", page.locator("#new").inner_text())
    check("no console errors", errs == [], errs)


def add(browser, http: str) -> None:
    page, errs = open_page(browser, http, THREE)
    go(page, "setup")
    names = ["L" * 200, "Yoga \U0001F9D8\U0001F3FD\u200d\u2640\ufe0f", '<img src=x onerror="window.hit=1">']
    for name in names:
        page.click("#add")
        form = page.locator("#new form")
        form.get_by_label("Name").fill(name)
        form.get_by_role("button", name="Save").click()
    check("the toast names the load", "That makes 5 due on your busiest day" in page.inner_text("#toast"), page.inner_text("#toast"))
    check("the load stays in Setup", "5 are due on your busiest day, plus 4 a week on any days" in page.inner_text("#load"), page.inner_text("#load"))
    shown = page.locator("#habits h3").all_inner_texts()
    check("every name is shown as you typed it", shown[-3:] == names, [x[:40] for x in shown[-3:]])
    go(page, "today")
    text = [page.locator(q).all_text_contents()[-3:] for q in ("#discs .off b", "#grids h3")]
    check("on Today too", text == [names, names], [x[:40] for q in text for x in q])
    check("a name is never run as code", page.evaluate("[window.hit, document.querySelectorAll('main img').length].join()") == ",0")
    long = page.locator("#discs .disc", has_text="L" * 200)
    long.click()
    check("a long name leaves the day readable in the toast", "ticked for Sat 26 Dec" in page.inner_text("#toast") and len(page.inner_text("#toast span")) < 80, page.inner_text("#toast"))
    layout(page, "long names, today")
    go(page, "setup")
    layout(page, "long names, setup")
    press(page, "workout", "Edit")
    row(page, "workout").get_by_role("button", name="Move up").focus()
    page.keyboard.press("Enter")
    keys = page.evaluate("[...document.querySelectorAll('#habits > li')].slice(0, 3).map(e => e.dataset.key).join()")
    check("Move up moves it, and the focus goes with it", keys == "reading,workout,cat" and page.evaluate("document.activeElement.closest('li')?.dataset.key + ' ' + document.activeElement.textContent") == "workout Move up", keys)
    page.keyboard.press("Enter")
    check("at the top, Move up is off and Move down has the focus", row(page, "workout").get_by_role("button", name="Move up").is_disabled() and page.evaluate("document.activeElement.textContent") == "Move down", page.evaluate("document.activeElement.textContent"))
    page.reload()
    check("the order survives a reload", page.evaluate("document.querySelector('#habits > li').dataset.key") == "workout")
    page.set_viewport_size({"width": 360, "height": 740})
    layout(page, "long names, setup 360")
    go(page, "today")
    layout(page, "long names, today 360")
    check("no console errors", errs == [], errs)


def fit(browser, http: str) -> None:
    for scheme, size in (("light", (1920, 1080)), ("dark", (1920, 1080)), ("dark", (360, 740)), ("light", (1200, 800)), ("light", (800, 1000))):
        tag = f"setup {scheme} {size[0]}"
        page, errs = open_page(browser, http, [], scheme=scheme, size=size)
        layout(page, tag + ", first run")
        if SHOTS and size[0] in (1920, 360):
            page.wait_for_timeout(250)
            page.screenshot(path=SHOTS / f"offer-{scheme}-{size[0]}.png", full_page=size[0] == 360)
        page.click("#start")
        go(page, "setup")
        press(page, "workout", "Pause")
        press(page, "study", "Edit")
        press(page, "reading", "Edit")
        row(page, "reading").locator("form").get_by_role("button", name="On any days").click()
        layout(page, tag)
        check(f"{tag}: no console errors", errs == [], errs)
        if SHOTS:
            page.evaluate("document.activeElement.blur()")
            page.wait_for_timeout(250)
            page.screenshot(path=SHOTS / f"setup-{scheme}-{size[0]}.png", full_page=True)
        page.context.close()

    # The two faults of the design round were at 641 and 1121 px: a name broken in two, and a key outside its form.
    page, errs = open_page(browser, http, [])
    every = [(360, 740), (390, 844), (641, 900), (768, 1024), (820, 1180), (1024, 768), (1121, 800), (1280, 720), (1366, 680), (1440, 900), (1920, 950), (2560, 1300)]
    page.get_by_role("button", name="Edit CAT prep").click()
    page.get_by_label("Name").fill("Programming")     # 11 wide letters
    page.get_by_role("button", name="Save").click()
    page.get_by_role("button", name="Edit Studying").click()
    sweep(page, "first run, one form open", every)
    page.click("#start")
    go(page, "setup")
    press(page, "reading", "Remove")
    press(page, "study", "Edit")
    page.click("#add")
    page.locator("#new").get_by_role("button", name="On any days").click()
    sweep(page, "setup, two forms open and one habit removed", every)
    check("no console errors", errs == [], errs)


if __name__ == "__main__":
    run_parts({"first": first, "edit": edit, "rest": rest, "add": add, "fit": fit})
