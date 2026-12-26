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
n = db.execute("select count(*) from photo where imported_at is not null "
               "and (published_at is null or published_at != imported_at) "
               "and visibility != 'pending'").fetchone()[0]
check(n == 0, "backfill: published_at == imported_at for non-pending photos")
check(db.execute("select count(*) from photo where visibility='pending' "
                 "and published_at is not null").fetchone()[0] == 0,
      "pending photos have no published_at")
pend = [r[0] for r in db.execute("select id from photo where visibility='pending' limit 2")]
if pend:
    r = admin.post("/api/admin/photos/publish", json={"photo_ids": pend})
    got = db.execute(f"select count(*) from photo where id in ({','.join(map(str, pend))}) "
                     "and published_at >= datetime('now','-1 minute')").fetchone()[0]
    check(r.status_code == 200 and got == len(pend), "Inbox publish stamps published_at = now")
else:
    print("  skip  no pending photos in this DB — publish stamp not exercised")

print(f"\n{'FAILED: ' + str(len(fails)) if fails else 'ALL CHECKS PASSED'}")
sys.exit(1 if fails else 0)
