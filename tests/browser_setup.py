"""B5 check: starting, adding, editing, pausing and removing habits, driven with real clicks and keys.

Run: python3 tests/browser_setup.py          (TRAK_SHOTS=folder saves screenshots)
"""
from __future__ import annotations

import datetime as dt

from browser_today import DAILY, IST, NOON, THREE, habit, on, open_page, slot, span, tile
from common import SHOTS, check, layout, run_parts

STUDY = {**habit("study", "Studying", DAILY, source="study"), "rules": [{"from": "2026-12-01", "due": DAILY, "target": 25}]}


def saved(page, id: str) -> dict:
    return page.evaluate("id => Trak.store.parse(localStorage['trak.v1']).doc.habits[id]", id)


def row(page, id: str):
    return page.locator(f'#habits > li[data-key="{id}"]')


def press(page, id: str, name: str) -> None:
    row(page, id).get_by_role("button", name=name).click()


def score(page, id: str) -> str:
    return page.locator(f'#week li[data-key="{id}"] .score').text_content() or ""


def go(page, view: str) -> None:
    page.click(f'nav a[href="#/{view}"]')


def first(browser, http: str) -> None:
    page, errs = open_page(browser, http, [])
    offer = page.locator("#offer")
    check("the first run offers four, all ticked", offer.locator("input:checked").count() == 4)
    check("each says why", offer.locator("li .plate").count() == 4 and "Study" in offer.inner_text(), offer.inner_text())
    offer.locator("li", has_text="CAT prep").locator(".pick").first.click()
    offer.locator("li", has_text="Workout").locator(".pick").first.click()
    check("the button counts them", page.inner_text("#start") == "Start with these 2", page.inner_text("#start"))
    offer.locator("li", has_text="Reading").get_by_role("button", name="Edit").click()
    form = offer.locator("form")
    form.get_by_label("Name").fill("Read a novel")
    form.get_by_role("radio", name="Times a week").click()
    form.get_by_label("Times", exact=True).fill("5")
    form.get_by_role("button", name="Save").click()
    check("an offer can be edited before you start", "Read a novel" in offer.inner_text() and "5 a week" in offer.inner_text(), offer.inner_text())
    page.click("#start")
    tiles = page.locator("#today .slot b:visible").all_inner_texts()
    check("only the two you kept are added", [t for t in tiles if t] and page.locator("#today .slot").count() == 2 and page.locator("#today .slot[data-habit=cat]").count() == 0, tiles)
    check("the edited one keeps its fixed id", saved(page, "reading")["name"] == "Read a novel" and saved(page, "reading")["rules"] == [{"from": "2026-12-26", "due": {"kind": "weekly", "n": 5}, "target": None}], saved(page, "reading"))
    page.reload()
    check("the offer does not come back", offer.is_hidden() and page.locator("#today .slot").count() == 2)

    page, errs2 = open_page(browser, http, [])
    for i in range(4):
        page.locator("#offer .pick").nth(i).click()
    check("nothing ticked: Start is off", page.locator("#start").is_disabled())
    check("no console errors", errs + errs2 == [], errs + errs2)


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
    check("today asks for 50", "of 50 min" in (tile(page, "study").text_content() or ""), tile(page, "study").text_content())
    check("the form closes and Edit has the focus", form.count() == 0 and page.evaluate("document.activeElement.textContent") == "Edit", page.evaluate("document.activeElement.textContent"))

    press(page, "reading", "Edit")
    form = row(page, "reading").locator("form")
    note = form.locator(".note")
    check("no warning while nothing changed", note.is_hidden())
    form.get_by_role("radio", name="Set days").click()
    check("a new due rule says the count restarts", "starts again today" in note.inner_text(), note.inner_text())
    form.get_by_role("button", name="Save").click()
    check("set days without a day is refused, in words", form.count() == 1 and "Pick at least one day" in form.inner_text(), form.inner_text())
    for d in ("Mon", "Sat"):
        form.get_by_role("checkbox", name=d).click()
    form.get_by_role("button", name="Save").click()
    check("Mon and Sat are saved", saved(page, "reading")["rules"][-1] == {"from": "2026-12-26", "due": {"kind": "days", "days": [1, 6]}, "target": None}, saved(page, "reading"))
    check("the count restarts today", "starts today" in score(page, "reading"), score(page, "reading"))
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
    check("a new day does not wipe a half-filled form", "Sun 27 Dec" in page.inner_text("#date") and form.get_by_label("Name").input_value() == "Half typed")
    form.get_by_label("Name").press("Enter")
    check("Enter saves", saved(page, "cat")["name"] == "Half typed")
    check("no console errors", errs == [], errs)


