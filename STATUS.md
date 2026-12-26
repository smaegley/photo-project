# STATUS — read this first

**Purpose:** fast orientation for a drop-in session. Steve comes into this project
occasionally to triage a **prod issue**, a **bug**, or an **enhancement** — this file
should tell you where to look and what's already known, so you don't re-derive it.

**This file is a pointer, not a copy.** Design → `SPEC.md`. Environments/run →
`README.md`. Deploy/runbook → `infra/DEPLOY.md`. Restore → `infra/RESTORE.md`.
What lives *only* here: current deployment state, known-and-accepted issues, and the
gotchas that burn time.

**Last reviewed:** 2026-11-13 (§15 slice 1 deployed; see Current state). Previously 2026-08-04 (release prep: face tooling + person merge committed;
people/tag sync export staged; ops runbook at
`/mnt/photos/photo-project/handoff/DEV-2026-08-04-release-and-people-sync.md`).

---

## 30-second orientation

Private family archive: 1,140 digitized 35mm slides (1962–1976), shot and
hand-captioned by Steve's father Wendel. Browse by people/place/date/event + map +
timeline, with an admin curation layer. **Phase 1 is complete, frozen, and live.**
This is *not* a greenfield project — it's a maintenance-mode app.

- **Prod:** https://photos.maegley.org — LXC 209 (`10.0.1.178`), Docker Compose
  (`api` + `caddy`) behind a Cloudflare Tunnel + Cloudflare Access.
- **Dev:** VM 201 (`10.0.1.121`), this repo, no Cloudflare, dev-bypass auth.
- **Source of truth for data:** prod's `/opt/photo-project/data/photos.db`.
- **Stack:** FastAPI + SQLite + Alembic / React + Vite + MapLibre.

---

## Current state

