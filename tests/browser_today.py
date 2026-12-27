"""B4 and B10 check: Today and its five weeks, driven with real clicks and keys on a fixed clock.

Run: python3 tests/browser_today.py          (TRAK_SHOTS=folder saves screenshots)
The clock starts at noon on Saturday 26 December 2026, India time.
"""
from __future__ import annotations

import datetime as dt

from common import SHOTS, check, layout, run_parts, sweep

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
NOON = dt.datetime(2026, 12, 26, 12, tzinfo=IST)
DAILY = {"kind": "daily"}


def habit(id: str, name: str, due: dict, start: str = "2026-12-01", source: str | None = None) -> dict:
    return {"id": id, "name": name, "source": source, "rules": [{"from": start, "due": due, "target": None}], "pauses": [], "removed": None}


THREE = [habit("reading", "Reading", DAILY), habit("cat", "CAT prep", DAILY), habit("workout", "Workout", {"kind": "weekly", "n": 4})]


def open_page(browser, url: str, habits: list[dict], done: dict | None = None, now: dt.datetime = NOON, scheme: str = "light", size=(1920, 1080), prepare=None, workers="block", **device):
    """A page on a fixed clock whose store already holds these habits. Each tick was made at 22:00 on its own day."""
    ctx = browser.new_context(color_scheme=scheme, viewport={"width": size[0], "height": size[1]}, timezone_id="Asia/Kolkata", service_workers=workers, **device)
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


def disc(page, id: str):
    return page.locator(f'#discs .disc[data-habit="{id}"]')


def dot(page, id: str, day: str):
    return page.locator(f'#grids .dot[data-habit="{id}"][data-day="{day}"]')


def said(page, id: str) -> str:
    """The line in a disc, under the name."""
    return disc(page, id).locator(".off small").text_content() or ""


def score(page, id: str) -> str:
    """The count under a grid and the line under it: '24 of 25 days | Since 1 Dec'. While you point at a day, that line names the day instead."""
    grid = page.locator(f'#grids .hist[data-key="{id}"]')
    return f"{grid.locator('.count').text_content()} | {grid.get_attribute('data-note')}"


def bars(page):
    """The lines on top about a source or the cloud, without the one about empty days."""
    return page.locator('#lines > li:not([data-key^="gap"])')


def says(page) -> str:
    """Every line about a source or the cloud, on top or at the foot."""
    return " | ".join(page.locator("#lines > li, #status li").all_text_contents())


def on(loc) -> bool:
    return loc.get_attribute("aria-pressed") == "true"


def hand(page, id: str, day: str):
    return page.evaluate("k => (Trak.store.parse(localStorage['trak.v1']).doc.ticks[k] || {}).hand?.on", f"{id}|{day}")


def at(page) -> str:
    return page.evaluate("[document.activeElement.dataset.habit, document.activeElement.dataset.day].join()")


def focused(page) -> str:
    """What has the keyboard, in words. A button that goes away takes the focus with it, unless something else is given it."""
    return page.evaluate("(e => e === document.body ? 'lost' : e.id || e.ariaLabel || e.textContent || e.type)(document.activeElement)")


def enter(loc) -> str:
    """Presses it with the keyboard alone, and says what has the focus then."""
    loc.press("Enter")
    return focused(loc.page)


def span(first: str, n: int) -> list[str]:
    d = dt.date.fromisoformat(first)
    return [str(d + dt.timedelta(i)) for i in range(n)]


