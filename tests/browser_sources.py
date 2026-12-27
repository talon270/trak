"""B6 check: ticks that come from Study and Helth, from this browser and from a stand-in for their cloud rows.

Run: python3 tests/browser_sources.py          (TRAK_SHOTS=folder saves screenshots)
"""
from __future__ import annotations

import datetime as dt
import json

from browser_today import DAILY, IST, NOON, habit, hand, on, open_page, slot, tile
from common import SHOTS, check, layout, run_parts
from fake_supabase import EMAIL, PASSWORD, UID, FakeSupabase

STUDY = {**habit("study", "Studying", DAILY, source="study"), "rules": [{"from": "2026-12-01", "due": DAILY, "target": 25}]}
WORKOUT = habit("workout", "Workout", {"kind": "weekly", "n": 4}, source="helth")
READING = habit("reading", "Reading", DAILY)


def ms(day: int, h: int, m: int = 0) -> int:
    return int(dt.datetime(2026, 12, day, h, m, tzinfo=IST).timestamp() * 1000)


def block(id: str, start: int, minutes: int) -> dict:
    return {"id": id, "dayKey": "2026-12-26", "code": "CSD101", "label": "Private label", "startedAt": start, "endedAt": start + minutes * 60000, "minutes": minutes, "source": "pomodoro", "note": "private note", "editedAt": start}


def lift(id: str, start: int, day: str) -> dict:
    return {"id": id, "dateISO": dt.datetime.fromtimestamp(start / 1000, dt.UTC).isoformat().replace("+00:00", "Z"), "dayKey": day, "completed": True, "notes": "private note"}


def put(page, key: str, value: dict) -> None:
    page.evaluate("([k, v]) => localStorage.setItem(k, JSON.stringify(v))", [key, value])


def reads(page) -> str:
    return " | ".join(page.locator("#unread li, #reads li").all_text_contents())


def settle(page) -> None:
    """Time for another tab's change to arrive, or for the first read."""
    page.clock.run_for(1000)
    page.wait_for_timeout(250)


def again(page) -> None:
    """What coming back to the tab does, until that read is over. read() gives back the one that is running."""
    page.evaluate("() => { dispatchEvent(new Event('focus')); return Trak.ui.read(); }")


def send(page, password: str) -> None:
    page.get_by_label("Password").fill(password)
    page.get_by_role("button", name="Sign in").click()
    page.locator("#cloud .note:visible").or_(page.get_by_text("Signed in as")).first.wait_for()
    page.evaluate("Trak.ui.read()")


def sign_in(page, password: str = PASSWORD) -> None:
    page.click('nav a[href="#/setup"]')
    page.get_by_label("Email").fill(EMAIL)
    send(page, password)


def here(browser, http: str) -> None:
    """Both apps in the same browser, no cloud at all."""
    page, errs = open_page(browser, http, [STUDY, WORKOUT, READING])
    settle(page)
    check("with neither app here, the page says so", "Study not read: not in this browser" in reads(page) and "Helth not read" in reads(page), reads(page))
    check("and past days are not called missed", slot(page, "study", "2026-12-24").get_attribute("data-state") == "unread", slot(page, "study", "2026-12-24").get_attribute("data-state"))
    check("the tile does not claim 0 minutes", "Study not read today" in (tile(page, "study").text_content() or ""), tile(page, "study").text_content())
    check("nor days left to train", "0 of 4 this week, Helth not read today" in (tile(page, "workout").text_content() or ""), tile(page, "workout").text_content())
    check("they show a question mark", "24?" in (slot(page, "study", "2026-12-24").text_content() or ""))

    app = page.context.new_page()      # Study and Helth, open in another tab
    app.goto(http.replace("index.html", "icons/icon.svg"))
    study = {"sessions": [block("a", ms(26, 9), 10)], "deleted": {}, "settings": {"secret": 1}}
    helth = {"sessions": [lift("w1", ms(25, 18), "2026-12-25"), lift("w2", ms(26, 11), "2026-12-24")]}
    put(app, "studyTracker.v1", study)
    put(app, "ironframe.state.v1", helth)
    settle(page)
    study_tile, text = tile(page, "study"), lambda id: tile(page, id).text_content() or ""
    check("10 minutes in Study show at once, and give no tick", "10 of 25 min" in text("study") and not on(study_tile), text("study"))
    check("the line gives the time and the place", "Study read 12:00, this browser" in reads(page), reads(page))
    check("a workout ticks its day", on(slot(page, "workout", "2026-12-25")))
    check("a workout typed in later ticks its training day", on(slot(page, "workout", "2026-12-24")) and not on(slot(page, "workout", "2026-12-26")))
    check("read days without study are now missed", slot(page, "study", "2026-12-24").get_attribute("data-state") == "missed")

    study["sessions"].append(block("b", ms(26, 11, 30), 15))
    put(app, "studyTracker.v1", study)
    settle(page)
    check("15 more, and it ticks itself", on(study_tile))
    check("the proof is printed: minutes, app, time", "25 min · Study · 09:00" in text("study"), text("study"))
    check("nothing pops up for an automatic tick", page.locator("#toast").is_hidden())
    study_tile.click()
    again(page)
    check("your untick holds when Study is read again", not on(study_tile) and hand(page, "study", "2026-12-26") is False)
    check("and the tile says why it is open", "Unticked by you" in text("study") and study_tile.get_attribute("data-part") is None, text("study"))
    page.keyboard.press("Control+z")
    check("undo gives the tick back to Study's proof", on(study_tile) and "25 min · Study" in text("study"), text("study"))

    study["sessions"], study["deleted"] = [], {"a": ms(26, 12), "b": ms(26, 12)}
    put(app, "studyTracker.v1", study)
    settle(page)
    check("deleted in Study: the tick stays and says so", on(study_tile) and "no longer in Study" in text("study") and "1 no longer in Study" in page.locator('#week li[data-key="study"]').inner_text(), text("study"))
    put(app, "studyTracker.v1", {"sessions": [{"id": "c", "began": ms(26, 12), "mins": 30}]})
    settle(page)
    check("a changed shape is a red line, not zero minutes", "Study not read since 12:00: its data has changed" in reads(page) and page.locator("#unread .tag").count() == 1, reads(page))
    same = app.evaluate("[localStorage['studyTracker.v1'], localStorage['ironframe.state.v1']]")
    check("neither app's data was touched", json.loads(same[0])["sessions"][0]["id"] == "c" and json.loads(same[1]) == helth, same)
    kept = page.evaluate("JSON.stringify({ ...localStorage, 'studyTracker.v1': 0, 'ironframe.state.v1': 0 })")
    check("no note or label is copied", "rivate" not in kept and "secret" not in kept, kept[:200])
    check("no console errors", errs == [], errs)