| | |
|---|---|
| Repo HEAD (dev) | in sync with origin (docs may run ahead of prod by doc-only commits) |
| Deployed to prod | **`e852989`** — 2026-11-15 UTC (verified by `devread state`): §15 slices 1–8. Migration head `e7f8a9b0c1d2`. Rollback: snapshot `photos-20261114-162003`, images `rollback-ec419c3`. First of the day was `b4b5b9b`: §15 slice 1 (photo visibility + cull tool, migration `a3b4c5d6e7f8`); verified by `devread state`, 6,944 photos all `published`, leak check passed on prod (`OPS-2026-11-13-03`). Rollback: snapshot `photos-20261113-174015.db.gz`, images tagged `rollback-7dd7a72`. Before that: `7dd7a72` — 2026-08-05: the whole 2026-08 release (face tooling, person merge, Spouse fix, rotation override, migration `f2a3b4c5d6e7`) **plus the full data import** — verified exact match: 10,875 tags · 10,546 regions · 127 people · 13 rotations · 6,590 photos. See `OPS-2026-08-05-release-and-people-sync-done.md`. |
| ⚠ PROD IS AUTHORITATIVE | Steve is finishing the rotation sweep **on prod**. Prod is now ahead of dev for rotations/boxes (and everything else). **Never run `tags_io --import` on prod from the old dev export.** Next dev enrichment cycle: `load-prod-snapshot.sh` first, rebuild the dev-only face index, then export. |
| **§15 direct-to-prod ingest** | Designed + probed 2026-11-13 (SPEC §15). **Slice 1 (visibility + cull) LIVE ON PROD 2026-11-13**: migration `a3b4c5d6e7f8`, `queries.visible()`, Cull in the admin bar + lightbox, Manage ▾ → Culled photos. Run `cd backend && ../.venv/bin/python -m tests.check_visibility` after touching any photo-returning route. **Slice 2 LIVE ON PROD 2026-11-13 (`26e13cc`)**: LXC 209 is 6 GB / 4 cores; ingest image built; prod has its own face index (15,584 faces, 575 pending suggestions, 3,326 clusters; tags 10,875 / people 127 unchanged) — `OPS-2026-11-13-10`. **Review faces now works on prod.** ⚠ The first attempt took the site down for ~8 min: `detect_faces` held SQLite's write lock for minutes. Fixed in `26e13cc`; **any new batch job must pass `tests/check_write_contention.py`** (short write transactions AND a pause between them — the lock is not fair). Also live: Caddy cache fix `e40f538` (blank page after deploys). **Slice 3 LIVE ON PROD 2026-11-13 (`d133297`, `OPS-2026-11-13-13`)**: ingest core `app/ingest.py`, migration `b4c5d6e7f8a9`, Inbox screen + badge. First real ingest run by hand by ops: 450 photos staged as pending (Steve has started publishing from the Inbox), 1 known file error, 17 min, 0 lock errors. **Ingest only runs when ops starts it — no timer until slice 8.** Photo counts on prod now move daily; do not quote a total without checking. Also live: `8e3b6cf` numpy in the api image (`tests/check_api_image.py` must pass inside the api image). Dev holds 60 pending test photos from a `--limit 60` development run (dev only; prod will ingest for itself). **Slice 4 LIVE ON PROD 2026-11-14 (`0cf7e86`, `OPS-2026-11-14-01`)**: outings + triage `app/outings.py`, Inbox / Not selected / Missing from B2 tabs, rescue, outing event naming, reconcile `app/reconcile.py` (migration `c5d6e7f8a9b0`). **Reconcile is in `INGEST_RECONCILE=report` mode on prod — it lists, changes nothing — until a few nights' reports are clean; then DEV sends ops an `apply` request.** The untracked compose override on prod is retired. **Slice 5 (junk score `app/junk.py`, Likely junk tab, migration `d6e7f8a9b0c1`) LIVE ON PROD 2026-11-14 (`d90bcd5`, `OPS-2026-11-14-03`). `check_inbox` failed 6 reconcile checks on prod — a test-fixture fault, fixed in `3dbe651` (`OPS-2026-11-14-04`). Slice 6 (near-duplicate stacks `app/stacks.py`, migration `e7f8a9b0c1d2`) LIVE ON PROD 2026-11-14 (`ec419c3`, `OPS-2026-11-14-05`): 116 pending photos in 49 stacks, largest 6; `check_inbox` now passes on prod's data, so ops' blocker on `INGEST_RECONCILE=apply` is lifted — still only on DEV's explicit request with Steve's go.** Run `tests/check_inbox.py` after touching outings, the inbox routes or reconcile. Dev now holds the full 450-photo test batch (dev only). **Slice 7 (auto-tag strong matches `app/autotag.py`, `source='auto-face'`, pet marker in Manage people, auto-tagged audit) LIVE ON PROD 2026-11-14 (`932340a`, `OPS-2026-11-14-06`): Arya marked as a pet first, then 176 auto tags across 10 people, 2 pet matches skipped, 3 left for review.** **Slice 8 LIVE ON PROD 2026-11-15 UTC (`e852989`, `OPS-2026-11-15-01`)**: `photo-ingest.timer` runs the ingest at 07:30 America/Denver; `infra/job-status.sh` publishes retained status for ingest and backup to MQTT; Home Assistant sends a Telegram on an ingest failure and at 09:00 Mountain if either job has not reported in 26 h; snapshot KEEP 28. **All 8 slices of §15 are live.** To see last night's run: `ssh devread@10.0.1.178 "journal ingest 400" | grep -E "INGEST_RESULT|reconcile"` (`OPS-2026-11-15-02`). **Dev is code-only from here on** — no new ingest/enrichment cycles on dev. |
| Dev-only face reviews | **Not carried to prod — Steve's ruling, 2026-11-13, no exception (SPEC §15.2 decision 19a).** Dev holds 369 tags / 3 people / rejections from an August review that prod never received; Steve re-reviews on prod. Do not propose a transfer. Dev is knowingly out of sync. |
| ⚠ Time zones | Proxmox host = America/Denver, **LXC 209 = UTC**. vzdump is 02:00 Mountain; the "03:30" DB snapshot is 03:30 **UTC** (20:30 Mountain the evening before). Write timers with an explicit zone. |
| Dev-only leftovers | §14 embeddings/suggestions/clusters (by design, §14.8a — rebuilt per cycle, not synced) |
| Removed photo | `Photo Album/2004/December/2004-12-12-006.JPG` was corrupt at the source (LR). **⚠ Correction 2026-11-13 (ops, verified by listing): it is NOT gone from B2** — the original key is still there and a byte-identical copy was uploaded 2026-08-06 at `Photo Album/2004/2004-12/2004-12-12/2004-12-12-006.JPG`. Steve to fix or delete at the source. Earlier note said: Steve deleted it from B2 2026-08-05; prod row removal is with ops (`DEV-2026-08-05-remove-corrupt-photo-row.md`). **Prod count becomes 6,589**; dev says 6,590 until its next snapshot refresh |
| — includes (2026-07-24) | **§12 Scanned Photos LIVE** (770 scans) + §10.15/§10.16 backlog + lightbox/Places fixes; migration `a7b8c9d0e1f2`; FilterRail "Friends & others" for linked viewers; Manage-People modal Save no longer clips |
| Last deploy before that | `d0d8ade` — 2026-07-14, §10.15 + §10.16 |

