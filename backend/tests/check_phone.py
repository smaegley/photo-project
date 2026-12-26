"""Checks for the phone experience, SPEC §16.

Runs the real app against a throwaway COPY of the database (same bootstrap as
check_visibility.py). One section per server change; it never writes to the real database.

    cd backend && ../.venv/bin/python -m tests.check_phone
"""
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

SRC = Path(os.environ.get("DB_PATH") or Path(__file__).resolve().parents[2] / "data" / "photos.db")
tmp = Path(tempfile.mkdtemp(prefix="phone-check-")) / "photos.db"
with sqlite3.connect(f"file:{SRC}?mode=ro", uri=True) as s, sqlite3.connect(tmp) as d:
    s.backup(d)                       # online backup API — WAL-safe (see STATUS gotchas)
os.environ["DB_PATH"] = str(tmp)
os.environ["CF_ACCESS_TEAM_DOMAIN"] = os.environ["CF_ACCESS_AUD"] = ""   # dev-bypass auth

from alembic import command                      # noqa: E402
from alembic.config import Config                # noqa: E402
cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
command.upgrade(cfg, "head")

from fastapi.testclient import TestClient        # noqa: E402
from app.main import app                         # noqa: E402
from app.config import settings                  # noqa: E402
assert settings.db_path == str(tmp), "refusing to run against the real database"

admin = TestClient(app)
viewer = TestClient(app, cookies={"dev_override": "phone-check-viewer@example.invalid"})
fails: list[str] = []


def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


db = sqlite3.connect(tmp)
db.row_factory = sqlite3.Row
assert viewer.get("/api/me").json()["role"] == "viewer"
assert admin.get("/api/me").json()["role"] == "admin"

# ---- §16.7 published_at ----
cols = {r[1] for r in db.execute("pragma table_info(photo)")}
check("published_at" in cols, "photo.published_at exists")
ucols = {r[1] for r in db.execute("pragma table_info(user)")}
check({"visit_at", "prev_visit_at"} <= ucols, "user.visit_at / prev_visit_at exist")
n = db.execute("select count(*) from photo where visibility='published' "
               "and imported_at is not null and published_at is null").fetchone()[0]
check(n == 0, "published photos with an import date have published_at")
pend = [r[0] for r in db.execute("select id from photo where visibility='pending' limit 2")]
if pend:
    r = admin.post("/api/admin/photos/publish", json={"photo_ids": pend})
    got = db.execute(f"select count(*) from photo where id in ({','.join(map(str, pend))}) "
                     "and published_at >= datetime('now','-1 minute')").fetchone()[0]
    check(r.status_code == 200 and got == len(pend), "Inbox publish stamps published_at = now")
else:
    print("  skip  no pending photos in this DB — publish stamp not exercised")

# ---- §16.8 sort + published_after ----
def all_ids(client, **params):
    out, page = [], 1
    while True:
        j = client.get("/api/photos", params={**params, "page": page, "page_size": 500}).json()
        out += [(p["id"], p["sort_date"]) for p in j["photos"]]
        if len(out) >= j["total"] or not j["photos"]:
            return out, j
        page += 1

base, _ = all_ids(viewer)
asc, _ = all_ids(viewer, sort="asc")
desc, _ = all_ids(viewer, sort="desc")
check(base == asc, "default order == sort=asc (desktop unchanged)")
dated = [x for x in asc if x[1] is not None]
undated = [x for x in asc if x[1] is None]
check(asc == dated + undated, "asc: undated last")
check(desc == dated[::-1] + undated[::-1], "desc: exact reverse of dated, undated still last")
check(viewer.get("/api/photos", params={"sort": "sideways"}).status_code == 422, "bad sort is 422")
roll = db.execute("select magazine_id from photo where magazine_id is not null limit 1").fetchone()[0]
a, _ = all_ids(viewer, magazine_id=roll, sort="asc")
slides = [r[0] for r in db.execute("select id from photo where magazine_id=? and visibility='published' "
                                   "order by slide_in_mag", (roll,))]
check([i for i, _ in a] == slides, "asc on one roll is card order")