def cloud(browser, http: str) -> None:
    fake = FakeSupabase()
    fake.rows = {
        "study_state": {"updated_at": "2026-12-26T06:00:00Z", "data": {"sessions": [block("p1", ms(26, 7), 30), block("p2", ms(24, 9), 40), block("x", ms(23, 9), 60)], "deleted": {}, "settings": {"theme": "x"}}},
        "wellness_state": {"rev": 7, "doc": {"logs": {"sleep": "private"}, "ironframe": {"sessions": [lift("w1", ms(23, 18), "2026-12-23")], "measurements": "private"}}},
    }
    page, errs = open_page(browser, http, [STUDY, WORKOUT, READING], prepare=fake.attach)
    settle(page)
    check("nothing is asked before you sign in", fake.log == [], fake.log)
    sign_in(page, "wrong")
    check("a wrong password is said in words", "do not match" in page.inner_text("#cloud"), page.inner_text("#cloud"))
    send(page, PASSWORD)
    check("signed in, by name", f"Signed in as {EMAIL}" in page.inner_text("#cloud"), page.inner_text("#cloud"))
    page.click('nav a[href="#/today"]')
    check("a session from the phone ticks today", on(tile(page, "study")) and "30 min · Study · 07:00" in (tile(page, "study").text_content() or ""), tile(page, "study").text_content())
    check("and the earlier days", on(slot(page, "study", "2026-12-24")) and on(slot(page, "workout", "2026-12-23")))
    check("the line says cloud", "Study read 12:00, cloud" in reads(page), reads(page))
    data = [x for x in fake.log if "/rest/" in x[1]]
    want = {f"/rest/v1/study_state?select={s}&user_id=eq.{UID}&limit=1" for s in ("updated_at", "updated_at,sessions:data->sessions,deleted:data->deleted")} | \
           {f"/rest/v1/wellness_state?select={s}&user_id=eq.{UID}&limit=1" for s in ("rev", "rev,sessions:doc->ironframe->sessions")}
    check("only GET, and only the named paths of your own two rows", {m for m, _ in data} == {"GET"} and {p for _, p in data} == want, data)
    fake.log.clear()
    again(page)
    check("nothing new: only the two versions are asked", [p.split("select=")[1].split("&")[0] for _, p in fake.log] == ["updated_at", "rev"], fake.log)

    # Deleted on the phone while this browser still holds the old copy: it must not come back.
    row = fake.rows["study_state"]
    put(page, "studyTracker.v1", {"sessions": [block("late", ms(22, 9), 45)], "deleted": {}})
    row["data"]["deleted"], row["updated_at"] = {"late": ms(26, 11)}, "2026-12-26T06:10:00Z"
    again(page)
    check("a session deleted on the phone does not come back from here", not on(slot(page, "study", "2026-12-22")))

    fake.access.clear()
    row["data"]["sessions"].append(block("n", ms(21, 9), 30))
    row["updated_at"] = "2026-12-26T06:20:00Z"
    again(page)
    check("an old token is renewed without a word", on(slot(page, "study", "2026-12-21")) and "cloud" in reads(page), reads(page))

    page.evaluate("""() => { const k = 'trak.auth.demo', a = JSON.parse(localStorage[k]); localStorage[k] = JSON.stringify({ ...a, expires_at: 0 }); }""")
    fake.lose_next = True              # the token is spent and the answer is lost
    again(page)
    check("a renewal whose answer is lost is no sign-out", "no network" in reads(page) and "sign in" not in reads(page).lower(), reads(page))
    again(page)
    check("and the next read recovers without you", "Study read 12:00" in reads(page), reads(page))

    fake.mode = "down"
    page.clock.run_for(26 * 3600 * 1000)
    again(page)
    check("no network: the last good read stays, with its age, in red after a day", "Study not read since Sat 26 Dec, 12:0" in reads(page) and "no network" in reads(page) and page.locator("#unread .tag").count() == 2, reads(page))
    page.reload()
    settle(page)
    check("the last read is painted after a reload too", "not read since Sat 26 Dec" in reads(page) and on(slot(page, "study", "2026-12-26")), reads(page))
    check("yesterday evening is unknown, not missed", slot(page, "workout", "2026-12-26").get_attribute("data-state") in ("unread", "free") and "?" not in (slot(page, "study", "2026-12-26").text_content() or ""))
    fake.mode = "up"
    fake.end()
    again(page)
    check("an ended session asks you to sign in again", "sign in again" in reads(page).lower() and page.locator("#unread .tag").count() == 2, reads(page))
    page.click('nav a[href="#/setup"]')
    check("the form comes back with your address in it", page.get_by_label("Email").input_value() == EMAIL)
    send(page, PASSWORD)
    row["data"] = {"blocks": []}
    row["updated_at"] = "2026-12-27T09:00:00Z"
    again(page)
    check("a changed shape in the cloud is said too", "its data has changed" in reads(page), reads(page))
    stored = page.evaluate("JSON.stringify(localStorage) + document.documentElement.outerHTML")
    check("the password is kept nowhere, and no token reaches the page", PASSWORD not in stored and "access-" not in page.content())
    fake.log.clear()
    page.get_by_role("button", name="Sign out").click()
    settle(page)
    check("signing out ends this session only", ("POST", "/auth/v1/logout?scope=local") in fake.log, fake.log)
    left = page.evaluate("JSON.stringify([localStorage['trak.auth.demo'], localStorage['trak.reads.v1']])")
    check("and takes the tokens and the cloud's copy with it", "access" not in left and "p1" not in left, left)
    check("your ticks stay", page.evaluate("!!Trak.store.current().ticks['study|2026-12-26'].auto"))
    check("only refused requests reach the console", all("Failed to load resource" in e for e in errs), errs)


