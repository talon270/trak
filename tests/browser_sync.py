"""B7 check: a phone and a laptop in step, as two browser profiles against a stand-in for the cloud.

Run: python3 tests/browser_sync.py          (TRAK_SHOTS=folder saves screenshots)
"""
from __future__ import annotations

from browser_sources import again, block, ms, sign_in
from browser_today import DAILY, habit, on, open_page, slot, tile
from common import SHOTS, check, layout, run_parts
from fake_supabase import UID, FakeSupabase

READING = habit("reading", "Reading", DAILY)
CAT = habit("cat", "CAT prep", DAILY)
WORKOUT = habit("workout", "Workout", {"kind": "weekly", "n": 4})
THREE = [READING, CAT, WORKOUT]


def cloud(holds=("trak", "study", "helth")) -> FakeSupabase:
    fake = FakeSupabase()
    fake.holds = list(holds)
    return fake


def device(browser, http: str, fake: FakeSupabase, habits=(), done=None, **kw):
    return open_page(browser, http, list(habits), done, prepare=fake.attach, **kw)


def run(page) -> None:
    """One sync, to its end. run() gives back the one that is already going."""
    page.evaluate("Trak.sync.run()")


def join(page) -> None:
    """Sign in, wait for the first sync, and go back to Today."""
    sign_in(page)
    run(page)
    page.click('nav a[href="#/today"]')


def offered(page) -> bool:
    """The offer's own state, whichever view is up."""
    return page.evaluate("!document.querySelector('#offer').hidden")


def says(page) -> str:
    return " | ".join(page.locator("#unread li, #reads li").all_text_contents())


def ticks(doc: dict) -> set[str]:
    return set(doc["ticks"])


def mine(page) -> dict:
    return page.evaluate("Trak.store.current()")


def row(fake: FakeSupabase) -> dict:
    return fake.rows["trak_state"]["doc"]


def writes(fake: FakeSupabase) -> list:
    return [(m, p) for m, p in fake.log if m != "GET" and "/rest/" in p]


def seconds(page, n: float) -> None:
    page.clock.run_for(n * 1000)
    page.wait_for_timeout(250)


def join_up(browser, http: str) -> None:
    """A second device, with nothing on it and with the starting four already pressed."""
    fake = cloud()
    study = {**habit("study", "Studying", DAILY, source="study"), "rules": [{"from": "2026-12-01", "due": DAILY, "target": 50}]}
    lost_cat = {**CAT, "removed": "2026-12-10"}
    laptop, errs = device(browser, http, fake, [READING, study, lost_cat, WORKOUT], {"reading": ["2026-12-03", "2026-12-25"]})
    check("signed out, the line says the ticks stay here", "Your ticks: on this device only" in says(laptop), says(laptop))
    join(laptop)
    check("the first sync makes the row", len(row(fake)["habits"]) == 4 and fake.rows["trak_state"]["rev"] == 1, fake.rows.get("trak_state"))
    check("the line says when", "Your ticks: synced 12:00" in says(laptop), says(laptop))

    phone, perrs = device(browser, http, fake)
    check("an empty device offers the four", offered(phone))
    fake.hold = True
    sign_in(phone)
    phone.click('nav a[href="#/today"]')
    check("and does not while your habits are on the way", not offered(phone) and "Your ticks: syncing" in says(phone), says(phone))
    fake.release()
    run(phone)
    check("they arrive, none twice", phone.locator("#week li.row:not(.names) .name").all_text_contents() == ["Reading", "Studying", "Workout"], phone.locator("#week .name").all_text_contents())
    check("with their ticks", on(slot(phone, "reading", "2026-12-25")) and not offered(phone))

    eager, eerrs = device(browser, http, fake)
    eager.click("#start")
    check("a device that started before signing in has the four", eager.locator("#today .slot").count() == 4)
    join(eager)
    got = mine(eager)["habits"]
    check("signing in keeps your target, not the starting one", got["study"]["rules"][-1]["target"] == 50, got["study"])
    check("your first day, so no history is lost", got["reading"]["rules"][0]["from"] == "2026-12-01" and on(slot(eager, "reading", "2026-12-25")), got["reading"])
    check("and a habit you removed stays removed", got["cat"]["removed"] == "2026-12-10" and tile(eager, "cat").count() == 0, got["cat"])
    check("the cloud still has your settings", row(fake)["habits"]["study"]["rules"][-1]["target"] == 50 and row(fake)["habits"]["cat"]["removed"] == "2026-12-10")
    check("nothing is ever written to Study's or Helth's tables", all("trak_" in p for _, p in writes(fake)), writes(fake))
    check("no console errors", errs + perrs + eerrs == [], errs + perrs + eerrs)


