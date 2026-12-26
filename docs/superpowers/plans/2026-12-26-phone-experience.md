# Phone Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give phones their own photo-first interface (newest-first grid, bottom-sheet filters, swipe viewer with share/save, "new since your last visit") without changing the desktop app.

**Architecture:** `frontend/src/main.jsx` decides once at load whether the device is a phone and lazy-imports either the existing desktop `App.jsx` or a new, self-contained `frontend/src/phone/PhoneApp.jsx`. The two share only `api.js` and two small helpers in `frontend/src/shared/`. The server gains one additive migration, a sort direction and a `published_after` filter on the photo listing, and a `POST /api/visit` endpoint.

**Tech Stack:** FastAPI + SQLAlchemy + Alembic + SQLite (backend); React 18 + Vite 5 (frontend); Vitest (new, dev-only) for pure frontend helpers; the project's `backend/tests/check_*.py` script style for server checks.

**Spec:** `SPEC.md` §16 (approved by Steve 2026-12-26). Read it before any task. §16.5 fixes the screens; the mockup is `.superpowers/brainstorm/222798-1798314099/content/phone-flow.html`.

## Global Constraints

- The desktop app must not change in look or behaviour. `frontend/src/App.jsx` and `frontend/src/components/` are edited only where a task names the file and line of work.
- Every photo-returning or photo-counting query goes through `queries._apply` / `queries.visible()`. A pending or culled photo must never reach a viewer.
- `frontend/src/phone/` imports only from `../api`, `../shared/` and itself. Nothing from `../components/`, nothing from `maplibre-gl`.
- No new **runtime** dependency. (Vitest is a devDependency.) If pinch-zoom cannot be made reliable by hand on iOS Safari, stop and report instead of adding a library.
- Migration is additive; `down_revision = "e7f8a9b0c1d2"`; new revision id `f8a9b0c1d2e3`.
- `GET /api/photos` with no new parameters returns exactly what it returns today.
- Server datetimes are stored as naive UTC (see `models.utcnow`, existing `imported_at` values). Convert any aware datetime to UTC and drop tzinfo before comparing with a column.
- No long write transactions. `/api/visit` writes one row; never call it from an image route.
- Tap targets at least 44 px; honour `env(safe-area-inset-*)` and `prefers-reduced-motion`.
- Backend checks run from `backend/` as `../.venv/bin/python -m tests.<name>` and exit non-zero on failure. They work on a throwaway copy of `data/photos.db`.
- Dev servers stay running: backend `0.0.0.0:8077`, Vite `0.0.0.0:5173`. Never `pkill -f uvicorn`; kill by port.
- Commit after each task on `main` (project convention); do not push. Commit messages start `§16 slice N:`. End each with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Sharing files only works on https; dev is http. On dev, verify the fallback path only.

## Review Focus

