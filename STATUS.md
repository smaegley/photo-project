# STATUS — read this first

**Purpose:** fast orientation for a drop-in session. Steve comes into this project
occasionally to triage a **prod issue**, a **bug**, or an **enhancement** — this file
should tell you where to look and what's already known, so you don't re-derive it.

**This file is a pointer, not a copy.** Design and build history → `SPEC.md`.
Environments/run → `README.md`. Deploy/runbook → `infra/DEPLOY.md`. Restore →
`infra/RESTORE.md`. What lives *only* here: current deployment state,
known-and-accepted issues, and the gotchas that burn time.

**Last reviewed:** 2026-12-26 (stale sections removed; prod state checked with
`devread`). Deploy-by-deploy history is in SPEC §10–§15 and `git log`, not here.

---

## 30-second orientation

Private family photo archive, 1940s–2020s, in one interleaved timeline: Wendel's
1,140 hand-captioned 35mm slides (1962–1976), FastFoto scans of prints, and digital
photos whose masters live in Backblaze B2. Browse by people/place/date/event + map,
with an admin curation layer. **Live and in family use since 2026-08-05.** New phone
photos reach prod by themselves every night and wait in an admin-only Inbox.

- **Prod:** https://photos.maegley.org — LXC 209 (`10.0.1.178`), Docker Compose
  (`api` + `caddy`, plus an `ingest` image for batch jobs) behind a Cloudflare
  Tunnel + Cloudflare Access.
- **Dev:** VM 201 (`10.0.1.121`), this repo, no Cloudflare, dev-bypass auth.
  **Dev is for code only** (Steve, 2026-11-13) — no ingest or enrichment cycles here.
- **Source of truth for data:** prod's `/opt/photo-project/data/photos.db`, including
  people tags and the face index.
- **Stack:** FastAPI + SQLite + Alembic / React + Vite + MapLibre.

---

## Current state

Check prod before claiming anything about it — it is one command, and this table is
only as good as its last update:

```bash
ssh devread@10.0.1.178 state      # also: status, log, units, journal, snapshots, help
```