def apart(browser, http: str) -> None:
    fake = cloud(["trak"])
    laptop, errs = device(browser, http, fake, THREE)
    join(laptop)
    phone, perrs = device(browser, http, fake)
    join(phone)

    tile(laptop, "reading").click()
    check("a tap is not sent at once", "reading|2026-12-26" not in ticks(row(fake)))
    seconds(laptop, 1)
    check("it is sent 800 ms later, with nothing else to prompt it", "reading|2026-12-26" in ticks(row(fake)), ticks(row(fake)))
    phone.evaluate("dispatchEvent(new Event('focus'))")
    phone.wait_for_selector('#today [data-habit="reading"][aria-pressed="true"]')
    check("coming back to the phone shows it", True)

    fake.log.clear()
    seconds(laptop, 60)
    seconds(phone, 60)
    check("an idle pair sends nothing for a minute", fake.log == [], fake.log)

    fake.mode = "down"
    for page in (laptop, phone):
        page.clock.fast_forward(72 * 3600 * 1000)
        page.wait_for_timeout(250)
    tile(laptop, "cat").click()
    slot(laptop, "reading", "2026-12-28").click()
    tile(phone, "reading").click()
    seconds(laptop, 1)
    run(laptop)
    check("offline: saved here, and how many wait", "Offline. Saved on this device, 2 changes to send" in says(laptop), says(laptop))
    fake.mode = "up"
    laptop.evaluate("dispatchEvent(new Event('online'))")
    laptop.wait_for_selector("text=Your ticks: synced")
    run(phone)
    run(laptop)
    want = {"reading|2026-12-26", "cat|2026-12-29", "reading|2026-12-28", "reading|2026-12-29"}
    check("3 days apart, then every tick is on both", ticks(mine(laptop)) == want and ticks(mine(phone)) == want and ticks(row(fake)) == want,
          [ticks(mine(laptop)), ticks(mine(phone))])

    def other(found: dict) -> None:
        found["doc"]["ticks"]["workout|2026-12-28"] = {"hand": {"on": True, "at": ms(28, 9)}}
        found["rev"] += 1

    fake.before_write = other
    tile(laptop, "workout").click()
    run(laptop)
    check("a race keeps both changes", {"workout|2026-12-28", "workout|2026-12-29"} <= ticks(row(fake)) and on(slot(laptop, "workout", "2026-12-28")), ticks(row(fake)))
    check("a backup of the row is kept in the cloud", fake.backups and "reading" in fake.backups[-1]["doc"]["habits"], len(fake.backups))
    left = [e for e in errs + perrs if "Failed to load resource" not in e]
    check("only refused requests reach the console", left == [], left)


def trouble(browser, http: str) -> None:
    fake = cloud(["trak"])
    page, errs = device(browser, http, fake, THREE)
    join(page)

    fake.end()
    tile(page, "reading").click()
    seconds(page, 1)
    again(page)
    run(page)
    check("an ended sign-in is said, with what waits", "Not synced since 12:00: sign in again, 1 change to send" in says(page) and page.locator("#unread .tag").count() == 1, says(page))
    check("and the tick is kept", on(tile(page, "reading")))
    page.locator("#unread").get_by_role("link", name="Sign in again").click()
    check("the button leads to the form", page.get_by_label("Password").is_visible())
    join(page)
    check("after signing in, it is sent", "reading|2026-12-26" in ticks(row(fake)) and page.locator("#unread .tag").count() == 0, says(page))

    newer = {"v": 2, "habits": {}, "ticks": {}, "settings": {"at": 0}, "new": True}
    fake.rows["trak_state"] = {"doc": newer, "rev": 9, "user_id": UID}
    fake.log.clear()
    tile(page, "cat").click()
    seconds(page, 1)
    run(page)
    check("a newer row: the page says to reload", "This page is older than your data. Reload." in says(page), says(page))
    check("and it is left untouched", writes(fake) == [] and row(fake) == newer, writes(fake))
    check("while ticks are still saved here", on(tile(page, "cat")))

    del fake.rows["trak_state"]
    fake.holds = ["study"]            # the tables are gone: every request for them is a 404
    run(page)
    check("no table yet is said plainly", "the cloud has no table for trak yet" in says(page), says(page))

    page.click('nav a[href="#/setup"]')
    page.get_by_role("button", name="Sign out").click()
    page.wait_for_selector("text=Sign in to")
    page.click('nav a[href="#/today"]')
    check("signed out, the ticks stay and the line says so", on(tile(page, "cat")) and "Your ticks: on this device only" in says(page), says(page))
    check("only refused requests reach the console", all("Failed to load resource" in e for e in errs), errs)


def fit(browser, http: str) -> None:
    for scheme, size in (("light", (1920, 1080)), ("dark", (360, 740))):
        tag = f"{scheme} {size[0]}"
        fake = cloud()
        fake.rows = {"study_state": {"updated_at": "1", "data": {"sessions": [block("s", ms(26, 9), 30)]}}}
        page, errs = device(browser, http, fake, THREE, scheme=scheme, size=size)
        join(page)
        layout(page, f"{tag}, synced")
        if SHOTS:
            page.screenshot(path=SHOTS / f"sync-{scheme}-{size[0]}.png", full_page=True)
        page.click('nav a[href="#/setup"]')
        check(f"{tag}: Setup says what signing in does", "Your ticks stay in step. Reads Study and Helth, and never changes them." in page.inner_text("#cloud"), page.inner_text("#cloud"))
        page.click('nav a[href="#/today"]')
        fake.end()
        tile(page, "reading").click()
        seconds(page, 8)
        run(page)
        layout(page, f"{tag}, sign-in ended")
        red = page.evaluate("[...document.querySelectorAll('#unread li')].map(e => e.getBoundingClientRect().bottom)")
        check(f"{tag}: the warning and its button stand on the first screen", red and max(red) < size[1], red)
        if SHOTS:
            page.screenshot(path=SHOTS / f"expired-{scheme}-{size[0]}.png", full_page=True)
        page.context.close()


if __name__ == "__main__":
    run_parts({"join": join_up, "apart": apart, "trouble": trouble, "fit": fit})
