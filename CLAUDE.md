# Maegley Photo Album — family photo archive

A private family archive spanning the **1940s to today**, in one interleaved
timeline: **1,140 digitized 35mm slides** (1962–1976) shot and hand-captioned by
Steve's father **Wendel**, FastFoto **scans** of prints, and **digital** photos whose
masters live in Backblaze B2. Browsable by **people / place / date / event** with a
map + timeline, plus an admin curation layer. Owner = **Steve** (steve@maegley.com),
who appears in the photos.

> **▶ Read `STATUS.md` first.** It is the drop-in entry point: current deployment
> state, a triage playbook (prod issue / bug / enhancement), **known-and-accepted
> issues that must not be "helpfully" fixed**, and the gotchas that waste time.
> Start there, then dig into the sources of truth below only as needed.

## Status — live, in family use, growing nightly
Not a greenfield project. Volatile state (deployed commit, counts, what is pending)
lives in `STATUS.md`; the build history lives in `SPEC.md` §10–§15. What has shipped:

- **Slides (SPEC §1–§10):** gallery, four facets, map, lightbox, Rolls view, full
  admin/curation layer, undo, two-tier roles. Live since 2026-07.
- **Scanned prints (§12):** `origin=scan`, back-of-photo reveal, family vs "Friends &
  others" people.
- **Digital photos (§13):** `origin=digital`, masters in B2, the app serves locally
  cached derivatives and never touches B2 while browsing.
- **Face matching (§14):** detection, suggestions, Review faces, person merge,
  rotation override. The face index lives on prod.
- **Direct-to-prod ingest (§15):** prod pulls new photos from B2 every night, analyses
  them and stages them in an admin-only **Inbox** (outings, likely junk, near-duplicate
  stacks, auto-tag of strong face matches). Photos have a visibility
  (`pending` / `published` / `culled`); viewers must only ever see `published`.

**Rules that follow from that:**
- **Dev is for code only** (Steve, 2026-11-13). No ingest or enrichment cycles on dev.
- **Prod's data is the gold copy**, including tags and faces. Never import tag or face
  state from dev (`tags_io --import`, `faces_io --import`).
- **Any batch job must keep write transactions short** and pass
  `tests/check_write_contention.py` — a long SQLite write lock took prod down once.
- **Any route returning photos or images** must pass `tests/check_visibility.py`.

## Environments (dev vs prod) — full details in README "Environments"
Two separate boxes, separate DBs. **Prod is behind Cloudflare; dev is NOT** — a dev
box that's unreachable from the LAN is a *binding* problem, never a Cloudflare one.
- **DEV = VM 201 (`10.0.1.121`)**, this repo. Run backend `uvicorn app.main:app
  --host 0.0.0.0 --port 8077` (**must be `0.0.0.0`** or Steve's Mac can't reach it)
  + frontend `npm run dev` (Vite `0.0.0.0:5173`, proxies `/api`→loopback backend).
  Steve views it at **http://10.0.1.121:5173/**. Auth = dev-bypass (admin, no login).
  Leave the servers running after testing.
- **PROD = LXC 209 (`10.0.1.178`)**, `/opt/photo-project`, Docker Compose (api+caddy)
  behind a `cloudflared` tunnel + Cloudflare Access at **https://photos.maegley.org**.
  DB there is the source of truth. Deploy is ops' step, on request: `git pull &&
  DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build` (see
  `infra/DEPLOY.md`). From dev, prod is read-only: `ssh devread@10.0.1.178 state`.
  **Never re-run the destructive `import_data.py` on prod** (SPEC §11.8).

## Sources of truth (read these, in order)
1. **`SPEC.md`** — §§1–9 are the **frozen v1.0** design; **§10 is the build log**;
   §12 scans, §13 digital, §14 faces, §15 ingest. Later sections are current where
   they refine earlier ones. This is the authoritative design doc.
2. **`README.md`** — layout, dev run instructions, auth model.
3. **`infra/DEPLOY.md`** — production topology + deploy/update steps.
4. **Content data:** prod's database. (`/mnt/photos/photo-project/handoff/slide_manifest.csv`,
   1,140 rows, was the original source for slide metadata; curation has since moved
   on in the DB, so the manifest is history, not something to re-import.)

> `/mnt/photos/photo-project/handoff/` is also the **DEV ↔ OPS message folder** for
> this project (`DEV-*.md` / `OPS-*.md`, `LOG.md`). The prior planning agent's prose
> in the same folder is superseded — kept for reference only.

## Layout
- `backend/` — FastAPI + SQLite + Alembic (CF-Access JWT auth w/ dev bypass). Batch
  jobs are modules under `backend/app/` (`ingest`, `detect_faces`, `match_faces`,
  `autotag`, `outings`, `junk`, `stacks`, `reconcile`, `import_photos`, `prewarm`);
  checks under `backend/tests/`.
- `frontend/` — React + Vite + MapLibre SPA. Two apps chosen at load by `main.jsx`:
  the desktop app (`App.jsx`, `components/`) and the phone app (`src/phone/`, SPEC §16).
  **They must not import each other**; `npm run build` enforces it. Admin features are
  desktop only.
- `importer/` — manifest + curation CSVs → DB; build-time geocoder; thumbnails.
- `infra/` — deploy, backup + ingest timers/scripts, job status publisher, restore docs.
- **Not in git** (gitignored): `data/photos.db` (live source of truth, backed up
  at the LXC level), the family-data CSVs (`*_firstpass.csv`,
  `people_decisions.csv`), and the slide images under `/mnt/photos/library/`.

## Locations
- `/mnt/photos/library/{slides,index_cards,photos,thumbnails}` — the image library
  (mounted into the app; masters stay on Steve's Mac, digital masters in B2).
  **Not backed up on dev.**
- `/mnt/photos/photo-project/handoff/` — DEV ↔ OPS messages + prior-agent package.
- `/home/aiuser/projects/photo-project/` — this working repo.

## Working notes
- **No originals on this machine.** Archival masters stay on Steve's Mac; the app
  works from the `library/` derivatives (it may rotate slides + regenerate
  thumbnails — masters are safe).
- macOS `._*` AppleDouble junk files may be scattered through the folders (safe to
  delete).
- Open / next items: `STATUS.md` → Triage playbook → "Enhancement".