def undo(browser, http: str) -> None:
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 25)})
    toast = page.locator("#toast")
    reading = disc(page, "reading")
    check("three are left, and the tab says so", page.title() == "3 left, trak", page.title())
    reading.click()
    check("a tap ticks", on(reading) and hand(page, "reading", "2026-12-26") is True)
    check("its dot, its count and the tab follow", dot(page, "reading", "2026-12-26").get_attribute("data-s") == "done" and "26 of 26 days" in score(page, "reading") and page.title() == "2 left, trak", [score(page, "reading"), page.title()])
    check("the toast names the habit and the day", "Reading ticked for Sat 26 Dec" in toast.inner_text(), toast.inner_text())
    toast.get_by_role("button", name="Undo").click()
    check("Undo takes it back, on the page and in the store", not on(reading) and hand(page, "reading", "2026-12-26") is None and "25 of 25 days" in score(page, "reading"))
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
    check("the focus goes back to the disc", page.evaluate("document.activeElement.matches('.disc[data-habit=reading]')"), page.evaluate("document.activeElement.outerHTML.slice(0, 80)"))
    old = dot(page, "reading", "2026-12-23")
    old.click()
    page.keyboard.press("Control+z")
    check("undo on an old day does not call it added later", on(old) and old.get_attribute("data-s") == "done" and "added later" not in page.inner_text("#weeks"), page.inner_text("#weeks"))
    dot(page, "cat", "2026-12-26").click()
    check("today's dot is the same tick as its disc", on(disc(page, "cat")) and hand(page, "cat", "2026-12-26") is True)
    reading.click()
    page.click('nav a[href="#/setup"]')
    page.focus("#ring-time")
    page.keyboard.press("Control+z")
    check("Ctrl+Z inside a field belongs to the field", hand(page, "reading", "2026-12-26") is False)
    check("no console errors", errs == [], errs)