def fit(browser, http: str) -> None:
    for scheme, size in (("light", (1920, 1080)), ("dark", (360, 740)), ("light", (1200, 800))):
        tag = f"{scheme} {size[0]}"
        fake = FakeSupabase()
        fake.rows = {"study_state": {"updated_at": "1", "data": {"sessions": [block(f"s{d}", ms(d, 9), 20 + d) for d in range(3, 27)]}},
                     "wellness_state": {"rev": 1, "doc": {"ironframe": {"sessions": [lift(f"w{d}", ms(d, 18), f"2026-12-{d:02}") for d in (21, 23, 25)]}}}}
        page, errs = open_page(browser, http, [STUDY, WORKOUT, READING], {"reading": [f"2026-12-{d}" for d in range(18, 26)]}, scheme=scheme, size=size, prepare=fake.attach)
        page.click('nav a[href="#/setup"]')
        layout(page, f"{tag}, signed out")
        if SHOTS:
            page.screenshot(path=SHOTS / f"cloud-{scheme}-{size[0]}.png", full_page=True)
        sign_in(page)
        layout(page, f"{tag}, signed in")
        page.click('nav a[href="#/today"]')
        layout(page, f"{tag}, today")
        ends = page.evaluate("['#reads', '#week', '#today'].map(q => document.querySelector(q).getBoundingClientRect()).map(r => [r.top, r.bottom])")
        check(f"{tag}: the read lines stand below both boards", ends[0][0] >= max(ends[1][1], ends[2][1]), ends)
        if SHOTS:
            page.screenshot(path=SHOTS / f"sources-{scheme}-{size[0]}.png", full_page=True)
        fake.rows["study_state"] = {"updated_at": "2", "data": {}}
        fake.rows["wellness_state"] = {"rev": 2, "doc": {}}
        page.clock.run_for(30 * 3600 * 1000)
        again(page)
        layout(page, f"{tag}, both unreadable")
        page.evaluate("scrollTo(0, 0)")
        red = page.evaluate("[...document.querySelectorAll('#unread .tag')].map(e => e.getBoundingClientRect().bottom)")
        check(f"{tag}: both warnings stand above the tiles, on the first screen", len(red) == 2 and max(red) < min(size[1], page.evaluate("document.querySelector('#today').getBoundingClientRect().top")), red)
        if SHOTS:
            page.screenshot(path=SHOTS / f"unread-{scheme}-{size[0]}.png", full_page=True)
        check(f"{tag}: no console errors", errs == [], errs)
        page.context.close()


if __name__ == "__main__":
    run_parts({"here": here, "cloud": cloud, "fit": fit})