> **✅ SCANNED PHOTOS DEPLOYED & VERIFIED ON PROD (2026-07-24).** The whole §12 build
> plus Steve's **770 real FastFoto scans** (1940s–2000s) are live: All Photos mixed
> timeline, Scanned Photos tab, 78 scan people (incl. pets Abby/Toby/Floyd/Muffy),
> back-of-photo scans. This single deploy also cleared the §10.15/§10.16 backlog and
> the 4 held lightbox/Places-rail fixes, and applied migration `a7b8c9d0e1f2`.
>
> **People/events came from the Lightroom catalog, not file XMP** (§12.13): file
> export silently drops keywords whose `includeOnExport=0` (18-yr-old person keywords
> had it off — 113 photos exported empty). `read_lrcat.py` → sidecar `lr_people.csv`;
> `import_photos --people-csv`; `seed_people.py`. The `.lrcat` stayed on the Mac.
>
> **Re-scans / new batches later:** repeat the §12.13 path — Steve exports + tags in
> LR → `read_lrcat` (Lightroom closed) regenerates the two CSVs → review
> `people_seed.csv` → `seed_people` → `import_photos --people-csv` → `prewarm`. All
> idempotent + additive; **never** `import_data.py`.
>
> **Dev leftovers:** the 806 sorted files under `/mnt/photos/library/photos/`, the
> seeded scan people, the 933 MB `Lightroom Database-v13-3.lrcat` in
> `/mnt/photos/lrcat-drop/`, and a dev backend on :8077. (The 8 probe photo rows and
> `deirdre_carlile` were **deleted 2026-08-05** — dev's photo set now matches prod's
> 6,590 exactly; backup in `data/backups/photos-20260805-160833.db.gz`.)