def weeks(browser, http: str) -> None:
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 15) + span("2026-12-17", 9), "cat": span("2026-12-01", 23), "workout": span("2026-12-21", 4)})
    label = page.locator("#grids .hist").first.locator(".axis span")
    check("the main number: 24 of 25", score(page, "reading") == "24 of 25 days | Since 1 Dec", score(page, "reading"))
    check("the grids end on this week", label.last.text_content() == "This week" and page.text_content("#span") == "23 Nov to 26 Dec" and page.locator("#later").is_hidden(), page.text_content("#span"))
    wed = dot(page, "reading", "2026-12-16")
    check("a missed day reads as not done", (wed.get_attribute("aria-label") or "") == "Wed 16 Dec, not done", wed.get_attribute("aria-label"))
    wed.click()
    check("last Wednesday is ticked", on(wed) and hand(page, "reading", "2026-12-16") is True)
    check("the toast says it was added later", "Wed 16 Dec, added later" in page.inner_text("#toast"), page.inner_text("#toast"))
    check("the number carries it: 25 of 25, 1 added later", score(page, "reading") == "25 of 25 days | Since 1 Dec, 1 added later", score(page, "reading"))
    check("the dot says so aloud, and is drawn in its own way", "added later" in (wed.get_attribute("aria-label") or "") and wed.get_attribute("data-s") == "late", wed.get_attribute("aria-label"))
    note = page.locator('#grids .hist[data-key="reading"] .note')
    check("the line under the grid names the day you point at", note.inner_text() == "Wed 16 Dec: done, added later", note.inner_text())
    page.evaluate("document.activeElement.blur()")
    page.mouse.move(5, 5)
    check("and goes back to the count when you leave", note.inner_text() == "Since 1 Dec, 1 added later", note.inner_text())

    where = "(({ left, top }) => [left, top])(document.querySelector('#earlier').getBoundingClientRect())"
    before = page.evaluate(where)
    page.click("#earlier")
    check("Earlier stays under the pointer", max(abs(a - b) for a, b in zip(page.evaluate(where), before)) < 2, [before, page.evaluate(where)])
    check("Earlier shows the five weeks before", page.text_content("#span") == "19 Oct to 22 Nov" and label.first.text_content() == "19 Oct" and label.last.text_content() == "16 Nov", page.text_content("#span"))
    check("the count is then about those weeks", score(page, "reading") == "0 done | In these five weeks", score(page, "reading"))
    page.click("#earlier")
    page.click("#later")
    check("Later goes five weeks forward", page.text_content("#span") == "19 Oct to 22 Nov", page.text_content("#span"))
    page.click("#later")
    check("and back to this week", dot(page, "reading", "2026-12-26").count() == 1 and label.last.text_content() == "This week" and page.locator("#later").is_hidden())
    check("the focus is not lost with the button", page.evaluate("document.activeElement.id") == "earlier", page.evaluate("document.activeElement.id"))
    check("tomorrow cannot be ticked", dot(page, "reading", "2026-12-27").is_disabled())
    check("four workouts: today asks for no more", said(page, "workout") == "4 of 4 this week" and disc(page, "workout").get_attribute("data-s") == "free" and page.title() == "2 left, trak", [said(page, "workout"), page.title()])
    disc(page, "workout").click()
    check("a fifth still counts for its week", hand(page, "workout", "2026-12-26") is True and said(page, "workout") == "5 of 4 this week", said(page, "workout"))

    # Nothing by hand on Thu 24 and Fri 25 for either habit: Reading stops on the 25th, so make it stop on the 23rd.
    page, errs2 = open_page(browser, http, THREE, {"reading": span("2026-12-01", 23), "cat": span("2026-12-01", 23)})
    gap = page.locator("#lines")
    check("the gap line names whole empty days", "Nothing ticked on Thu 24 and Fri 25 Dec" in gap.inner_text(), gap.inner_text())
    page.get_by_role("button", name="Fill in").click()
    check("Fill in goes to the first empty day", at(page) == "reading,2026-12-24", at(page))
    check("and you can see which day that is", page.evaluate("document.activeElement.matches(':focus-visible')"))
    page.keyboard.press("Space")
    check("a day you fill in leaves the line", "Nothing ticked on Fri 25 Dec" in gap.inner_text(), gap.inner_text())
    page.get_by_role("button", name="Nothing to add").click()
    check("Nothing to add closes the line", gap.is_hidden() and hand(page, "cat", "2026-12-25") is False)
    page.keyboard.press("Control+z")
    check("and can be undone", gap.is_visible() and hand(page, "cat", "2026-12-25") is None)
    page.click("#earlier")
    here = [enter(page.get_by_role("button", name="Nothing to add")), enter(page.locator("#undo"))]
    check("by keyboard, the focus goes on to the discs, and back to the line with Undo", here == ["Reading today: Not yet", "Fill in"], here)
    page.get_by_role("button", name="Fill in").click()
    check("Fill in comes back from older weeks", at(page) == "reading,2026-12-25" and page.locator("#later").is_hidden(), at(page))

    wmf = [habit("gym", "Gym", {"kind": "days", "days": [1, 3, 5]})]
    page, errs3 = open_page(browser, http, wmf, {"gym": ["2026-12-21", "2026-12-23", "2026-12-25"]})
    check("nothing due today is said in words", said(page, "gym") == "Not due today" and page.title() == "trak", [said(page, "gym"), page.title()])

    # 4 a week until Wednesday 23, every day since.
    left = {**wmf[0], "rules": [{"from": "2026-12-01", "due": THREE[2]["rules"][0]["due"], "target": None}, {"from": "2026-12-23", "due": DAILY, "target": None}]}
    page, errs4 = open_page(browser, http, [left], {"gym": ["2026-12-15", "2026-12-21"]})
    lines = []
    for day in ("2026-12-15", "2026-12-21"):
        dot(page, "gym", day).hover()
        lines.append(page.inner_text("#grids .note"))
    check("a day names the count of its week, but not in a week where 4 a week ended", lines == ["Tue 15 Dec: done. 1 of 4 that week", "Mon 21 Dec: done"], lines)
    check("no console errors", errs + errs2 + errs3 + errs4 == [], errs + errs2 + errs3 + errs4)


