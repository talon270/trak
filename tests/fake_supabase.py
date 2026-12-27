"""A stand-in for Supabase, answered inside the browser's own network layer: no socket, and the page's real CSP stays on.

It copies what trak depends on: a signed-in user sees only their own row, jsonb gives keys back in another
order, a second row for one user is a conflict, and a renewal token works once. Each sign-in is its own
session, as for a phone and a laptop. As in Supabase's documentation ("User sessions", read 2026-12-26), the
token before the active one gives the active session again, for an answer that got lost on the way; any older
one ends the session. Every request is logged.
What it cannot show: the real project's settings and the real rows. That needs one real sign-in.
"""
from __future__ import annotations

import json
import re
from urllib.parse import parse_qs, unquote, urlsplit

from common import ROOT

URL = "https://demo.supabase.co"
UID = "11111111-2222-3333-4444-555555555555"
EMAIL, PASSWORD = "me@example.com", "correct horse"


def jsonb(v):
    """Postgres keeps object keys by length, then by bytes."""
    if isinstance(v, dict):
        return {k: jsonb(v[k]) for k in sorted(v, key=lambda k: (len(k), k))}
    return [jsonb(x) for x in v] if isinstance(v, list) else v


class FakeSupabase:
    def __init__(self) -> None:
        self.rows: dict[str, dict] = {}        # table -> the user's row
        self.log: list[tuple[str, str]] = []   # (method, path with query)
        self.backups: list[dict] = []          # trak_backups, oldest first
        self.holds = ["study", "helth"]        # what the page's config says this project holds
        self.before_write = None               # run once, as another device would, before the next write to trak_state
        self.hold = False                      # keep the reads of trak_state waiting until release()
        self.held: list = []
        self.mode = "up"                       # up, down, busy
        self.access: set[str] = set()
        self.sessions: list[dict] = []         # {"active": as last handed out, "parent": the renewal token that bought it}
        self.lose_next = False                 # do the work, but let the answer get lost
        self.n = 0
        self.expires_in = 3600

    def attach(self, ctx) -> None:
        ctx.route(URL + "/**", self._answer)
        config = (ROOT / "js/config.js").read_text()
        entry = json.dumps({"name": "demo", "url": URL, "key": "public-key", "holds": self.holds})
        new, n = re.subn(r"projects: \[.*?\] \};", lambda _: f"projects: [{entry}] }};", config, flags=re.S)
        assert n == 1, "js/config.js no longer has its projects list on one statement"
        ctx.route("**/js/config.js", lambda r: r.fulfill(body=new, content_type="text/javascript"))

    def end(self) -> None:
        self.access.clear()
        self.sessions.clear()

    def release(self) -> None:
        self.hold = False
        for route, request in self.held:
            self._answer(route, request)
        self.held.clear()

    def session(self, old: dict | None = None) -> dict:
        self.n += 1
        self.access.add(f"access-{self.n}")
        new = {"access_token": f"access-{self.n}", "refresh_token": f"renewal-{self.n}", "expires_in": self.expires_in, "user": {"id": UID, "email": EMAIL}}
        if old:
            old["parent"], old["active"] = old["active"]["refresh_token"], new
        else:
            self.sessions.append({"active": new, "parent": ""})
        return new

    def _answer(self, route, request) -> None:
        cors = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        if self.mode == "down":
            return route.abort("internetdisconnected")
        if self.hold and request.method == "GET" and "/rest/v1/trak_state" in request.url:
            return self.held.append((route, request))
        u = urlsplit(request.url)
        self.log.append((request.method, unquote(u.path + "?" + u.query)))
        body = json.loads(request.post_data) if request.post_data else {}
        status, out = (503, {"message": "down for a moment"}) if self.mode == "busy" else self.reply(request.method, u.path, parse_qs(u.query), body, request.headers)
        if self.lose_next:
            self.lose_next = False
            return route.abort("connectionreset")
        route.fulfill(status=status, headers=cors, content_type="application/json", body="" if out is None else json.dumps(jsonb(out)))

    def reply(self, method: str, path: str, q: dict, body: dict, headers: dict) -> tuple[int, object]:
        if path == "/auth/v1/token":
            if q["grant_type"] == ["password"]:
                return (200, self.session()) if (body["email"], body["password"]) == (EMAIL, PASSWORD) else (400, {"msg": "Invalid login credentials"})
            for s in self.sessions:
                if body["refresh_token"] == s["active"]["refresh_token"]:
                    return 200, self.session(s)
                if body["refresh_token"] == s["parent"]:
                    return 200, s["active"]
            self.end()
            return 400, {"msg": "Invalid Refresh Token: Already Used"}
        if headers.get("authorization", "").removeprefix("Bearer ") not in self.access:
            return 401, {"message": "JWT expired"}
        if path == "/auth/v1/logout":
            return 204, None
        table = path.removeprefix("/rest/v1/")
        if table in ("trak_state", "trak_backups") and "trak" in self.holds:
            return self.trak(method, table, q, body)
        if method != "GET" or table not in ("study_state", "wellness_state"):
            return 404, {"message": "no such table"}
        row = self.rows.get(table)
        if not row or q.get("user_id") != [f"eq.{UID}"]:
            return 200, []
        return 200, [{(p.split(":")[0]): self.pick(row, p.split(":")[-1].split("->")) for p in q["select"][0].split(",")}]

    def trak(self, method: str, table: str, q: dict, body: dict) -> tuple[int, object]:
        mine = q.get("user_id") == [f"eq.{UID}"] or body.get("user_id") == UID
        if table == "trak_backups":
            if method == "POST":
                self.backups.append({"id": len(self.backups) + 1, "doc": body["doc"]})
                return 201, None
            if method == "GET":
                return 200, [{"id": b["id"]} for b in reversed(self.backups)][int(q["offset"][0]):]
            gone = {int(x) for x in q["id"][0][4:-1].split(",")}
            self.backups = [b for b in self.backups if b["id"] not in gone]
            return 204, None
        if method != "GET" and self.before_write:
            act, self.before_write = self.before_write, None
            act(self.rows.get(table))
        row = self.rows.get(table)
        if method == "POST":
            if row:
                return 409, {"code": "23505", "message": "duplicate key"}
            self.rows[table] = body
            return 201, None
        if not mine or not row or (method == "PATCH" and q.get("rev") != [f"eq.{row['rev']}"]):
            return 200, []
        if method == "PATCH":
            row.update(body)
            return 200, [{"rev": row["rev"]}]
        return 200, [{"doc": row["doc"], "rev": row["rev"]}]

    @staticmethod
    def pick(v, keys: list[str]):
        for k in keys:
            v = v.get(k) if isinstance(v, dict) else None
        return v