1. **Photos whose image file is missing or fails to load** (about half of dev's newest photos; any weak phone connection): the grid tile shows a quiet placeholder and the viewer shows a "couldn't load" state with swipe still working. → Tasks 6 and 7.
2. **A tab resumed after days** (phone browsers keep tabs alive): the phone starts fresh and the "new" line reflects the new visit. → Task 10.
3. **A photo with no date, or a decade-only date, at the boundary of the sort flip**: undated stay last in both directions; decade-dated scans sit under "1980s". → Tasks 2 and 6.
4. **`published_after` sent with a timezone offset** (`+00:00`, `Z`) or garbage: aware values are compared correctly; garbage is a 422, never a 500. → Task 2.
5. **Back button pressed with viewer + info sheet both open, or after a reload while a history entry is still on the stack**: each press closes one layer; a stale entry never leaves a blank screen. → Task 7.

---

### Task 1: Migration, `published_at` stamping

**Files:**
- Create: `backend/alembic/versions/f8a9b0c1d2e3_phone_published_visit.py`
- Modify: `backend/app/models.py` (`Photo`, `User`)
- Modify: `backend/app/routers/admin.py` (Inbox publish, near line 1680)
- Modify: `backend/app/import_photos.py` (photo insert, near line 219)
- Create: `backend/tests/check_phone.py`

**Interfaces:**
- Produces: `Photo.published_at: datetime | None` (indexed), `User.visit_at: datetime | None`, `User.prev_visit_at: datetime | None`. `backend/tests/check_phone.py` with the same bootstrap as `check_visibility.py` (copy DB, upgrade to head, `admin` and `viewer` TestClients, `check(cond, msg)`, exit 1 if any fail) — later tasks append sections to it.

- [ ] **Step 1: Write `backend/tests/check_phone.py`** with the bootstrap copied from `tests/check_visibility.py` lines 1–52 (docstring adapted: "Checks for the phone experience, SPEC §16") and this first section:

```python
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
```

End the file with the same `fails` summary / `sys.exit(1)` tail as `check_visibility.py`.

- [ ] **Step 2: Run it** — `cd backend && ../.venv/bin/python -m tests.check_phone`. Expected: FAIL on "photo.published_at exists".

- [ ] **Step 3: Write the migration.** `upgrade()`: `batch_alter_table("photo")` add `published_at DateTime nullable`, create index `ix_photo_published_at`; `batch_alter_table("user")` add `visit_at`, `prev_visit_at` (DateTime, nullable). Then `op.execute("UPDATE photo SET published_at = imported_at WHERE visibility != 'pending'")`. `downgrade()` drops the index and three columns.

- [ ] **Step 4: Add the mapped columns** to `Photo` and `User` in `models.py`, matching the migration.

- [ ] **Step 5: Stamp on publish.** In the Inbox publish loop in `admin.py` (where `p.visibility = m.VIS_PUBLISHED` follows the `VIS_PENDING` filter) also set `p.published_at = m.utcnow()`. Do **not** touch the two restore paths (`admin.py` ~1437, `reconcile.py` ~183). In `import_photos.py`, set `published_at` to the same value as `imported_at` on insert.

- [ ] **Step 6: Run** `tests.check_phone` → all `ok`. Run `tests.check_visibility` and `tests.check_inbox` → both pass unchanged.

- [ ] **Step 7: Apply to the dev DB and commit.** `cd backend && ../.venv/bin/alembic upgrade head`; restart the dev backend (kill by port 8077, relaunch with `nohup setsid ../.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8077`). Commit `§16 slice 1: published_at + visit columns (migration f8a9b0c1d2e3)`.

---

### Task 2: Sort direction, `published_after`, extra `PhotoOut` fields

**Files:**
- Modify: `backend/app/queries.py` (`PhotoFilter`, `_apply`, `run_query`, `matching_photo_ids`, `to_photo_out`)
- Modify: `backend/app/routers/photos.py` (`list_photos`, `list_photo_ids`)
- Modify: `backend/app/schemas.py` (`PhotoOut`)
- Modify: `backend/tests/check_phone.py`

**Interfaces:**
- Consumes: `Photo.published_at` (Task 1).
- Produces:
  - `GET /api/photos?sort=asc|desc&published_after=<ISO datetime>`; `GET /api/photos/ids?published_after=…` (ids are unordered today and stay so — no `sort` there; this narrows SPEC §16.8, note it in the build log).
  - `PhotoFilter.published_after: datetime | None = None` (naive UTC).
  - `queries.run_query(db, f, page, page_size, sort: str = "asc")`.
  - `PhotoOut.sort_date: date | None`, `PhotoOut.date_precision: str | None` (values seen: `day`, `month`, `season`, `year`, `approx`, `None`).

- [ ] **Step 1: Append the failing checks to `check_phone.py`:**

```python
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

cut = db.execute("select published_at from photo where published_at is not null "
                 "and visibility='published' order by published_at desc limit 1 offset 5").fetchone()[0]
exp = db.execute("select count(*) from photo where visibility='published' and published_at > ?", (cut,)).fetchone()[0]
iso = cut.replace(" ", "T")
for label, val in (("naive", iso), ("Z", iso + "Z"), ("+00:00", iso + "+00:00")):
    j = viewer.get("/api/photos", params={"published_after": val}).json()
    check(j["total"] == exp, f"published_after ({label}) returns {exp} photos")
check(sum(c["count"] for c in j["people_counts"]) <= sum(
      c["count"] for c in viewer.get("/api/photos").json()["people_counts"]),
      "facet counts honour published_after")
check(len(viewer.get("/api/photos/ids", params={"published_after": iso}).json()) == exp, "ids honour published_after")
check(viewer.get("/api/photos", params={"published_after": "yesterday"}).status_code == 422, "garbage published_after is 422")
p0 = viewer.get("/api/photos").json()["photos"][0]
check("sort_date" in p0 and "date_precision" in p0, "PhotoOut carries sort_date + date_precision")
```

- [ ] **Step 2: Run** `tests.check_phone` → the new section FAILs (`sort_date` KeyError or 422 mismatch).

- [ ] **Step 3: Implement.**
  - `PhotoOut`: add `sort_date: date | None = None`, `date_precision: str | None = None`; fill both in `to_photo_out`. (`PhotoDetail` already declares `date_precision`; keep one declaration.)
  - `PhotoFilter.published_after`; in `_apply`, when set: `query.filter(m.Photo.published_at > f.published_after)` — applied regardless of `exclude` (it is a scope like `origin`, not a facet).
  - `run_query(..., sort="asc")`. For `desc` the ordering is:

    ```python
    [m.Photo.sort_date.is_(None),            # undated last in BOTH directions
     m.Photo.sort_date.desc(),
     m.Photo.magazine_id.is_(None).desc(), m.Photo.magazine_id.desc(),
     m.Photo.slide_in_mag.desc(),
     m.Photo.date_start.is_(None).desc(), m.Photo.date_start.desc(),
     m.Photo.id.desc()]
    ```
  - Routers: `sort: Literal["asc", "desc"] = "asc"` on `list_photos`; `published_after: datetime | None = None` on both; normalise aware → naive UTC in one small helper in `photos.py`.

- [ ] **Step 4: Run** `tests.check_phone` → all `ok`; `tests.check_visibility` → passes.

- [ ] **Step 5: Commit** `§16 slice 1: sort direction + published_after on the photo listing`.

---

### Task 3: `POST /api/visit` and the visibility check

**Files:**
- Modify: `backend/app/routers/facets.py` (next to `/me`)
- Modify: `backend/app/schemas.py` (`VisitOut`)
- Modify: `backend/tests/check_phone.py`, `backend/tests/check_visibility.py`

**Interfaces:**
- Consumes: `User.visit_at`, `User.prev_visit_at`, `Photo.published_at`, `queries.visible()`.
- Produces: `POST /api/visit` → `{"new_since": <ISO datetime> | null, "new_count": int}`. Constant `VISIT_GAP = timedelta(hours=4)` in `facets.py`. Rule (SPEC §16.7): no `visit_at` → set it, return `null`/`0`; `visit_at` older than `VISIT_GAP` → `prev_visit_at = visit_at`, `visit_at = now`; otherwise unchanged. `new_since = prev_visit_at`; `new_count` = visible photos with `published_at > new_since` (0 when `new_since` is null).

- [ ] **Step 1: Append to `check_phone.py`:**

```python
# ---- §16.7 visits ----
email = "vis-check-viewer@example.invalid"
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
```

- [ ] **Step 2: Append to `check_visibility.py`**, inside the section where the targets are culled (after line ~141) and again where they are pending (after line ~193):

```python
db.execute("update user set visit_at='2000-01-02 00:00:00', prev_visit_at='2000-01-01 00:00:00' "
           "where email='vis-check-viewer@example.invalid'"); db.commit()
v = viewer.post("/api/visit").json()
check(v["new_count"] == viewer.get("/api/photos", params={"published_after": v["new_since"]}).json()["total"],
      "visit new_count equals the visible listing (no hidden photo counted)")
got = set(viewer.get("/api/photos/ids", params={"published_after": "2000-01-01T00:00:00"}).json())
check(not (got & set(ids)), "published_after listing contains no hidden id")
for s in ("asc", "desc"):
    j = viewer.get("/api/photos", params={"sort": s, "page_size": 500}).json()
    check(not ({p["id"] for p in j["photos"]} & set(ids)), f"sort={s} listing contains no hidden id")
```

- [ ] **Step 3: Run both checks** → the new lines FAIL (404 on `/api/visit`).

- [ ] **Step 4: Implement `visit(db, user) -> VisitOut`** in `facets.py`. One commit; count through `queries._apply(db.query(m.Photo), PhotoFilter(published_after=…), None).count()` so the visibility rule is inherited, not restated.

- [ ] **Step 5: Run** `tests.check_phone`, `tests.check_visibility`, `tests.check_write_contention` → all pass.

- [ ] **Step 6: Commit** `§16 slice 1: /api/visit; visibility check covers sort, published_after and visit`.

---

### Task 4: Entry split, shared helpers, bundle guard

**Files:**
- Create: `frontend/src/shared/device.js`, `frontend/src/shared/downloadName.js`
- Create: `frontend/src/shared/device.test.js`, `frontend/src/shared/downloadName.test.js`
- Create: `frontend/src/phone/PhoneApp.jsx` (placeholder that renders "Phone" + a "Desktop version" button), `frontend/src/phone/phone.css`
- Create: `frontend/scripts/check-bundles.mjs`
- Modify: `frontend/src/main.jsx`, `frontend/src/App.jsx` (CSS imports only), `frontend/src/components/Lightbox.jsx` (use the shared helper), `frontend/src/components/Header.jsx` ("Phone version" link), `frontend/package.json`, `frontend/vite.config.js` (`build.manifest: true`)

**Interfaces:**
- Produces:
  - `device.js`: `UI_KEY = "ui"`; `choosePhone({ coarse: boolean, shortSide: number, override: "phone" | "desktop" | null }): boolean` — override wins; else `coarse && shortSide < 500`. `isPhone(): boolean` reads `matchMedia("(pointer: coarse)")`, `Math.min(screen.width, screen.height)` and `localStorage[UI_KEY]`. `wouldBePhone(): boolean` (same, ignoring the override). `setUi(value: "phone" | "desktop" | null)` stores/clears the override and reloads.
  - `downloadName.js`: `buildDownloadName(detail): string | null` — the body currently at `Lightbox.jsx` lines 105–118, moved unchanged.
  - `npm test` (Vitest, `vitest run`) and `npm run check:bundles`.

- [ ] **Step 1: Add Vitest.** `cd frontend && npm install -D vitest`; scripts `"test": "vitest run"`, `"check:bundles": "node scripts/check-bundles.mjs"`.

- [ ] **Step 2: Write the failing tests.**

```js
// device.test.js
import { choosePhone } from "./device";
test.each([
  [{ coarse: true,  shortSide: 390, override: null }, true],    // iPhone portrait or landscape
  [{ coarse: true,  shortSide: 768, override: null }, false],   // iPad
  [{ coarse: false, shortSide: 390, override: null }, false],   // narrow desktop window
  [{ coarse: true,  shortSide: 390, override: "desktop" }, false],
  [{ coarse: false, shortSide: 1200, override: "phone" }, true],
])("choosePhone(%o) -> %s", (input, want) => expect(choosePhone(input)).toBe(want));

// downloadName.test.js
import { buildDownloadName } from "./downloadName";
test("slide with card note", () => expect(buildDownloadName(
  { origin: "slide", magazine_id: 3, slide_in_mag: 7, notes: "Card: 'Grand Canyon, south rim'" }))
  .toBe("Mag03_Slide07_Grand-Canyon-south-rim.jpg"));
test("scan keeps its filename", () => expect(buildDownloadName(
  { origin: "scan", original_filename: "1980s_0119_a.JPG" })).toBe("1980s_0119_a.JPG"));
test("digital without a filename", () => expect(buildDownloadName({ origin: "digital" })).toBeNull());
test("no detail yet", () => expect(buildDownloadName(null)).toBeNull());
```

- [ ] **Step 3: Run** `npm test` → FAIL (modules missing).

- [ ] **Step 4: Implement** `device.js` and `downloadName.js`; make `Lightbox.jsx` import `buildDownloadName` and delete its local copy. `npm test` → PASS.

- [ ] **Step 5: Split the entry.** `main.jsx` renders `<Suspense fallback={null}>` around `lazy(() => isPhone() ? import("./phone/PhoneApp.jsx") : import("./App.jsx"))`. Move `import "maplibre-gl/dist/maplibre-gl.css"` and `import "./styles.css"` from `main.jsx` to the top of `App.jsx`. `PhoneApp.jsx` imports `./phone.css` only. In `Header.jsx`, when `wouldBePhone()` is true (a phone that chose desktop), show a "Phone version" link that calls `setUi(null)`; it renders nothing otherwise, so desktops see no change.

- [ ] **Step 6: Write `scripts/check-bundles.mjs`.** Read `dist/.vite/manifest.json`; from the entry whose `src` is `src/phone/PhoneApp.jsx`, walk `imports` (static only, not `dynamicImports`) transitively; fail (exit 1, listing offenders) if any reached chunk's `src` or module list matches `/components\/|maplibre|App\.jsx/`; also fail if the phone entry is missing. Print the phone chunk's total JS size.

- [ ] **Step 7: Verify.** `npm run build && npm run check:bundles` → passes. In a desktop browser, `http://10.0.1.121:5173/` is pixel-for-pixel today's app (compare gallery, lightbox, map band, admin menu). With `localStorage.ui = "phone"` the placeholder shows and "Desktop version" returns.

- [ ] **Step 8: Commit** `§16 slice 2: phone/desktop entry split, shared helpers, bundle guard`.

---

### Task 5: API client additions and grid headings

**Files:**
- Modify: `frontend/src/api.js`
- Create: `frontend/src/phone/headings.js`, `frontend/src/phone/headings.test.js`

**Interfaces:**
- Consumes: `PhotoOut.sort_date`, `PhotoOut.date_precision`, `origin`, `magazine_id` (Task 2); `POST /api/visit` (Task 3).
- Produces:
  - `api.js` `qs()` also maps `filters.sort` → `sort` and `filters.publishedAfter` → `published_after` (both omitted when falsy, so desktop requests are byte-identical). `api.visit()` → `send("POST", "/api/visit")`.
  - `headingFor(photo): string` and `groupByHeading(photos): Array<{ heading: string, photos: Photo[], start: number }>` (consecutive runs; `start` = index of the run's first photo in the input).

- [ ] **Step 1: Failing test** (`headings.test.js`):

```js
import { headingFor, groupByHeading } from "./headings";
const p = (o) => ({ origin: "digital", magazine_id: null, date_precision: "day", ...o });
test.each([
  [p({ sort_date: "2026-11-12" }), "November 2026"],
  [p({ sort_date: "1985-01-01", date_precision: "year" }), "1985"],
  [p({ sort_date: "1968-06-01", date_precision: "season" }), "1968"],
  [p({ sort_date: "1980-01-01", date_precision: "approx", origin: "scan" }), "1980s"],
  [p({ sort_date: "1971-01-01", date_precision: "approx", origin: "slide" }), "1971"],
  [p({ sort_date: "1962-09-01", date_precision: "year", origin: "slide", magazine_id: 4 }), "September 1962"],
  [p({ sort_date: null, date_precision: null }), "Undated"],
  [p({ sort_date: "2004-12-12", date_precision: null }), "December 2004"],
])("headingFor %#", (photo, want) => expect(headingFor(photo)).toBe(want));
test("groups consecutive runs and keeps start indexes", () => {
  const g = groupByHeading([p({ sort_date: "2026-11-12" }), p({ sort_date: "2026-11-02" }), p({ sort_date: "2026-10-30" })]);
  expect(g.map((x) => [x.heading, x.photos.length, x.start])).toEqual([["November 2026", 2, 0], ["October 2026", 1, 2]]);
});
```

- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implement — a photo with `magazine_id` always uses its `sort_date` month (the roll's start); parse `sort_date` as a plain `YYYY-MM-DD` string, never through `new Date()` (timezone shift). **Step 4:** `npm test` → PASS.

- [ ] **Step 5: Commit** `§16 slice 2: api sort/publishedAfter/visit; grid heading rules`.

---

### Task 6: Phone shell and grid

**Files:**
- Modify: `frontend/src/phone/PhoneApp.jsx`, `frontend/src/phone/phone.css`
- Create: `frontend/src/phone/TopBar.jsx`, `frontend/src/phone/Grid.jsx`, `frontend/src/phone/usePhotos.js`

**Interfaces:**
- Consumes: `api.photos`, `api.me`, `groupByHeading`, `setUi`.
- Produces:
  - `usePhotos(filters): { photos, total, counts: { people, events, places }, loading, error, loadMore(), reload() }` — `filters` is `{ people: string[], events: number[], places: string[], dateStart, dateEnd, sort: "asc" | "desc", publishedAfter }`; page size 120; a sequence token drops stale responses (same idea as `seqRef` in `App.jsx`).
  - `PhoneApp` owns `filters`, `openIndex: number | null`, and passes `onOpen(index)` to `Grid`. Sort is stored in `localStorage["phoneSort"]`, default `"desc"`.
  - CSS variables in `phone.css` for both themes, keyed on `document.documentElement.dataset.theme`; `PhoneApp` sets it from `me.theme` + `prefers-color-scheme`, as `App.jsx` lines 173–177 do.

- [ ] **Step 1: Build to SPEC §16.5 screen 1.** Top bar: title "Maegley Photos" with the count beneath (`total.toLocaleString()` + " photos"); sort toggle labelled "↓ Newest" / "↑ Oldest"; "Filter" button (inert until Task 9, shows a number when filters are active); ⋯ menu with "Desktop version" (`setUi("desktop")`) and "Sign out" (`/api/logout`). Grid: 3 columns, 2 px gaps, square `object-fit: cover` tiles with `loading="lazy"`, sticky-free headings from `groupByHeading`, an IntersectionObserver sentinel with `rootMargin: "800px"` calling `loadMore`. Empty result: "No photos match." and a "Clear filters" button.
- [ ] **Step 2: Missing/failed images (Review Focus 1).** A tile whose image errors swaps to a neutral placeholder block (no broken-image icon, no layout shift) and stays tappable.
- [ ] **Step 3: Scroll restoration.** When the viewer closes on index `i`, the tile `i` is scrolled into view (`block: "center"`, instant) if it is off-screen.
- [ ] **Step 4: Verify on dev** in a browser's device emulation at 390×844 and 844×390 with `localStorage.ui="phone"`: newest photos first with month headings; flipping to Oldest starts at the earliest year and ends with "Undated"; flipping back restores Newest and survives a reload; scrolling past 2,000 photos stays smooth (if it does not, add windowing by heading group and say so in the commit); roughly half of the newest tiles show the placeholder on dev (expected — files not on dev); the menu's "Desktop version" loads today's app and its header shows "Phone version" only under emulation.
- [ ] **Step 5:** `npm run build && npm run check:bundles && npm test` → pass. **Commit** `§16 slice 2: phone shell + newest-first grid`.

---

### Task 7: Viewer, info sheet, back button

**Files:**
- Create: `frontend/src/phone/Viewer.jsx`, `frontend/src/phone/InfoSheet.jsx`, `frontend/src/phone/Sheet.jsx`, `frontend/src/phone/useBackClose.js`, `frontend/src/phone/gestures.js`, `frontend/src/phone/gestures.test.js`, `frontend/src/phone/dateWords.js`, `frontend/src/phone/dateWords.test.js`
- Modify: `frontend/src/phone/PhoneApp.jsx`, `frontend/src/phone/phone.css`

**Interfaces:**
- Consumes: `photos`, `total`, `loadMore` from `usePhotos`; `api.photo(id)`; `api.logUsage("view", source_file)`.
- Produces:
  - `useBackClose(open: boolean, onClose: () => void)` — pushes one history entry when `open` becomes true; a `popstate` calls `onClose`; closing by any other means calls `history.back()` exactly once. On mount it discards a stale entry left by a reload (`history.state?.phoneLayer`).
  - `Sheet({ open, onClose, children, height })` — bottom sheet with dim backdrop, drag-down and backdrop-tap to close; used by Task 9 too.
  - `Viewer({ photos, total, index, onIndex, onClose, onLoadMore, onFilter })`; `onFilter({ kind: "people" | "places" | "events", id, label })`.
  - `gestures.js`: `classifySwipe({ dx, dy, dt, zoomed }): "next" | "prev" | "close" | null` — horizontal travel ≥ 60 px or velocity ≥ 0.5 px/ms and `|dx| > 2|dy|` → next (dx<0) / prev (dx>0); `dy ≥ 90` and `|dy| > 2|dx|` → close; anything while `zoomed` → null. `clampPan({ x, y, scale, vw, vh, iw, ih })` → `{ x, y }` keeping the image edge inside the viewport.
  - `dateWords(detail): string` — "12 November 2026" (`day`), "November 1968" (`month`), "Summer 1968" (`season`, from `date_raw` when it names one, else the year), "1985" (`year`), "1980s" (`approx` on a scan), "Undated" (no `date_start`).

- [ ] **Step 1: Failing tests** for `classifySwipe` (one case per rule above, plus a diagonal drag → null and a zoomed swipe → null), `clampPan` (image smaller than viewport centres; larger clamps each edge) and `dateWords` (one case per precision listed). Run → FAIL.
- [ ] **Step 2: Implement** the three pure modules → PASS.
- [ ] **Step 3: Build the viewer to SPEC §16.5 screens 4 and 5.** `display_url`; neighbours preloaded; pinch and double-tap zoom (double-tap toggles 1× ↔ 2.5× at the tap point); single tap toggles the controls; "N of total" counter; near the end of loaded photos call `onLoadMore`. A photo that fails to load shows "Couldn't load this photo" with swipe still working (Review Focus 1). Info sheet rows: Date, People, Place, Events, Caption; for slides also Wendel's notes and "Mag N · Slide M"; for a scan with `back_url` a "Show back" / "Show front" button that swaps the image. Tapping a person, place or event calls `onFilter` and closes the viewer; `PhoneApp` then sets that as the **only** filter. `touch-action: none` on the image stage; honour `prefers-reduced-motion` by dropping the slide animation.
- [ ] **Step 4: Back button (Review Focus 5).** Viewer and info sheet each use `useBackClose`. Verify: grid → open photo → open info → Back closes info → Back closes viewer → Back leaves the site only now; reload with the viewer open, then Back, does not strand a blank screen.
- [ ] **Step 5: Verify on dev** under touch emulation: swipe through 130+ photos (crosses a page boundary), zoom and pan, swipe down to close and land on the same tile; info shows correct data for one slide, one scan with a back, one digital photo; tapping a person name returns to a grid filtered to that person with one chip-less count change (chips arrive in Task 9).
- [ ] **Step 6:** `npm test && npm run build && npm run check:bundles` → pass. **Commit** `§16 slice 3: swipe viewer, info sheet, back-button handling`.

---

### Task 8: Share / save

**Files:**
- Create: `frontend/src/phone/share.js`, `frontend/src/phone/share.test.js`
- Modify: `frontend/src/phone/Viewer.jsx`

**Interfaces:**
- Consumes: `buildDownloadName` (Task 4), `api.logUsage`.
- Produces:
  - `shareName(detail, photo): string` — `buildDownloadName(detail)` with its extension forced to `.jpg` (the display derivative is always JPEG); fallback `photo-<id>.jpg`.
  - `prepareShare(url, name): Promise<File>` — fetches `url` as a blob, returns `new File([blob], name, { type: "image/jpeg" })`.
  - `canShareFile(file): boolean` — `!!navigator.canShare && navigator.canShare({ files: [file] })`.

- [ ] **Step 1: Failing test** for `shareName`: scan `1980s_0119_a.JPG` → `1980s_0119_a.jpg`; HEIC original `IMG_0601.HEIC` → `IMG_0601.jpg`; slide → `Mag03_Slide07_….jpg` unchanged; no detail, photo id 42 → `photo-42.jpg`. Run → FAIL; implement → PASS.
- [ ] **Step 2: Wire the button (SPEC §16.6).** When a photo becomes current, call `prepareShare(photo.display_url, name)` and keep the `File` in a ref keyed by photo id. The button's click handler is synchronous up to `navigator.share({ files: [file] })` — no `await` before it. If the file is not ready yet the button shows a spinner and is disabled. If `canShareFile` is false, render `<a href={display_url} download={name}>` labelled "Download" instead. An `AbortError` from the share sheet (user cancelled) is silent; any other error falls back to the download link. Log `api.logUsage("download", photo.source_file)` on both paths.
- [ ] **Step 3: Verify on dev** (http, so no share sheet): the button is a working Download link with the right filename for a slide, a scan and a HEIC digital photo; one `download` row appears in `usage_event` per tap. Note in the commit that the share sheet is unverified until prod (Task 11).
- [ ] **Step 4: Commit** `§16 slice 4: share / save from the viewer`.

---

### Task 9: Filter sheet and chips

**Files:**
- Create: `frontend/src/phone/FilterSheet.jsx`, `frontend/src/phone/Chips.jsx`, `frontend/src/phone/years.js`, `frontend/src/phone/years.test.js`
- Modify: `frontend/src/phone/PhoneApp.jsx`, `frontend/src/phone/TopBar.jsx`, `frontend/src/phone/phone.css`

**Interfaces:**
- Consumes: `Sheet`, `useBackClose` (Task 7); `usePhotos().counts`; `api.people()`, `api.events()`, `api.places()`, `api.photosMeta()`.
- Produces:
  - `years.js`: `yearChips(min, max): Array<{ decade: string, chips: Array<{ label, from, to }> }>` — newest decade first; one chip per year from 1990 on; before 1990 one chip per decade (`{ label: "1980s", from: 1980, to: 1989 }`), all under one row titled "Earlier". `tapChip(sel, chip): { from, to } | null` where `sel` is `{ from, to } | null` — nothing selected → the chip's span; one chip selected and a different chip tapped → the span covering both; tapping a chip that is an end of the selection → `null`; a range selected and a chip inside or outside it tapped → that chip alone. `rangeLabel(sel): string` — "2018", "2015–2018", "1980s", "1980–1995". `toDates(sel): { dateStart, dateEnd }` — `YYYY-01-01` / `YYYY-12-31`, both `null` when `sel` is null.

- [ ] **Step 1: Failing tests** for `years.js`: `yearChips(1941, 2026)` first group is "2020s" with 2026 first, last group is "Earlier" ending in `{ label: "1940s", from: 1940, to: 1949 }`; each `tapChip` rule above; `rangeLabel` for the four examples; `toDates({from:2015,to:2018})` → `2015-01-01` / `2018-12-31`. Run → FAIL; implement → PASS.
- [ ] **Step 2: Build to SPEC §16.5 screens 2 and 3.** Tabs People / Dates / More. People: search box (case-insensitive substring on name), rows of name + live count sorted by count descending, selected rows marked, zero-count rows greyed and not tappable unless selected. More: Events then Places, same row behaviour. Selections apply immediately through `PhoneApp`'s `filters`. Fixed bottom button "Show N photos" (N = live `total`) closes the sheet. Chips line under the top bar: one chip per selected person (first name only when unique among selected, else full name), event, place, and the year range (`rangeLabel`); each has ✕; a trailing "Clear"; horizontal scroll when it overflows. Filter button shows the count of active filters. Changing any filter scrolls the grid to the top.
- [ ] **Step 3: Verify on dev:** select Kate + 2015–2018 in under ten taps; the sheet closes to a grid with one chip line; counts in the sheet match desktop's rail for the same selection (compare against `http://10.0.1.121:5173/` in a desktop window); picking 1995 includes 1990s scans (SPEC §16.14, expected); two people selected returns photos with either (desktop rule); Back closes the sheet.
- [ ] **Step 4:** `npm test && npm run build && npm run check:bundles` → pass. **Commit** `§16 slice 5: filter sheet (people, dates, events, places) + chips`.

---

### Task 10: "New since your last visit" and resume

**Files:**
- Create: `frontend/src/phone/useVisit.js`, `frontend/src/phone/NewLine.jsx`
- Modify: `frontend/src/phone/PhoneApp.jsx`

**Interfaces:**
- Consumes: `api.visit()`; `filters.publishedAfter` (Task 5).
- Produces: `useVisit(onFreshVisit: () => void): { newSince: string | null, newCount: number }` — calls `api.visit()` on mount; on `visibilitychange` to visible, if more than 4 hours have passed since its last call, calls it again and then `onFreshVisit()`.

- [ ] **Step 1: Build.** `NewLine` renders nothing when `newCount === 0`. Otherwise "N new since your last visit · Show"; tapping sets `filters.publishedAfter = newSince` and the line reads "Showing N new · Show all" (tap clears it). It is not a chip and "Clear" in the chips line does not remove it. `onFreshVisit` (Review Focus 2): close viewer and sheets, clear all filters including `publishedAfter`, reload the grid from the top; sort preference is kept.
- [ ] **Step 2: Verify on dev.** In SQLite set the dev user's `visit_at` to two days ago and `prev_visit_at` to NULL, reload → the line appears with the count that `select count(*) from photo where visibility='published' and published_at > <that time>` gives; "Show" filters to exactly that many; reload within 4 hours keeps the same line; set `visit_at` to NULL, reload → no line. For resume: with the tab open, set `visit_at` to 5 hours ago, temporarily lower the hook's gap to 5 seconds, background and foreground the tab → grid resets and the line updates; restore the 4-hour constant before committing.
- [ ] **Step 3:** `npm run build && npm run check:bundles`; backend `tests.check_phone` and `tests.check_visibility` → pass. **Commit** `§16 slice 6: new-since-last-visit line; fresh start on resume`.

---

### Task 11: Polish, docs, release

**Files:**
- Modify: `SPEC.md` (§16 status line; add `### 16.15 Build log`), `STATUS.md`, `CLAUDE.md`, `README.md`
- Create: `/mnt/photos/photo-project/handoff/DEV-<date>-<NN>-phone-deploy.md` (+ one line in `LOG.md`)

- [ ] **Step 1: Polish pass** at 390×844, 360×740 and landscape: safe-area padding on top bar, sheets and the viewer's bottom button; every tappable control ≥ 44 px; no horizontal page scroll; dark and light themes both legible; reduced-motion honoured.
- [ ] **Step 2: Full check run.** Backend: `tests.check_phone`, `tests.check_visibility`, `tests.check_inbox`, `tests.check_write_contention`. Frontend: `npm test`, `npm run build`, `npm run check:bundles`. All pass; paste the outputs into the build log.
- [ ] **Step 3: Steve's phone pass on dev** — ask Steve to open `http://10.0.1.121:5173/` on his phone (LAN) and walk SPEC §16.12 except the share-sheet line. Fix what he reports before continuing.
- [ ] **Step 4: Docs.** SPEC §16 status → "BUILT, verified on dev"; §16.15 build log with deviations (ids endpoint has no `sort`; anything added such as windowing). STATUS.md: Current-state row for §16, `tests.check_phone` added to "Checks to run", share sheet listed under "Never confirmed" until prod. CLAUDE.md: one bullet under "What has shipped" and `frontend/src/phone/` in Layout. README: one line under "What it does".
- [ ] **Step 5: Commit, then stop for Steve's go to push.** Pushing and the deploy request are outward-facing; ask first.
- [ ] **Step 6: After Steve's go:** push; write the deploy request to ops per `~/projects/DEV-OPS-PROTOCOL.md` naming the commit, migration `f8a9b0c1d2e3` (additive, backfills `published_at` in one UPDATE over ~7,600 rows), a pre-deploy snapshot as rollback, and the acceptance check (`devread state`; `docker compose exec api python -m tests.check_phone` if ops runs checks in the api image, as with `check_inbox`).
- [ ] **Step 7: On prod, with Steve:** share sheet opens with the image and "Save Image" lands in the camera roll (iPhone); Android shows share or download; the "new" line appears on a second visit after a publish. Record the result in STATUS.md and SPEC §16.15.