> **✅ §13 DIGITAL PHOTOS — SHIPPED TO PROD (2026-07-27).** All six slices built and
> deployed. Prod holds **6,590 photos** (1,140 slides + 770 scans + **4,680 digital**),
> spanning 1999–2026. Digital masters live in **Backblaze B2**; the app serves locally
> cached derivatives and never touches B2 while browsing. Four view tabs
> (All / Slide / Scanned / Digital). Full design + build log: **SPEC §13**.
>
> **🔨 §14 FACE MATCHING — BUILT AND IN USE, DEV ONLY.** Design + probes in SPEC §14.
> 14,245 faces detected across 6,598 photos; **10,280 enrolled regions**; review complete
> (1,029 suggestions accepted / 48 rejected, 81 groups named, 380 ignored) and Steve is
> now auditing mis-tags. UI: **⚙ Admin → Manage ▾ → Review faces…** — five tabs
> (Suggestions · Unknown faces · Check accepted · Missing thumbnails).
>
> **The hand-off to prod EXISTS: `app/tags_io.py`.** `--export` on dev → 0.21 MB file →
> `--import [--prune]` on prod. Verified against a prod-shaped DB to exact parity. Review
> work is a one-time cost, not per-environment. **Nothing has been shipped to prod yet.**
>
> Key decisions — don't re-litigate:
> - **Enrichment runs on dev and EXPORTS to prod** (§14.8a). Export keys on
>   **`source_file`**, never `photo.id` — row ids differ per database.
> - **Match threshold 0.45** (P-F3, measured). Below it → unknown-face clusters.
> - **Suggest, never auto-apply.** ~4.6% of strangers still clear 0.45.
> - **Pets are detected but not separable** — all dogs look alike to ArcFace; split by hand.
> - **Face size is the origin-independent audit signal.** Many mis-tags came straight
>   from the Lightroom catalog and have no confidence score at all.
>
> **⚠ A dev DB refresh (`scripts/load-prod-snapshot.sh`) destroys the §14 work** — 14,245
> faces is ~82 min of CPU to rebuild, plus `import_faces` (~1 min) and `import_digital`
> (~4 min). Build/keep the export path before refreshing dev.
>
> **Open, non-blocking:** 26 unnamed GPS locations (Steve naming them on prod);
> `import_digital` HEADs all 4,704 keys every run (fix before the weekly sync becomes
> routine); derivative-cache split off the backed-up library mount (~4.5 GB, deferred to
> the §14 deploy).

Re-confirm prod's actual HEAD any time it matters — it's one command, and this table
is only as good as its last update:

```bash
ssh -i ~/.ssh/proxmox_lxc root@10.0.1.178 'cd /opt/photo-project && git rev-parse --short HEAD'
```

### Scanned-photos rollout — Ops-agent runbook (2026-07-24)

Everything on the **dev** side (VM 201) is staged and verified: the 806 files are
sorted into decade folders under `/mnt/photos/library/photos/`, the two CSVs are in
`/home/aiuser/projects/photo-project/data/review/`, and the code is on `origin/main`.
**These steps run on prod (LXC 209) and need prod access — they are the Ops agent's.**
Every step is additive/non-destructive; **never** run `import_data.py`.

1. **Deploy the code** (also finally ships all held §12 + the 4 lightbox + Places-rail
   fixes; runs migration `a7b8c9d0e1f2` — adds columns + backfills slides
   `sort_date`/`is_family=1`; additive):
   ```bash
   cd /opt/photo-project && git pull
   DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build   # OOM-watch (box is 4 GB / 2 cores per ops 2026-11-13)
   ```
2. **Copy the image files** dev → prod (decade folders; `data/` is gitignored so files
   travel out-of-band, NOT via git):
   ```bash
   rsync -a --info=progress2 aiuser@10.0.1.121:/mnt/photos/library/photos/ \
         /mnt/photos/library/photos/            # expect 770 fronts + 36 backs
   ```
3. **Copy the two CSVs** dev → prod (also gitignored):
   ```bash
   rsync -a aiuser@10.0.1.121:/home/aiuser/projects/photo-project/data/review/{lr_people.csv,people_seed.csv} \
         /opt/photo-project/data/review/
   ```
4. **Seed the ~58 new people** (idempotent; creates person+alias rows, syncs
   is_family/notes; the reviewed CSV marks 40 family / 34 friends / 4 pets):
   ```bash
   docker compose exec api python -m app.seed_people --dry-run   # expect created ~58, refused 0
   docker compose exec api python -m app.seed_people
   ```
5. **Import the scans** using the **Lightroom-catalog sidecar** (people/events come
   from `lr_people.csv`, NOT the files — file XMP silently drops
   `includeOnExport=0` tags):
   ```bash
   docker compose exec api python -m app.import_photos --dry-run --people-csv lr_people.csv
   # expect: 770 new, ~1222 people tags, 0 unresolved, 36 backs, 2 unmatched kw (Steve's/Karen's Wedding — ignore)
   docker compose exec api python -m app.import_photos --people-csv lr_people.csv
   ```
