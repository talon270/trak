"""B4 check: Today and the week board, driven with real clicks and keys on a fixed clock.

Run: python3 tests/browser_today.py          (TRAK_SHOTS=folder saves screenshots)
The clock starts at noon on Saturday 26 December 2026, India time.
"""
from __future__ import annotations

import datetime as dt

from common import SHOTS, check, layout, run_parts

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
NOON = dt.datetime(2026, 12, 26, 12, tzinfo=IST)
DAILY = {"kind": "daily"}


def habit(id: str, name: str, due: dict, start: str = "2026-12-01", source: str | None = None) -> dict:
    return {"id": id, "name": name, "source": source, "rules": [{"from": start, "due": due, "target": None}], "pauses": [], "removed": None}


THREE = [habit("reading", "Reading", DAILY), habit("cat", "CAT prep", DAILY), habit("workout", "Workout", {"kind": "weekly", "n": 4})]


def open_page(browser, url: str, habits: list[dict], done: dict | None = None, now: dt.datetime = NOON, scheme: str = "light", size=(1920, 1080), prepare=None, workers="block"):
    """A page on a fixed clock whose store already holds these habits. Each tick was made at 22:00 on its own day."""
    ctx = browser.new_context(color_scheme=scheme, viewport={"width": size[0], "height": size[1]}, timezone_id="Asia/Kolkata", service_workers=workers)
    if prepare:
        prepare(ctx)
    ctx.set_default_timeout(3000)   # a missing control fails fast
    ctx.set_default_navigation_timeout(15000)   # but a short machine may need longer to load a page
    page = ctx.new_page()
    errs: list[str] = []
    page.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
    page.on("console", lambda m: m.type == "error" and errs.append(m.text))
    page.clock.install(time=now)
    page.goto(url)
    page.evaluate("""([habits, done]) => { const { store, days } = Trak; store.write(s => {
        habits.forEach((h, order) => store.setHabit(s, { ...h, order }));
        for (const [id, list] of Object.entries(done)) for (const d of list) store.setHand(s, id, d, true, days.begin(d) + 18 * 36e5); }); }""", [habits, done or {}])
    page.reload()
    return page, errs


def tile(page, id: str):
    return page.locator(f'#today .slot[data-habit="{id}"]')


def slot(page, id: str, day: str):
    return page.locator(f'#week .slot[data-habit="{id}"][data-day="{day}"]')


def on(loc) -> bool:
    return loc.get_attribute("aria-pressed") == "true"


def hand(page, id: str, day: str):
    return page.evaluate("k => (Trak.store.parse(localStorage['trak.v1']).doc.ticks[k] || {}).hand?.on", f"{id}|{day}")


def span(first: str, n: int) -> list[str]:
    d = dt.date.fromisoformat(first)
    return [str(d + dt.timedelta(i)) for i in range(n)]


def undo(browser, http: str) -> None:
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 25)})
    toast = page.locator("#toast")
    reading = tile(page, "reading")
    reading.click()
    check("a tap ticks", on(reading) and hand(page, "reading", "2026-12-26") is True)
    check("the toast names the habit and the day", "Reading ticked for Sat 26 Dec" in toast.inner_text(), toast.inner_text())
    toast.get_by_role("button", name="Undo").click()
    check("Undo takes it back, on the page and in the store", not on(reading) and hand(page, "reading", "2026-12-26") is None)
    check("Undo closes the toast", toast.is_hidden())
    reading.click()
    page.keyboard.press("Control+z")
    check("Ctrl+Z takes it back", not on(reading) and toast.is_hidden())
    reading.click()
    page.mouse.move(5, 500)
    page.evaluate("document.activeElement.blur()")
    page.clock.run_for(5500)
    check("the toast is there after 5.5 s", toast.is_visible())
    page.clock.run_for(700)
    check("the toast is gone after 6.2 s", toast.is_hidden())
    page.keyboard.press("Control+z")
    check("Ctrl+Z after the toast does nothing", on(reading))
    reading.click()
    check("a second tap unticks", not on(reading) and hand(page, "reading", "2026-12-26") is False)
    toast.hover()
    page.clock.run_for(20000)
    check("the toast waits while the pointer is on it", toast.is_visible())
    page.mouse.move(5, 500)
    toast.get_by_role("button", name="Undo").focus()
    page.clock.run_for(20000)
    check("the toast waits while Undo has the focus", toast.is_visible())
    page.keyboard.press("Enter")
    check("undoing an untick ticks again", on(reading))
    check("the focus goes back to the tile", page.evaluate("document.activeElement.dataset.habit") == "reading", page.evaluate("document.activeElement.outerHTML.slice(0, 80)"))
    old = slot(page, "reading", "2026-12-23")
    old.click()
    page.keyboard.press("Control+z")
    check("undo on an old day does not call it added later", on(old) and "added later" not in page.inner_text("#week"), page.inner_text("#week"))
    reading.click()
    page.click('nav a[href="#/setup"]')
    page.focus("#ring-time")
    page.keyboard.press("Control+z")
    check("Ctrl+Z inside a field belongs to the field", hand(page, "reading", "2026-12-26") is False)
    check("no console errors", errs == [], errs)