| | |
|---|---|
| Deployed to prod | **`ff83587`** — 2026-12-26 21:56 UTC: the phone interface (§16). Migration head `f8a9b0c1d2e3`. Rollback point: snapshot `photos-20261226-215217` (7,753 photos) and images tagged `rollback-e852989`. Before that: `e852989`, 2026-11-15, all 8 slices of §15. |
| Library size | 7,611 photos at the 2026-12-26 03:30 UTC backup (1,140 slides, the rest scans and digital). **It moves daily — do not quote a total without checking.** |
| Nightly ingest | `photo-ingest.timer`, 07:30 America/Denver. Lists B2, stages new photos as `pending`, runs faces, matching, auto-tag, outings, junk score, near-duplicate stacks. Last run: `ssh devread@10.0.1.178 "journal ingest 400" \| grep -E "INGEST_RESULT\|reconcile"`. |
| Reconcile | **Still `INGEST_RECONCILE=report` on prod** — it lists moved/deleted/replaced B2 photos and changes nothing. Switching to `apply` is a DEV request to ops and needs Steve's go. Reports for 2026-12-21…26 were all zeros. |
| Backups | `photo-backup.timer`, 03:30 **UTC**: verified snapshot (28 kept locally) pushed to B2 (90 days) with a round-trip check. Home Assistant sends a Telegram when ingest fails and at 09:00 Mountain if either job has not reported in 26 h. Whole-LXC vzdump 02:00 Mountain to the NAS. Details: `infra/RESTORE.md`. |
| ⚠ Prod is authoritative | Steve tags, reviews faces and rotates **on prod**. **Never run `tags_io --import` or `faces_io --import` on prod** (SPEC §15.13). Those tools stay in the repo; they are out of the runbooks. |
| Dev database | Refreshed 2026-12-26 from prod snapshot `photos-20261226-143021` (7,611 photos; taken just before that morning's ingest, so without its 142). The dev-only August face review (369 tags / 3 people) was dropped by that refresh, as ruled (SPEC §15.2 decision 19a); the pre-refresh DB is `data/backups/photos-20261226-185457.db.gz`. Images for photos added on prod after 2026-11-14 may be missing on dev — ops copied everything up to 2026-12-26 (`OPS-2026-12-26-02`). Dev is migrated to `f8a9b0c1d2e3`. To refresh again: ask ops to drop a snapshot in `data/incoming/`, then `scripts/load-prod-snapshot.sh`. A prod snapshot now includes the face index, so the old preserve/restore ritual is gone. |
| ⚠ Time zones | Proxmox host = America/Denver, **LXC 209 = UTC**. Write timers with an explicit zone. |
| Corrupt master | `Photo Album/2004/December/2004-12-12-006.JPG` is corrupt at the source (Lightroom). It is still in B2 under two keys (ops, 2026-11-13). Steve to fix or delete at the source. |

### What is live, by SPEC section

| SPEC | What | Live since |
|---|---|---|
| §1–§10 | Slides: gallery, facets, map, lightbox, Rolls, admin/curation, undo, roles | 2026-07 |
| §12 | Scanned prints (`origin=scan`), backs, family vs "Friends & others" | 2026-07-24 |
| §13 | B2-backed digital photos (`origin=digital`), cached derivatives | 2026-07-27 |
| §14 | Face detection, matching, Review faces, person merge, rotation override | 2026-08-05 (data), 2026-11-13 (index built on prod) |
| §15 | Direct-to-prod ingest: visibility + cull, Inbox, outings, junk, stacks, auto-tag, nightly timer + alerts | 2026-11-13 … 11-15 |
| §16 | Phone interface: its own app for phone-sized screens (grid, viewer, share/save, filter sheet, "new since your last visit") | 2026-12-26 |

### Checks to run after touching these areas

From `backend/`, with `../.venv/bin/python -m`:

- `tests.check_visibility` — any route that returns photos or images. A pending or
  culled photo must not reach a viewer by any route.
- `tests.check_write_contention` — **any batch job.** A job that held SQLite's write
  lock for minutes took prod down for ~8 minutes on 2026-11-13. Short write
  transactions *and* a pause between them; the lock is not fair.
- `tests.check_inbox` — outings, the inbox routes, reconcile.
- `tests.check_phone` — `sort`, `published_after`, `published_at` stamping, `/api/visit`.
- `tests.check_api_image` — inside the api image, after a dependency change.

From `frontend/`, after touching `src/phone/`, `src/shared/` or `main.jsx`:

- `npm test` — Vitest, the phone app's pure logic.
- `npm run build` — also runs `scripts/check-bundles.mjs`: the phone and desktop apps
  must not import each other (SPEC §16.9). The Docker build fails on a violation.

### Decisions already made — don't re-litigate

- **New digital photos ingest on prod, not dev** (§15, reverses §14.8a). Retired for
  new photos: `read_lrcat --digital`, `digital_sidecar.csv`, `import_digital`, and
  `--prune` above all — with no sidecar a prune reads "everything is unselected".
- **People are tagged in the app, not Lightroom.** Lightroom stays the photo/B2
  pipeline.
- **Face match threshold 0.45; auto-tag only at 0.65 and above, never pets.** Below
  0.65 it is a suggestion for Steve. Auto tags carry `source='auto-face'` and are
  listable and reversible as a set.
- **Pets are detected but not separable** — all dogs look alike to ArcFace. A person
  marked as a pet is skipped by auto-tag.
- **Cull is a reversible hide**, remembered so ingest never brings the photo back.
  Nothing is deleted from B2 or the library.
- **Export/import keys on `source_file`, never `photo.id`** — row ids differ per
  database.
- **Lightroom file export drops keywords with `includeOnExport=0`** (§12.13). Read
  people from the catalog, not file XMP, if that path is ever used again.

### How new photos arrive

- **Digital:** Steve syncs to B2; the nightly ingest stages them in the Inbox; Steve
  publishes or culls there. No DEV or ops step.
- **Scans:** a Lightroom Publish Service writes onto dev's
  `/mnt/photos/library/photos/<decade>/` over SMB. DEV verifies the batch; ops runs
  the rsync / `import_photos` / `prewarm` runbook in
  `/mnt/photos/photo-project/handoff/DEV-2026-08-06-scan-batch-pipeline.md`. Additive
  and idempotent. **Never** `import_data.py`.

### Never confirmed — don't assume either way

- **§10.16 pool fix:** deployed 2026-07-14, never checked on a cold visit. The signal
  is `QueuePool` / `TimeoutError` staying out of the api log (an ops command).
- **`scripts/apply-notes-patch-20260707.py`** (Ryan's 3 caption + 440 notes OCR
  corrections): a separate idempotent data patch that no deploy applies. No record
  here that it ran on prod. It supports `--dry-run`.
- **26 unnamed GPS locations** Steve was naming on prod (as of 2026-07).

---

## Triage playbook

### "Prod is down / behaving oddly"
Work outside-in; the layers are independent and each has a distinct failure signature.
**DEV has no shell on prod.** Start with `ssh devread@10.0.1.178 units` and
`journal`; the commands below run as root on LXC 209 and are ops' (or Steve's) — send
ops a handoff request rather than inferring the answer.