def rest(browser, http: str) -> None:
    """Pause for 3 days, and remove for 5: neither may turn into missed days."""
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 25), "cat": span("2026-12-01", 25)})
    go(page, "setup")
    press(page, "reading", "Pause")
    check("a paused habit says so in Setup and on the board", "paused since 26 Dec" in row(page, "reading").inner_text() and "paused since 26 Dec" in score(page, "reading"), [row(page, "reading").inner_text(), score(page, "reading")])
    check("it leaves Today", tile(page, "reading").count() == 0)
    page.clock.fast_forward(3 * 24 * 3600 * 1000)
    page.clock.run_for(16000)
    check("three days later it is Tuesday", "Tue 29 Dec" in page.inner_text("#date"), page.inner_text("#date"))
    press(page, "reading", "Resume")
    check("the three paused days are not counted", "25 of 25" in score(page, "reading") and tile(page, "reading").count() == 1, score(page, "reading"))
    check("the board shows them as paused", (slot(page, "reading", "2026-12-28").get_attribute("aria-label") or "").endswith("paused"), slot(page, "reading", "2026-12-28").get_attribute("aria-label"))
    check("CAT prep, not paused, did miss them", "25 of 28" in score(page, "cat"), score(page, "cat"))

    press(page, "cat", "Remove")
    check("a removed habit leaves both boards", tile(page, "cat").count() == 0 and page.locator('#week li[data-key="cat"]').count() == 0)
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
    shown = page.locator("#habits .name").all_inner_texts()
    check("every name is shown as you typed it", shown[-3:] == names, [x[:40] for x in shown[-3:]])
    go(page, "today")
    text = page.locator("#week .name").all_text_contents()
    check("on the boards too", text[-3:] == names, [x[:40] for x in text[-3:]])
    check("a name is never run as code", page.evaluate("[window.hit, document.querySelectorAll('main img').length].join()") == ",0")
    long = page.locator("#today .slot", has_text="L" * 200)
    long.click()
    check("a long name leaves the day readable in the toast", "ticked for Sat 26 Dec" in page.inner_text("#toast") and len(page.inner_text("#toast span")) < 80, page.inner_text("#toast"))
    layout(page, "long names, today")
    go(page, "setup")
    layout(page, "long names, setup")
    page.locator('#habits > li[data-key="workout"]').get_by_role("button", name="Up").focus()
    page.keyboard.press("Enter")
    keys = page.evaluate("[...document.querySelectorAll('#habits > li')].slice(0, 3).map(e => e.dataset.key).join()")
    check("Up moves it, and the focus goes with it", keys == "reading,workout,cat" and page.evaluate("document.activeElement.closest('li')?.dataset.key + ' ' + document.activeElement.textContent") == "workout Up", keys)
    page.keyboard.press("Enter")
    check("at the top, Up is off and Down has the focus", row(page, "workout").get_by_role("button", name="Up").is_disabled() and page.evaluate("document.activeElement.textContent") == "Down", page.evaluate("document.activeElement.textContent"))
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
        row(page, "reading").locator("form").get_by_role("radio", name="Set days").click()
        layout(page, tag)
        check(f"{tag}: no console errors", errs == [], errs)
        if SHOTS:
            page.evaluate("document.activeElement.blur()")
            page.wait_for_timeout(250)
            page.screenshot(path=SHOTS / f"setup-{scheme}-{size[0]}.png", full_page=True)
        page.context.close()


if __name__ == "__main__":
    run_parts({"first": first, "edit": edit, "rest": rest, "add": add, "fit": fit})