def week(browser, http: str) -> None:
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 15) + span("2026-12-17", 9), "cat": span("2026-12-01", 23), "workout": span("2026-12-21", 4)})
    board = page.locator("#week")
    check("the main number: 24 of 25", "24 of 25" in board.inner_text(), board.inner_text())
    check("the board starts on this week", page.inner_text("#h-week").lower() == "this week" and page.locator("#week-now").is_hidden())
    where = "document.querySelector('#week-earlier').getBoundingClientRect().left"
    before = page.evaluate(where)
    page.click("#week-earlier")
    check("Earlier stays under the pointer", abs(page.evaluate(where) - before) < 2, [before, page.evaluate(where)])
    check("Earlier shows last week", page.inner_text("#h-week").lower() == "week of mon 14 dec", page.inner_text("#h-week"))
    wed = slot(page, "reading", "2026-12-16")
    check("a missed day reads as not done", "not done" in (wed.get_attribute("aria-label") or ""), wed.get_attribute("aria-label"))
    wed.click()
    check("last Wednesday is ticked", on(wed) and hand(page, "reading", "2026-12-16") is True)
    check("the toast says it was added later", "Wed 16 Dec, added later" in page.inner_text("#toast"), page.inner_text("#toast"))
    check("the number carries it: 25 of 25, 1 added later", "25 of 25" in board.inner_text() and "1 added later" in board.inner_text(), board.inner_text())
    check("the slot says so aloud", "added later" in (wed.get_attribute("aria-label") or ""), wed.get_attribute("aria-label"))
    page.click("#week-earlier")
    page.click("#week-later")
    check("Later goes one week forward", page.inner_text("#h-week").lower() == "week of mon 14 dec", page.inner_text("#h-week"))
    page.click("#week-now")
    check("Back to this week", slot(page, "reading", "2026-12-26").count() == 1 and page.inner_text("#h-week").lower() == "this week")
    check("tomorrow cannot be ticked", slot(page, "reading", "2026-12-27").is_disabled())
    check("four workouts: it left the list", tile(page, "workout").count() == 0 and "Workout" in page.inner_text("#met") and "4 of 4" in page.inner_text("#met"), page.inner_text("#met"))

    # Nothing by hand on Thu 24 and Fri 25 for either habit: Reading stops on the 25th, so make it stop on the 23rd.
    page, errs2 = open_page(browser, http, THREE, {"reading": span("2026-12-01", 23), "cat": span("2026-12-01", 23)})
    gap = page.locator("#gap")
    check("the gap line names whole empty days", "Nothing ticked on Thu 24 and Fri 25 Dec" in gap.inner_text(), gap.inner_text())
    page.click("#gap-fill")
    at = page.evaluate("[document.activeElement.dataset.habit, document.activeElement.dataset.day].join()")
    check("Fill in goes to the first empty day", at == "reading,2026-12-24", at)
    page.keyboard.press("Space")
    check("a day you fill in leaves the line", "Nothing ticked on Fri 25 Dec" in gap.inner_text(), gap.inner_text())
    page.click("#gap-none")
    check("Nothing to add closes the line", gap.is_hidden() and hand(page, "cat", "2026-12-25") is False)
    page.keyboard.press("Control+z")
    check("and can be undone", gap.is_visible() and hand(page, "cat", "2026-12-25") is None)

    wmf = [habit("gym", "Gym", {"kind": "days", "days": [1, 3, 5]})]
    page, errs3 = open_page(browser, http, wmf, {"gym": ["2026-12-21", "2026-12-23", "2026-12-25"]})
    check("nothing due today is said in words", "Nothing is due today" in page.inner_text("#today-view") and page.locator("#today .slot").count() == 0)
    check("no console errors", errs + errs2 + errs3 == [], errs + errs2 + errs3)