```bash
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
2. Need real data? Ask ops to drop a prod snapshot in `data/incoming/`, then
   `scripts/load-prod-snapshot.sh` — one-directional, integrity-checked, handles WAL
   cleanup. It is the *good* path; use it rather than improvising a copy.
3. `SPEC.md` §10 is the build log and is current where it refines §§1–9 — check it
   before assuming the frozen §§1–9 design describes today's behavior.

### "Enhancement"
- Build and verify on **dev**, commit, push. **Pushing does not deploy** — send ops a
  deploy request in the handoff folder; ops runs `git pull` + the compose rebuild on
  LXC 209 (migrations auto-run on `api` start). Runbook: `infra/DEPLOY.md`.
- Spec first: add a section to `SPEC.md` and build in slices, as §12–§15 did.
- Open items:
  - §16 phone interface: live since 2026-12-26. Share / Save confirmed by Steve on an iPhone in Safari
    and Chrome (2026-12-26); Firefox on Android cannot share files, so it shows
    Download there, as designed. Still to check on prod: the "new" line after a
    publish. Cloudflare Access session was 24 h on 2026-12-07 (ops), so a tab left
    open for days reloads itself on return. Left as is: see SPEC §16.15 "Known and left".
  - §15 not built: removing a wrong tag chip directly in the Inbox (§15.8); "fewest
    closed eyes" when picking the best of a stack (sharpness alone today).
  - §15 out of scope so far: backfilling the ~60k older digital photos (move the
    cutover date back a year at a time), video, RAW-only decoding, a "check now" button.
  - Faces: Layman/Leyman duplicate people still to merge (tool is built; ask before
    merging `paxton_leyman`, `brent_leyman`, `mallory_layman`); boxed tags that match
    no detection; `FaceQueueAdmin.jsx` is over 1,000 lines and has caused regressions.
  - Places: a "snap to nearest known place" button for photos with GPS but no place.
    Importers never auto-create places (§3.4, §13.9) — propose, let Steve confirm.
  - Minor: wider view of Dad's roll card in the lightbox (§10.7).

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
   **Live on prod** — the backup journal shows the `integrity ok` line from the new
   script (checked 2026-12-26).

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
   speed, not archive meaning). ~~Alerting catches "ran and failed" but not "never
   ran"~~ **closed 2026-11-15** — Home Assistant alerts at 09:00 Mountain if ingest or
   backup has not reported in 26 h (§15 slice 8).

5. **Lower severity, all accepted:** frontend builds on the prod box (6 GB / 4 cores since 2026-11-13) during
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

Update the **Current state** table on every deploy — **replace** the old values, don't
append to them — and add to **Known and accepted issues** whenever a review turns
something up that isn't being fixed. Keep it short — if it grows into a second
changelog it stops being read, and `SPEC.md` §10–§15 is already the build log. Durable facts belong in `CLAUDE.md`; volatile state belongs here.
</content>
</invoke>
