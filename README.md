# trak

**One page that opens on today's habits, and ticks some of them for you.** Study minutes come from
[Study Tracker](https://talon270.github.io/study-tracker/) and workouts from
[Wellness Hub](https://talon270.github.io/wellness-hub/) — trak reads both and writes to neither. You tap
the rest. Your ticks live in your browser. A Supabase row can keep a phone and a laptop in step, but **that
part has only run against a stand-in, and the published page has no cloud set up.** As published, it syncs
nothing.

Live at https://talon270.github.io/trak/

## Run it

Open `index.html`. To install it or use it offline, serve it:

```sh
python3 -m http.server 8765 --bind 127.0.0.1     # then http://127.0.0.1:8765/
node --test tests/*.test.mjs                     # 155 tests, no network
python3 tests/browser_sync.py                    # one of six browser test files; needs Playwright for Python
```

No build step and no dependency. The browser tests need about 1.5 GB of free memory, so run one file at a time.

## Turn on the cloud

1. In a Supabase project, run this in the SQL editor.

```sql
create table public.trak_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  doc jsonb not null, rev integer not null default 1,
  device_id text, written_at timestamptz not null default now());
create table public.trak_backups (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  doc jsonb not null, device_id text, written_at timestamptz not null default now());
alter table public.trak_state enable row level security;
alter table public.trak_backups enable row level security;
create policy "own row" on public.trak_state for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows" on public.trak_backups for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.trak_state to authenticated;
grant select, insert, delete on public.trak_backups to authenticated;
```

2. Add the project to `js/config.js`. `holds` names what is in it: `trak`, `study`, `helth` (Wellness Hub).

```js
Trak.config = { projects: [{ name: "main", url: "https://YOUR-REF.supabase.co", key: "sb_publishable_...", holds: ["trak", "helth"] }] };
```

3. Raise `CACHE` in `sw.js`, then commit and push.
4. Sign in under Setup, Cloud — once on each device.

Use the publishable key. A secret or `service_role` key in this file would hand your database to anyone who
opens the page.

## What it does

| Feature | What you get |
|---|---|
| Today | One disc for each habit. A tap turns it red; Undo or Ctrl+Z takes it back for 6 seconds. One that asks for nothing today lies flat |
| Five weeks | Under each disc, one dot a day. Tick a past day and it says "added later". Earlier goes back five weeks at a time |
| Count | "22 of 30 days": done out of due — the last 30 days, or this week and the 4 before |
| Habits | Daily, set weekdays, or N times a week. Add, edit, reorder, pause, remove, bring back |
| Auto ticks | Study: at 25 minutes, and you can change that. Until then the disc fills in grey. Wellness Hub: a completed workout. Runs do not count |
| Gap line | Names the days in the last 7 with nothing ticked by hand |
| Sync | On open, on focus, on reconnect and 800 ms after a change |
| Reminder | A calendar file or a Google Calendar link — a closed web page cannot ring |
| Copies | Backup, load (the newer answer wins), CSV |
| Look | Light, dark, or the device's choice. Installs, and opens offline |

## The things most habit trackers get wrong

**One mark has one meaning.** A round mark is always one day, and red always means that day is done. A warning is a
bar in the other theme, so it cannot be mistaken for a tick.

**An untick is data.** It is stored as `{ on: false }`. With no entry, the other device cannot tell "unticked"
from "not heard yet", and brings your tick back.

**One night is one day.** A day starts at 04:00, for taps and for study sessions: 01:30 on 1 January 2027
counts for 31 December. There is no setting for it, because changing the hour later would move old sessions to
other days.

**A day that could not be read is not a miss.** If Study cannot be read, those days are dashed rings and leave the
count, and "1 day not read" stands under it.

**Six sessions in one week do not hide two in the next.** At 4 a week, a week counts 4 at most. Weeks of
4, 3, 6, 4 and 2 so far read "17 of 18 sessions".

**Your tap beats an app, in any order.** A tick has two slots, yours and the app's, and they merge apart. One
slot with a priority rule fails: tap beats app, untick beats tap and app beats untick form a circle, so the
result would depend on which device merged first.

**An edit today does not rewrite last month.** A habit keeps its old rules with the day each began, and each day
is judged by the rule of that day.

**A new phone cannot wipe your history.** The four starting habits carry the oldest possible stamp. Press
"Start" before you sign in, and your own settings still win when they arrive.

## What is solid and what is assumed

| Solid — tested | Assumed — not proven |
|---|---|
| Counting, the 04:00 rule and merging | The real Supabase project and a real sign-in |
| Sync races, 3 days offline, a newer or damaged cloud row — against a stand-in | That the stand-in behaves like Supabase where it matters |
| Reading Study and Wellness Hub, in the shapes their code writes | The real rows in your account |
| Opening offline in Chromium | Installing on a real phone |
| The contents of the calendar file and link | That your phone rings |

## Data and privacy

- **Nothing leaves your device until you sign in.** Everything sits in `localStorage` under `trak.v1`.
- **In the cloud, only your account can read your row.** Row level security does that; the public key alone reads nothing.
- **Apps on `talon270.github.io` share one browser store.** That is how trak reads Study and Wellness Hub. It also means any page on that address can read the sign-in token.
- **The shared store holds about 5 MB.** If it fills, a banner says so and the tick is not drawn as done.
- **Your password goes to your Supabase project and is kept nowhere.**
- **There is no "go back to this copy".** A load or a sync merges, and the newer change wins, so neither can undo a newer change. The cloud keeps your last 10 copies in `trak_backups` for you to read by hand.
- **Raise `CACHE` in `sw.js` when you change a file**, or installed copies keep the old page. Even then the first open after a release shows the old page, and the next one the new.
- **Font:** Jost, under the SIL Open Font License (`OFL.txt`).