def night(browser, http: str) -> None:
    """Sunday 27 December, 03:58 at night: still Saturday until 04:00."""
    late = dt.datetime(2026, 12, 27, 3, 58, tzinfo=IST)
    page, errs = open_page(browser, http, THREE, now=late)
    reading = tile(page, "reading")
    check("03:58 is still Saturday", "Sat 26 Dec" in page.inner_text("#date"), page.inner_text("#date"))
    reading.click()
    check("a tap at 03:58 lands on Saturday", hand(page, "reading", "2026-12-26") is True)
    page.clock.run_for(180_000)
    check("the open page turns to Sunday by itself", "Sun 27 Dec" in page.inner_text("#date") and not on(reading), page.inner_text("#date"))
    reading.click()
    check("a tap at 04:01 lands on Sunday", hand(page, "reading", "2026-12-27") is True and hand(page, "reading", "2026-12-26") is True)
    check("Saturday keeps its tick on the board", on(slot(page, "reading", "2026-12-26")))

    # The laptop slept: the clock jumps, and no timer has run yet when you tap.
    jump = "h => { const real = Date.now; Date.now = () => real() + h * 36e5; }"
    page, errs2 = open_page(browser, http, THREE, now=dt.datetime(2026, 12, 27, 23, tzinfo=IST))
    page.clock.pause_at(dt.datetime(2026, 12, 27, 23, 1, tzinfo=IST))
    sunday = slot(page, "cat", "2026-12-27")
    tile(page, "cat").click()
    page.evaluate(jump, 10)
    tile(page, "reading").click()
    check("asleep past 04:00: the tap lands on the new day", hand(page, "reading", "2026-12-28") is True and hand(page, "reading", "2026-12-27") is None)
    check("asleep past Sunday: the board shows the new week", slot(page, "reading", "2026-12-28").count() == 1 and sunday.count() == 0)
    page.evaluate(jump, 24)
    tile(page, "reading").click()
    check("asleep: a tap on yesterday's tick changes neither day", hand(page, "reading", "2026-12-28") is True and hand(page, "reading", "2026-12-29") is None)
    page.evaluate(jump, 24)
    slot(page, "cat", "2026-12-28").click()
    check("asleep: a board slot keeps the day written on it", hand(page, "cat", "2026-12-28") is True and hand(page, "cat", "2026-12-30") is None)
    check("no console errors", errs + errs2 == [], errs + errs2)