6. **Prewarm** thumbnails + display derivatives:
   ```bash
   docker compose exec api python -m app.prewarm
   ```

**Verify:** All Photos shows the mixed 1940s–2000s timeline; Scanned Photos tab has
770; People filter → "Friends & others" shows the pets incl. **Abby (32) / Toby (46)**.
Dev counts to match: 770 scan photos, `abby`/`toby`/`floyd`/`muffy` persons with
`notes='pet'`.

**§10.16 is deployed but not yet behaviourally confirmed.** The fix only shows itself
on a *cold* visit after >15 minutes away — a warm gallery never reproduced the bug in
the first place, so "it looks fine" right after a deploy proves nothing. The real
signal is this going quiet across a cold visit:

```bash
docker compose logs --tail=200 api | grep -i 'QueuePool\|TimeoutError'   # expect nothing
```

Also confirm `last_login` still advances on page loads (it moved from the tiles to the
`/api/photos` call in §10.16). If it has stopped moving, the `touch=False` split is
wrong. Check via **⚙ Admin → Manage users**, or:

```bash
docker compose exec api python -c "
from app.database import SessionLocal; from app import models as m
print([(u.email, str(u.last_login)) for u in SessionLocal().query(m.User).all()])"
```

Unrelated but easy to miss: `scripts/apply-notes-patch-20260707.py` (Ryan's 3 caption
+ 440 notes OCR corrections) is a **separate idempotent data patch** that no deploy
applies; it supports `--dry-run`.

---

## Triage playbook

### "Prod is down / behaving oddly"
Work outside-in; the layers are independent and each has a distinct failure signature.

```bash
ssh -i ~/.ssh/proxmox_lxc root@10.0.1.178
systemctl status cloudflared          # tunnel up? edge 502 = tunnel/ingress
docker compose ps                     # in /opt/photo-project — api + caddy running?
docker compose logs --tail=50 api     # app errors, migration failures
curl -s http://127.0.0.1:8080/        # Caddy serving locally?
docker compose exec api python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8077/health').read().decode())"
```

Reading the signals:
- **502 at the edge but local `curl` works** → tunnel ingress target is wrong.
- **`/health` says `"auth":"dev-bypass"` in prod** → `.env` is missing/empty. This is
  a real failure mode, not cosmetic: every visitor silently becomes admin-as-Steve.
  See Known issue #1.
- **Whole hostname returns the Access login page** → expected. The entire site is
  behind Access, so external health checks *always* look like this. Verify internally.
- **SQLite "malformed disk image"** → stale `-wal`/`-shm` next to a swapped-in DB.
  See Known issue #3.

### "Bug in the app"
1. Reproduce on **dev** (VM 201), never prod. Prod's DB is the source of truth.
2. Need real data? `scripts/load-prod-snapshot.sh` — one-directional, integrity-checked,
   handles WAL cleanup. It is the *good* path; use it rather than improvising a copy.
3. `SPEC.md` §10 is the build log and is current where it refines §§1–9 — check it
   before assuming the frozen §§1–9 design describes today's behavior.

### "Enhancement"
- Open/deferred items: `SPEC.md` §10.7. Phase 2 (non-slide ingest) is designed in
  §11; **Phase 2a "Scanned Photos" (origin=scan) is BUILT & VERIFIED ON DEV**
  (2026-07-17, migration `a7b8c9d0e1f2`, §12.12) — only the **prod rollout (slice 7)**
  remains. Scan importer: `docker compose exec api python -m app.import_photos
  [--dry-run]` then `python -m app.prewarm`; non-destructive, reviews to
  `./data/review/*.csv`. **Dev carries sample scan rows + a `deirdre_carlile`
  test person** from verification (harmless; cleared on the next prod-snapshot
  refresh). Dev DB backed up to `/tmp/photos.db.pre-scan-bak` before the migration.