def keys(browser, http: str) -> None:
    """The grids by keyboard, and what moves on the page."""
    page, errs = open_page(browser, http, THREE, {"reading": span("2026-12-01", 25)})
    check("nothing moves on load", page.evaluate("document.getAnimations().length") == 0)
    dot(page, "reading", "2026-12-26").focus()
    for key in ("ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowDown"):   # the first and the last have nowhere to go
        page.keyboard.press(key)
    check("the arrow keys walk by day and by week, and stop at today", at(page) == "reading,2026-12-25", at(page))
    check("the line under the grid names the day you stand on", page.inner_text('#grids .hist[data-key="reading"] .note') == "Fri 25 Dec: done", page.inner_text('#grids .hist[data-key="reading"] .note'))
    page.keyboard.press("Space")
    check("Space takes that day back, and the focus stays", at(page) == "reading,2026-12-25" and hand(page, "reading", "2026-12-25") is False, at(page))
    page.keyboard.press("Tab")
    check("one Tab leaves the grid", at(page) == "cat,2026-12-26" and page.locator("#grids .dot[tabindex='0']").count() == 3, at(page))
    page.keyboard.press("Shift+Tab")
    check("and comes back to the day you were at", at(page) == "reading,2026-12-25", at(page))
    disc(page, "cat").click()
    moving = page.evaluate("document.getAnimations().map(a => a.effect.getTiming().duration)")
    check("a press moves, for 420 ms at most", moving and max(moving) <= 420, moving)
    page.wait_for_timeout(600)
    page.evaluate("Trak.ui.render()")
    check("a redraw that is not yours moves nothing", page.evaluate("document.getAnimations().length") == 0)
    check("no console errors", errs == [], errs)


def night(browser, http: str) -> None:
    """Sunday 27 December, 03:58 at night: still Saturday until 04:00."""
    late = dt.datetime(2026, 12, 27, 3, 58, tzinfo=IST)
    page, errs = open_page(browser, http, THREE, now=late)
    reading = disc(page, "reading")
    check("03:58 is still Saturday, and the page says until when", page.inner_text("#date") == "Saturday 26 December until 04:00", page.inner_text("#date"))
    reading.click()
    check("a tap at 03:58 lands on Saturday", hand(page, "reading", "2026-12-26") is True)
    page.clock.run_for(180_000)
    check("the open page turns to Sunday by itself", page.inner_text("#date") == "Sunday 27 December" and not on(reading), page.inner_text("#date"))
    reading.click()
    check("a tap at 04:01 lands on Sunday", hand(page, "reading", "2026-12-27") is True and hand(page, "reading", "2026-12-26") is True)
    check("Saturday keeps its tick in the grid", on(dot(page, "reading", "2026-12-26")))

    page, errs3 = open_page(browser, http, THREE, now=dt.datetime(2026, 12, 26, 23, 58, tzinfo=IST))
    before = page.inner_text("#date")
    page.clock.run_for(180_000)
    check("a page open at midnight says it by itself", before == "Saturday 26 December" and page.inner_text("#date") == "Saturday 26 December until 04:00", [before, page.inner_text("#date")])

    # The laptop slept: the clock jumps, and no timer has run yet when you tap.
    jump = "h => { const real = Date.now; Date.now = () => real() + h * 36e5; }"
    page, errs2 = open_page(browser, http, THREE, now=dt.datetime(2026, 12, 27, 23, tzinfo=IST))
    page.clock.pause_at(dt.datetime(2026, 12, 27, 23, 1, tzinfo=IST))
    oldest = dot(page, "cat", "2026-11-23")
    check("on Sunday the grids start on 23 November", oldest.count() == 1)
    disc(page, "cat").click()
    page.evaluate(jump, 10)
    disc(page, "reading").click()
    check("asleep past 04:00: the tap lands on the new day", hand(page, "reading", "2026-12-28") is True and hand(page, "reading", "2026-12-27") is None)
    check("asleep past Sunday: the grids show the new week", dot(page, "reading", "2026-12-28").count() == 1 and dot(page, "reading", "2027-01-03").count() == 1 and oldest.count() == 0)
    page.evaluate(jump, 24)
    disc(page, "reading").click()
    check("asleep: a tap on yesterday's tick changes neither day", hand(page, "reading", "2026-12-28") is True and hand(page, "reading", "2026-12-29") is None)
    page.evaluate(jump, 24)
    dot(page, "cat", "2026-12-28").click()
    check("asleep: a dot keeps the day written on it", hand(page, "cat", "2026-12-28") is True and hand(page, "cat", "2026-12-30") is None)
    check("no console errors", errs + errs2 + errs3 == [], errs + errs2 + errs3)