def tabs(browser, http: str) -> None:
    """Two tabs, 25 ticks each, at the same moment. All 50 must be there."""
    page, errs = open_page(browser, http, THREE)
    other = page.context.new_page()
    other.clock.install(time=NOON)
    other.goto(http)
    # 25 days back from Saturday 26: this week and the three before it, clicked as fast as the page allows.
    burst = """id => { window.finished = (async () => { let n = 0;
        while (n < 25) { for (const b of [...document.querySelectorAll(`#week .slot[data-habit="${id}"]`)].reverse())
            if (n < 25 && !b.disabled) { b.click(); n++; await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); }
          document.querySelector('#week-earlier').click(); } return n; })(); }"""
    page.evaluate(burst, "reading")
    other.evaluate(burst, "cat")
    page.evaluate("window.finished")
    other.evaluate("window.finished")
    page.wait_for_timeout(300)
    kept = page.evaluate("Object.entries(JSON.parse(localStorage['trak.v1']).ticks).filter(([, t]) => t.hand.on).map(([k]) => k.split('|')[0])")
    check("two tabs at once keep all 50 ticks", (kept.count("reading"), kept.count("cat")) == (25, 25), (kept.count("reading"), kept.count("cat")))
    seen = [p.evaluate("Object.values(Trak.store.current().ticks).filter(t => t.hand.on).length") for p in (page, other)]
    check("both tabs show all 50 without a reload", seen == [50, 50], seen)
    check("no console errors", errs == [], errs)


def fit(browser, http: str, views) -> None:
    done = {"reading": span("2026-12-01", 14) + span("2026-12-17", 7), "cat": span("2026-12-03", 21), "workout": ["2026-12-21", "2026-12-23"]}
    four = THREE + [habit("study", "Studying", DAILY, "2026-12-26", "study")]
    for scheme, size, extra in views:
        habits = four + [habit(f"x{i}", f"Habit {i}", DAILY) for i in range(extra)]
        tag = f"{scheme} {size[0]}, {len(habits)} habits"
        page, errs = open_page(browser, http, habits, done, scheme=scheme, size=size)
        slot(page, "reading", "2026-12-22").click() if size[0] == 360 else page.click("#week-earlier")
        if size[0] != 360:
            slot(page, "reading", "2026-12-15").click()
            page.click("#week-now")
        tile(page, "cat").click()
        layout(page, tag)
        tops = page.evaluate("['#h-today', '#h-week', '#gap'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top))")
        check(f"{tag}: the gap line is above the boards", tops[2] < min(tops[:2]) and (size[0] < 1200 or tops[0] == tops[1]), tops)
        high = page.evaluate("""[...document.querySelectorAll('#today .slot')].map(b => {
            const top = b.getBoundingClientRect().top; return Math.round(b.querySelector(b.ariaPressed === 'true' ? '.hang b' : '.face b').getBoundingClientRect().top - top); }).filter(d => d > 24)""")
        check(f"{tag}: each name sits at the top of its tile", high == [], high)
        if size == (1920, 1080) and not extra:
            low = page.evaluate("Math.max(...['#today', '#week'].map(s => document.querySelector(s).getBoundingClientRect().bottom)) / innerHeight")
            check(f"{tag}: the boards reach down the screen", low >= .75, low)
            check(f"{tag}: the page still fits without scrolling", page.evaluate("document.documentElement.scrollHeight") <= 1080, page.evaluate("document.documentElement.scrollHeight"))
        page.evaluate("scrollTo(0, 1e6)")
        hidden = page.evaluate("document.querySelector('#reads').getBoundingClientRect().bottom - document.querySelector('#toast').getBoundingClientRect().top")
        check(f"{tag}: the toast does not cover the end of the page", hidden <= 0, hidden)
        check(f"{tag}: no console errors", errs == [], errs)
        if SHOTS:
            page.evaluate("scrollTo(0, 0)")
            page.wait_for_timeout(300)
            page.screenshot(path=SHOTS / f"today-{scheme}-{size[0]}-{len(habits)}.png", full_page=size[0] == 360)
        page.context.close()   # open pages pile up in memory


if __name__ == "__main__":
    run_parts({"undo": undo, "week": week, "night": night, "tabs": tabs,
               "wide": lambda b, http: fit(b, http, [("light", (1920, 1080), 0), ("dark", (1920, 1080), 0), ("light", (1920, 1080), 8), ("light", (1400, 860), 0)]),
               "narrow": lambda b, http: fit(b, http, [("light", (360, 740), 0), ("dark", (360, 740), 0), ("light", (1280, 720), 0), ("light", (1200, 800), 0), ("light", (1100, 800), 0), ("light", (800, 1000), 0)])})