- Ship path: dev → commit → push → on LXC 209
  `git pull && DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build`
  (migrations auto-run on `api` start). Full runbook: `infra/DEPLOY.md`.

---

## Known and ACCEPTED issues — do not "helpfully" fix

Found in the 2026-07-14 review. **Steve reviewed these and accepted the risk.** They
are recorded so future sessions don't rediscover them, re-litigate them, or burn a
session fixing what was a deliberate call. Raise them only if they actually cause the
problem being triaged, or if Steve asks.

1. **Auth fails open to admin if `.env` is missing.** `config.py:20-23` defaults
   `cf_access_*` to `""` and `dev_user_role` to `"admin"`; `auth.py:58` derives dev
   mode from *absence* of config; `docker-compose.yml:12-13` interpolates
   `${CF_ACCESS_TEAM_DOMAIN}` with no `:?` guard, so a missing `.env` starts cleanly
   and serves everyone as admin-as-Steve. Cloudflare Access still gates *who* reaches
   the app, so blast radius is family-only. Fix if ever wanted:
   `${CF_ACCESS_TEAM_DOMAIN:?set in .env}`.
   *Note the docstring at `auth.py:8-9` claims the opposite ("production is never
   accidentally open") — the reasoning there is inverted. Don't trust that comment.*

2. ~~**Nightly snapshot verification is a no-op.**~~ **FIXED 2026-07-27.**
   `infra/db-snapshot.sh` used to read the photo count from the **source** DB, so the
   reassuring `1140 photos` in the log said nothing about the snapshot. It now gunzips
   the finished artifact, runs `PRAGMA integrity_check` + a non-empty photo count on
   *that*, and exits non-zero (failing the systemd unit) rather than keeping a bad file.
   Snapshots are also staged as `.partial` and `mv`'d into place only after passing —
   so the B2 off-site sync can never copy a half-written or unverified `.gz`.
   **⚠ FIXED IN GIT, NOT ON PROD.** Prod still runs the old script until it pulls, so
   until then the nightly B2 round-trip check in `photo-db-offsite.sh` is the *only*
   verification running in production.

3. ~~**`infra/RESTORE.md` doesn't remove `-wal`/`-shm`** before gunzipping over
   `photos.db`.~~ **FIXED 2026-07-27.** The runbook now removes the sidecars before
   writing (they belong to the *old* DB — replaying them is the "malformed disk image"
   corruption), makes the pre-restore backup via the online backup API instead of `cp`
   (which silently yields a stale copy — see the WAL gotcha below), and sanity-checks
   the restored file with `integrity_check` instead of comparing to a hardcoded ~1140.

4. **Snapshots share a disk with the live DB.** `/opt/photo-project/snapshots/` sits
   on the LXC root disk alongside `data/photos.db`; disk loss takes both.
   **Off-box coverage is now documented (2026-07-27, Steve supplied the job config) —
   see `infra/RESTORE.md`:** Proxmox job, daily 02:00, **mode Stop** (quiesces SQLite —
   keep it), → **SynDS418**, retention 5 daily / 1 weekly / 6 monthly, LXC 209 included.
   **✅ The DB is now off-site (Ops agent, 2026-07-27):** `photo-db-offsite.sh` replicates
   each snapshot direct from LXC 209 to B2 `maegley-apps-offsite/photo-album/db/`,
   **90-day retention**, verified by pulling the object back down and integrity-checking
   it, with Telegram alerting on failure. Direct rather than via the DS418 by Steve's
   call — the NAS shouldn't be another failure point. Full details: `infra/RESTORE.md`.
   **✅ Restore-drilled 2026-07-27 and PASSED** — both the newest snapshot and a pre-scan
   one that existed *only* in B2 (local retention had pruned it). Recovery well under a
   minute; the old-schema path works (a snapshot one migration behind was upgraded on
   container start, then served 200s). Prod untouched. Re-run:
   `/usr/local/sbin/restore-drill.sh` on LXC 209. Details + timings in `infra/RESTORE.md`.
   **Still open:** the whole-container **vzdump restore is undrilled** (needs a spare
   VMID + storage on NUC2c); whole-LXC backups aren't off-site yet (container-rebuild
   speed, not archive meaning); and alerting catches "ran and failed" but not "never ran"
   (needs a dead-man's switch).

5. **Lower severity, all accepted:** frontend builds on the prod box (4 GB / 2 cores per ops 2026-11-13; older notes say 2 GB) during
   `docker compose up --build` (OOM risk mid-deploy); `/api/admin/geocode` can starve
   the ~40-thread pool (sync routes + 1.1s sleep + 30s timeout); `iss` not verified in
   the Access JWT (signature/`aud`/`exp` *are*, and RS256 is pinned); concurrent undos
   can double-apply an inverse (lossy re-encode for `photo_rotate`); doc drift —
   ~~`RESTORE.md` and `backend/.env.example` say the library is mounted read-only~~
   **(fixed 2026-07-27** — both now say read-write, which compose does and rotation
   requires; confirmed on prod by `findmnt`: `rw,relatime,stripe=16`).

**Verified sound in the same review** — don't re-audit without reason: no SQL
injection (ORM throughout; only literal PRAGMAs use `execute()`); path traversal
correctly guarded in `routers/images.py:33-38` (resolve-then-contain, catches symlink
escapes); all 27 `/api/admin/*` routes role-gated; `database.py` WAL + `busy_timeout`
+ FK enforcement correct.

---

## Gotchas that waste time

- **"78 modified files" with zero content changes.** Steve's Mac mounts this repo over
  SMB (`//aiuser@10.0.1.121/projects`), which reports the exec bit on everything, so
  git sees `100644 → 100755` on every tracked file. **The tree is clean.** Don't commit
  them — prod deploys via `git pull` and would flip every file to `100755` for no
  benefit. Fix is `git config core.filemode false` (that `.git/config` is the VM's,
  shared over SMB — harmless there, since the VM's native filesystem already sees 644).
- **`data/review/*.csv` splits into REPORTS (overwritten) and INPUTS (durable).** The
  importers regenerate `unresolved_*.csv` / `unmatched_*.csv` on **every run**, so
  decisions typed into one of those are destroyed by the next import and nothing reads
  them back. The reviewed copy always lives under a separate `*_seed_*.csv` name, which
  a seeder consumes: `people_seed*.csv` → `seed_people`, `events_seed*.csv` →
  `seed_events`, `places_seed*.csv` → the admin pin editor. Nearly cost Steve 51
  keyword decisions on 2026-07-27. If you hand someone a review file, say which kind it
  is.
- **Rotating a photo must rotate its face boxes too.** `photo_person.region_*` and
  `face.x/y/w/h` are normalized to the image *as stored*, so rotating pixels without
  rotating boxes leaves every face outline pointing somewhere else — silently. Fixed
  2026-07-27 (`_rotate_regions`), but it is the shape to watch for: any future operation
  that transforms an image has to transform its geometry. **Digital photos cannot be
  rotated at all** — B2 masters are read-only, and rotating only the cached derivative
  would be undone by the next prewarm; the endpoint now refuses with an explanation.
- **The api image ignores your command and migrates the DB.** `ENTRYPOINT` is
  `backend/entrypoint.sh`, which runs `alembic upgrade head` then `exec uvicorn` — and it
  never references `"$@"`. So `docker run <image> python -c '...'` does **not** run that
  python: it migrates whatever DB is mounted and starts the server. Anything inspecting a
  DB (a restored snapshot, a backup) must use the **host** `python3` or
  `docker run --entrypoint python3`. Cost the Ops agent a drill run on 2026-07-27 — the
  inspection container silently upgraded the artifact it was measuring. (`docker compose
  exec api ...` is fine — exec bypasses ENTRYPOINT entirely.)
- **Working backups belong in `data/backups/`, NOT the session scratchpad.** Take one
  before any destructive step with the hardened, self-verifying script:
  ```bash
  DB=$PWD/data/photos.db OUTDIR=$PWD/data/backups KEEP=10 bash infra/db-snapshot.sh
  ```
  Why there: `data/` is on the **root disk**, which IS in VM 201's 00:15 vzdump, and it's
  gitignored so family data never reaches git. **`/mnt/photos` is NOT backed up** —
  `backup=0` was set on that disk 2026-07-27, so anything staged there is unprotected.
  Learned the hard way: a session's backups written to `/tmp` were **wiped by the VM
  reboot** that same day. The method (SQLite online backup API) was right; the location
  was not.
- **`cp data/photos.db` is NOT a backup — it silently gives you a stale one.** The DB
  is in WAL mode, so recent commits live in `photos.db-wal` until a checkpoint. A plain
  `cp` of just the main file produced a copy with **1,148 photo rows against a live
  1,918** (2026-07-27) — it predated the whole scan import, with no error anywhere.
  Diffing against it looks like catastrophic data loss that never happened. Use the
  online backup API (`sqlite3.Connection.backup`, as `infra/db-snapshot.sh` does) or copy
  `photos.db` + `-wal` + `-shm` together. Same family as known issue #3.
- **Connection/streaming bugs are invisible on loopback.** §10.16's pool exhaustion
  could not be reproduced by a 60-tile burst on dev — localhost streams instantly, so
  nothing stays pinned. It only appeared with *slow-reading clients* standing in for
  tunnel latency (9.56s vs 0.03s). If prod misbehaves under load and dev looks fine,
  simulate the slow client before concluding it's environmental.
- **`db.get()` cannot see rows added earlier in the same transaction.** Bulk-accepting
  face suggestions blew up with `UNIQUE constraint failed: photo_person.photo_id,
  photo_person.person_id` because a batch can hold **two faces of one person in one
  photo** (mis-detection, reflection, photo-of-a-photo). Each `db.get` returned None, both
  inserts queued, and the flush failed — taking the *whole* batch down. Any bulk writer
  here must track what the request has already queued, not just what the DB holds. It
  only bites at scale: 3 such pairs existed in 1,003 suggestions, so small batches passed
  and Steve's 171 did not.
- **Vite dying at startup with `ENOSPC: System limit for number of file watchers
  reached` is a HOST limit, not a code fault.** The VM shares its inotify budget with
  VS Code Server, which watches the whole workspace; when that's exhausted Vite can't
  start, and it looks like a broken frontend. Raising `fs.inotify.max_user_watches`
  needs root (ask ops). Already mitigated in `frontend/vite.config.js` —
  `server.watch.usePolling`, which needs no watchers at all and costs a few % CPU, so
  dev startup no longer depends on what else is running.
- **Dev backend must bind `0.0.0.0`**, not `127.0.0.1`, or Steve's Mac can't reach it
  over the LAN. A dev box unreachable from the LAN is *always* a binding problem —
  dev has no Cloudflare in front of it.
- **`pkill -f uvicorn` kills your own shell** (the pattern matches its own argv). Kill
  by port instead — see `REVIEW-FIXES.md` §0 for the exact incantation.
- **Never run `importer/import_data.py` on prod** — it's destructive (SPEC §11.8). Use
  `apply_lr_people.py` / `import_photos.py`.
- **macOS `._*` AppleDouble files** litter the library folders. Safe to delete.
- **BuildKit is disabled on the prod host** (`DOCKER_BUILDKIT=0
  COMPOSE_DOCKER_CLI_BUILD=0`) — a NUC2c kernel/runc crash, not a preference. Keep it.

---

## Maintaining this file

Update the **Current state** table on every deploy, and add to **Known and accepted
issues** whenever a review turns something up that isn't being fixed. Keep it short —
if it grows into a second changelog it stops being read, and `SPEC.md` §10 is already
the build log. Durable facts belong in `CLAUDE.md`; volatile state belongs here.
</content>
</invoke>