def tabs(browser, http: str) -> None:
    """Two tabs, 25 ticks each, at the same moment. All 50 must be there."""
    page, errs = open_page(browser, http, THREE)
    other = page.context.new_page()
    other.clock.install(time=NOON)
    other.goto(http)
    # 25 days back from Saturday 26, clicked as fast as the page allows.
    burst = """id => { window.finished = (async () => { let n = 0;
        for (const b of [...document.querySelectorAll(`#grids .dot[data-habit="${id}"]:enabled`)].slice(-25).reverse()) {
          b.click(); n++; await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); }
        return n; })(); }"""
    page.evaluate(burst, "reading")
    other.evaluate(burst, "cat")
    clicked = [p.evaluate("window.finished") for p in (page, other)]
    page.wait_for_timeout(300)
    kept = page.evaluate("Object.entries(JSON.parse(localStorage['trak.v1']).ticks).filter(([, t]) => t.hand.on).map(([k]) => k.split('|')[0])")
    check("two tabs at once keep all 50 ticks", clicked == [25, 25] and (kept.count("reading"), kept.count("cat")) == (25, 25), (clicked, kept.count("reading"), kept.count("cat")))
    seen = [p.evaluate("Object.values(Trak.store.current().ticks).filter(t => t.hand.on).length") for p in (page, other)]
    check("both tabs show all 50 without a reload", seen == [50, 50], seen)
    check("no console errors", errs == [], errs)


# The box of the disc, and of the seven rings of its first week.
OVER = """[...document.querySelectorAll('#discs .disc')].map((d, i) => { const a = d.getBoundingClientRect(), row = [...document.querySelectorAll('#grids .dots')][i].getBoundingClientRect(), side = row.width / 7 * .11;
    return Math.max(Math.abs(a.left - row.left - side), Math.abs(a.right - row.right + side)); })"""
UNDER_TOAST = """what => { const t = document.querySelector('#toast').getBoundingClientRect(); return [...document.querySelectorAll(what)].filter(e => e.checkVisibility()).map(e => [e.ariaLabel || e.textContent, e.getBoundingClientRect()])
    .filter(([, b]) => b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top).map(([n]) => n); }"""


def fit(browser, http: str, views) -> None:
    done = {"reading": span("2026-12-01", 14) + span("2026-12-17", 7), "cat": span("2026-12-03", 21), "workout": ["2026-12-21", "2026-12-23"]}
    four = THREE + [habit("study", "Studying", DAILY, "2026-12-26", "study")]
    for scheme, size, extra in views:
        habits = four + [habit(f"x{i}", f"Habit {i}", DAILY) for i in range(extra)]
        tag, phone = f"{scheme} {size[0]}, {len(habits)} habits", size[0] <= 640
        page, errs = open_page(browser, http, habits, done, scheme=scheme, size=size)
        dot(page, "reading", "2026-12-15").click()
        disc(page, "cat").click()
        layout(page, tag)
        tops = page.evaluate("['#lines', '#today', '#weeks', '.foot'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top))")
        check(f"{tag}: what needs an answer is on top, then today, then the weeks", page.locator("#lines > li").count() == 1 and tops == sorted(tops), tops)
        if not phone and not extra:
            off = page.evaluate(OVER)
            check(f"{tag}: each disc stands exactly over its own weeks", max(off) < 1.5, off)
        if size[1] >= 1080 and not extra:
            low = page.evaluate("document.querySelector('#weeks').getBoundingClientRect().bottom / innerHeight")
            check(f"{tag}: the page reaches down the screen", low >= .75, low)
            high = page.evaluate("document.documentElement.scrollHeight")
            check(f"{tag}: and still fits without scrolling", high <= size[1], high)
        page.evaluate("scrollTo(0, 1e6)")
        page.wait_for_timeout(50)
        under = page.evaluate(UNDER_TOAST, "#page :is(li, p, button, a)" if phone else "#page :is(button, a)")
        check(f"{tag}: at the end of the page the toast covers {'nothing' if phone else 'no control'}", under == [], under)
        check(f"{tag}: no console errors", errs == [], errs)
        if SHOTS:
            page.evaluate("scrollTo(0, 0)")
            page.wait_for_timeout(500)
            page.screenshot(path=SHOTS / f"today-{scheme}-{size[0]}-{len(habits)}.png", full_page=phone)
        page.context.close()   # open pages pile up in memory