# newest distinct stamp older than a tagged photo: never inside a publish batch, and the
# result is sure to contain people, so the facet comparison below is not empty == empty
cut = db.execute("select max(published_at) from photo where visibility='published' and published_at < "
                 "(select max(p.published_at) from photo p join photo_person pp on pp.photo_id = p.id "
                 "where p.visibility='published')").fetchone()[0]
exp = db.execute("select count(*) from photo where visibility='published' and published_at > ?", (cut,)).fetchone()[0]
check(exp > 0, "published_after cut leaves some photos")
iso = cut.replace(" ", "T")
for label, val in (("naive", iso), ("Z", iso + "Z"), ("+00:00", iso + "+00:00")):
    j = viewer.get("/api/photos", params={"published_after": val}).json()
    check(j["total"] == exp, f"published_after ({label}) returns {exp} photos")
exp_people = {r[0]: r[1] for r in db.execute(
    "select pp.person_id, count(distinct pp.photo_id) from photo_person pp "
    "join photo p on p.id = pp.photo_id where p.visibility='published' and p.published_at > ? "
    "group by pp.person_id", (cut,))}
got_people = {c["key"]: c["count"] for c in j["people_counts"] if c["count"]}
check(exp_people and got_people == exp_people, f"facet counts honour published_after ({len(exp_people)} people, exact)")
check(len(viewer.get("/api/photos/ids", params={"published_after": iso}).json()) == exp, "ids honour published_after")
check(viewer.get("/api/photos", params={"published_after": "yesterday"}).status_code == 422, "garbage published_after is 422")
p0 = viewer.get("/api/photos").json()["photos"][0]
check("sort_date" in p0 and "date_precision" in p0, "PhotoOut carries sort_date + date_precision")

# ---- §16.7 visits ----
email = "phone-check-viewer@example.invalid"
def setv(visit, prev=None):
    db.execute("update user set visit_at=?, prev_visit_at=? where email=?", (visit, prev, email)); db.commit()
setv(None)
j = viewer.post("/api/visit").json()
check(j == {"new_since": None, "new_count": 0}, "first visit: nothing new")
j2 = viewer.post("/api/visit").json()
check(j2 == j, "second call within 4 h: same visit")
setv("2026-01-01 00:00:00")
j3 = viewer.post("/api/visit").json()
exp = db.execute("select count(*) from photo where visibility='published' "
                 "and published_at > '2026-01-01 00:00:00'").fetchone()[0]
check(j3["new_since"].startswith("2026-01-01T00:00:00") and j3["new_count"] == exp,
      f"return after a gap: new_since = start of previous visit, {exp} new")
check(viewer.get("/api/photos", params={"published_after": j3["new_since"]}).json()["total"] == exp,
      "new_since round-trips into published_after")
check(viewer.post("/api/visit").json() == j3, "still the same visit afterwards")
stored = db.execute("select visit_at, prev_visit_at from user where email=?", (email,)).fetchone()
recent = db.execute("select ? >= datetime('now','-1 minute')", (stored["visit_at"],)).fetchone()[0]
check(recent and stored["prev_visit_at"].startswith("2026-01-01 00:00:00"),
      "both visit times are stored")

# A batch job holding the write lock: the visit goes unrecorded, the phone still gets an answer.
setv("2026-01-03 00:00:00", "2026-01-02 00:00:00")
db.execute("begin immediate")
r = TestClient(app, cookies=viewer.cookies, raise_server_exceptions=False).post("/api/visit")
db.rollback()
exp = db.execute("select count(*) from photo where visibility='published' "
                 "and published_at > '2026-01-02 00:00:00'").fetchone()[0]
check(r.status_code == 200 and r.json()["new_since"].startswith("2026-01-02T00:00:00")
      and r.json()["new_count"] == exp, "locked database: answers from the stored visit times")
check(tuple(db.execute("select visit_at, prev_visit_at from user where email=?", (email,)).fetchone())
      == ("2026-01-03 00:00:00", "2026-01-02 00:00:00"), "locked database: stored visit times unchanged")

print(f"\n{'FAILED: ' + str(len(fails)) if fails else 'ALL CHECKS PASSED'}")
sys.exit(1 if fails else 0)