# n habits, with 34 days behind them. The names are as long and as awkward as real ones get.
HABITS = """n => { const { store, habits, days, ui } = Trak, ago = i => days.addDays(days.today(), -i);
  const names = ['Reading', 'Morning pages and stretching', 'Practise', 'Antidisestablishmentarianism', 'Water', 'No phone after ten at night', 'Sleep', 'Photography', 'Walk'];
  const dues = [{ kind: 'daily' }, { kind: 'days', days: [1, 3, 5] }, { kind: 'weekly', n: 3 }];
  store.write(s => { s.habits = {}; s.ticks = {}; for (let i = 0; i < n; i++) store.setHabit(s, habits.create({ name: names[i], source: null, due: dues[i % 3], target: null }, ago(40), i));
    for (const h of Object.values(s.habits)) for (let d = 1; d < 35; d++) if ((d * 7 + h.order * 3) % 5) store.setHand(s, h.id, ago(d), true, days.begin(ago(d)) + 4e7); });
  ui.render(); }"""
# What the dots say, counted without the app's own score(): days done, and days done or missed, in the last 30. A tick on a day the habit does not ask for is extra.
DOTS = """() => [...document.querySelectorAll('.hist')].filter(li => !li.textContent.includes('session')).map(li => {
  const from = Trak.days.addDays(Trak.days.today(), -29), { days } = Trak.store.current().habits[li.dataset.key].rules[0].due;
  const dots = [...li.querySelectorAll('.dot')].filter(d => d.dataset.day >= from && (!days || days.includes(Trak.days.weekday(d.dataset.day)))), on = dots.filter(d => d.ariaPressed === 'true').length;
  return [li.querySelector('.count').textContent, `${on} of ${on + dots.filter(d => d.dataset.s === 'open' && !('today' in d.dataset)).length} days`]; }).filter(([a, b]) => a !== b)"""


def sizes(browser, http: str) -> None:
    """One to nine habits, from a small phone to a large screen."""
    page, errs = open_page(browser, http, [])
    for n in (1, 2, 3, 4, 5, 6, 7, 9):
        page.evaluate(HABITS, n)
        wrong = page.evaluate(DOTS)
        check(f"{n} habits: each count is what its dots show", wrong == [], wrong)
        sweep(page, f"{n} habits", [(360, 740), (1024, 768), (1366, 680), (1920, 950)] if n != 4 else [(360, 740), (390, 844), (641, 900), (820, 1180), (1024, 768), (1121, 800), (1366, 680), (1440, 900), (1920, 950), (2560, 1300)])
        for w, h in ((1920, 1080), (2560, 1440)) if n <= 5 else ():
            page.set_viewport_size({"width": w, "height": h})
            page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
            high = page.evaluate("document.documentElement.scrollHeight")
            check(f"{n} habits: Today fits a {w}x{h} screen", high <= h, high)
    page.context.close()

    page, errs2 = open_page(browser, http, THREE, size=(1024, 768), is_mobile=True, has_touch=True)
    layout(page, "a tablet under a finger")
    disc(page, "cat").tap()
    check("a finger ticks", on(disc(page, "cat")))
    check("no console errors", errs + errs2 == [], errs + errs2)


if __name__ == "__main__":
    run_parts({"undo": undo, "weeks": weeks, "keys": keys, "night": night, "tabs": tabs, "sizes": sizes,
               "wide": lambda b, http: fit(b, http, [("light", (1920, 1080), 0), ("dark", (1920, 1080), 0), ("light", (1920, 1080), 8), ("light", (1400, 860), 0)]),
               "narrow": lambda b, http: fit(b, http, [("light", (360, 740), 0), ("dark", (360, 740), 0), ("light", (1280, 720), 0), ("light", (1200, 800), 0), ("light", (1100, 800), 0), ("light", (800, 1000), 0)])})
