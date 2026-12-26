# Family Slide Archive — Build Specification

**Status:** ✅ **FROZEN v1.0** (design) + **§10 build log** + **§11 Phase-2 ingest design**. Phase 1 built, **deployed and live** at `photos.maegley.org` (LXC 209 — see `infra/DEPLOY.md`). Since then: UI polish + dark mode (incl. dark map) + hybrid usage tracking + **face thumbnails** + infra (§10.8–10.10, `3691ac1`), then a **pre-1.0 hardening batch** — SQLite concurrency, the gallery scroll-bug fix, facet indexes, and polish (§10.11, `main` @ `1ae672b`, **deployed**). **Phase 1 is closed out and ready for family usability feedback.** **§10 is the source of truth where it refines §§3–9.** **§11** is the design for ingesting non-slide photos — its slide-side foundations (storage/serving, metadata reader, LR-people overlay) are **built** (§11.8); **§12 (2026-07-17): Phase 2a "Scanned Photos" (origin=scan) — BUILT & VERIFIED ON DEV; prod rollout (slice 7) pending (§12.12).** Remaining v1 (minor): wider roll-card view in the lightbox (§10.7).
**Version:** 1.0 frozen + §10 build log + §11 ingest design + §12 Phase-2a build spec · **Frozen:** 2026-06-21 · **Build log:** 2026-06-23 · **§11:** 2026-06-28 · **§10.8–10.10:** 2026-07-01 · **§10.11:** 2026-07-02 · **§10.12:** 2026-07-04 · **§10.13:** 2026-07-06 · **§10.14:** 2026-07-07 · **§10.15:** 2026-07-07 · **§12:** 2026-07-17
**Supersedes:** the prior planning agent's handoff package at `/mnt/photos/photo-project/handoff/` (kept for reference only; its prose lags the project — trust the manifest, not that text).

> **How to read this doc:** Sections with filled content are decided. `> OPEN:` callouts mark decisions we still need to make together. The data model (§3) anchors everything; we fill it first.

---

## 1. Vision & users

A private, invite-only web app for browsing a digitized family photo archive. It begins as **~1,150 35mm slides (1962–1976)** that Steve's father **Wendel** shot and hand-captioned (people, places, dates, subjects) on index cards, OCR'd into a manifest. The app turns that into a gallery that the family can explore by **people, place, date, and event**, with a **map** and a **timeline**.

- **Audience:** Steve's family — **≤15 users**, each with their own account (no shared login).
- **Access:** **email-invite only**, via **Cloudflare Access** (§6.3). Steve adds an address to the Access policy; Cloudflare handles login (email OTP / Google). No public signup, no passwords, no custom magic-link code. Fully private.
- **Primary mode:** **view + download.** Limited **contribution** (identify people/places, add notes) is allowed for designated users and can be farmed out to family for review later (see §3.5, §6.3).
- **Long-term vision:** fold in Steve's wider personal photo library (scanned + digital), growing to **thousands → 10k+** photos, with automated metadata enrichment (§5).

---

## 2. Scope & phasing

### Phase 1 — Slide archive (ML-free) ← **the build**
The 1,150 slides already carry ground-truth metadata from Wendel's manifest, so **no machine learning is needed**. Phase 1 = import that data + the final photo folder, then deliver the gallery and the four facets.

**Phase 1 done when:**
1. Manifest + final photo folder imported into the DB; thumbnails generated.
2. App reachable; Steve can invite a user by adding their email to the Cloudflare Access policy; that user signs in via Cloudflare Access (§6.3).
3. Gallery grid renders; all four facets (§4) work and AND-combine.
4. Map plots geocoded places; selecting a region filters the grid.
5. Photo-detail view shows the image, Wendel's caption/notes, people, place, date, events; download works.
6. A designated contributor can add/correct a person, place, or note.

### Phase 2 — Library expansion + enrichment (designed-for, deferred)
Fold in the broader digital/scanned library and add the **enrichment pipeline** (§5: face recognition, scene/activity hints, geocoding). Deferred until (a) there's a library to ingest and (b) a bigger ML-capable machine exists. Phase 1's schema and storage seams are built to accept it without a rewrite.

> **OPEN:** any Phase-1 feature beyond the six above? (e.g. shared/curated albums, favorites, slideshow mode, per-photo comments.)

---

## 3. Data model

> The backbone is a **flat, date-ordered stream of photos with rich tags** — this works identically for the slides and for Steve's future digital library. The four facets (§4) are the primary navigation; there are **no user-built albums**. Magazines are an *optional* provenance overlay (§3.7), not the spine.

### 3.1 Source of truth (Phase 1 input)
`/mnt/photos/photo-project/handoff/slide_manifest.csv` — 1,140 rows, 32 magazines, fully captioned. Columns:
`seq, magazine, slide_in_mag, organized_file (Mag<N>_Slide<NN>.JPG), original_file, mag_subject, mag_date_span, card_caption, date_raw, people, place, validation, status, notes`

The app does **not** read the CSV at runtime; a re-runnable **importer** loads it into the DB. The importer also consumes the curated first-pass files we built: `people_canon_firstpass.csv`, `places_gazetteer_firstpass.csv`, `events_firstpass.csv`.

**Asset paths (production layout under `/mnt/photos/library/`, mounted read-only by the app):**
- **Slide images:** `library/slides/Mag<N>/Mag<N>_Slide<NN>.JPG` — 1,140 files, 32 per-magazine subfolders, 1:1 with the manifest `organized_file`. (Moved from the prior agent's working `PreProcess_Slides/` after organizing was complete.)
- **Index-card images:** `library/index_cards/Mag<N>_card_<n>.jpg` — 65 files; every roll has ≥1 card, some have 2 (`_card_1`, `_card_2`). Feed the "Rolls" view (§3.7).
- **Thumbnails:** `library/thumbnails/` — generated by the importer (not masters).

### 3.2 Core entities
- **photo** — one row per image. `id, source_file (Mag<N>_Slide<NN>.JPG for slides; null-able origin for future imports), caption (= card_caption), date_start, date_end, date_precision, date_raw (verbatim display label), place_id (FK, nullable), magazine_id (FK, nullable), slide_in_mag (nullable), original_subject (= mag_subject), validation (match|uncertain), notes`.
- **person** — `id, canonical_name, father_id, mother_id, spouse_id, notes` (see §3.3).
- **person_alias** — `id, person_id, alias` (maps note spellings → canonical person).
- **photo_person** — join; carries **provenance** + `uncertain` flag (§3.5).
- **place** — gazetteer entry; `id, canonical_name, lat, lon, precision (exact|landmark|city|region|unknown), region` (see §3.4).
- **event** — `id, name`; extensible vocabulary (§3.6).
- **photo_event** — join (multi-value); carries provenance.
- **magazine** — roll/album entity; `id, number, title, span_label, date_start, date_end, slide_count, card_image_paths` (§3.7).
- **user** — `id, email, display_name, role (admin|contributor|viewer), invited_at, last_login`.
- **invite** — `id, email, token, expires_at, accepted_at`.
- **contribution** — edit log of human changes (§3.5).

### 3.3 People — a derived family tree
**Individuals only** (no group/family entities); friends and vague collectives ("family", "the gang") are out of scope. Scope = **immediate + extended family**: parents, grandparents, children, and (added 2026-06-21) **aunts, uncles, cousins, siblings**.

Each person stores **`father_id` / `mother_id` / `spouse_id`**; the app **derives** the relationship to Steve (root) — parent, grandparent, sibling, aunt/uncle (blood or by marriage), cousin — so nothing is hand-labeled and a family-tree view is possible later. The **people filter is grouped by derived relationship** and shows only people who actually have photos.

Aliases collapse note spellings (Stephen/Stevie→Steve; Herb/Herbert→Herb Beck; "the Becks"→both Beck grandparents). Group mentions in the notes resolve to **named individual members**; a bare group mention (e.g. "Hollenkamps" with no list) tags **the heads (aunt+uncle) only** — cousins tagged where explicitly named.

Canon = 25 people across 3 branches (maternal Becks, paternal Maegleys, plus the two aunts' families). Seed file: `people_canon_firstpass.csv`.
> Watch-outs encoded as distinct aliases: two **Nicks** (Uncle Nick vs cousin Nickie), three **Karens** (sister / cousin Karen Moebius / Wendel's cousin); manifest "Mary Catherine" tags are a **friend**, not Aunt Mary Catherine Moebius (don't auto-map).

### 3.4 Places — gazetteer + precision
A **`place` gazetteer** (one entry per real location) with `lat/lon`, a **`precision`** flag, and `region`. The importer normalizes/dedups the 180 raw strings (→ ~170 first-pass; more merges pending review) so each location is geocoded once and the map clusters cleanly.
- **Coarse "state-only" places** (e.g. "Minnesota", 86 rows) → plotted at the **state centroid, flagged approximate**, hideable on the map (precision `region`).
- **Un-locatable** (~47 rows: "unknown", "…TBD") → **no map pin**, precision `unknown`; still browsable, label still shown.
- **lat/lon population:** a **geocoder (OSM/Nominatim) run at build time** + hand-review of obscure names; the two home addresses pin exactly. Output is the reviewable in-repo gazetteer. Seed file: `places_gazetteer_firstpass.csv`.
- **In-app location tagging** (the genuine unknowns): an admin drops a pin **at the place level** (fixing all photos that share it) or reassigns a single photo; edits are stored `human-confirmed` and **promote precision**. Permission **admin-only to start**, role-gated to open later.

### 3.5 Provenance, confidence & contributions (the two-tier metadata rule)
Slides = **authoritative** (Wendel's notes). Future digital photos = **ML-derived** (lower confidence). Every people/event/place tag carries a **`source`: `manifest` | `auto-suggested` | `human-confirmed`** (+ an `uncertain` flag on people). The UI distinguishes "confirmed" vs "suggested"; a human confirmation **promotes** a suggestion. Slide manifest tags import as `manifest` (treated as confirmed).

**Contributions** are light, gated edits (identify/correct a person, set/refine a place, add a note, confirm/reject a suggested event), captured in the `contribution` log. **Resolved (§9):** `contributor`-role edits apply **immediately** + are logged (no approval queue); **location-tagging is admin-only** to start, role-gated to open later.

### 3.6 Events — suggested → confirmed
Not a manifest column, so the importer **derives suggestions from captions/subjects** and tags them `auto-suggested` for human confirm/reject (bulk-confirm in the UI). **Multi-value** per photo (414 rows match >1), vocabulary **extensible**.
**Seed vocabulary (locked 2026-06-21):** Milestones — Birth, Baptism, Adoption, First Communion, Graduation, Wedding, Funeral, Birthday, Milestone; Holidays — Christmas, Easter, Thanksgiving, Independence Day; Life — Vacation/Trip, Move/New Home. ("School" dropped — place/time cover it; Wedding/Funeral seeded at 0 for the future library.) Seed file: `events_firstpass.csv` (892/1,140 auto-suggested).

### 3.7 Magazines — optional roll/album overlay
Wendel pre-organized the slides into 32 themed rolls. Each is a **`magazine`** record (`number, title from mag_subject [editable], span_label, dates, slide_count, index-card images`); a photo links via nullable `magazine_id` + `slide_in_mag`. Digital photos leave these null and live in the same stream.
- A **"Browse by roll" view** lights up for slide-origin photos and shows Wendel's **original index-card image**.
- **Card-line → image:** v1 renders the card image beside an **ordered, clickable list of that roll's transcribed captions** (click a line → jump to its slide; hover highlights). Clicking directly on the handwriting (per-line hotspots) = Phase 2.

### 3.8 Dates with precision
The importer parses `date_raw` → **`date_start` + `date_end` + `date_precision`** (`day|month|season|year|approx`) and keeps **`date_raw` verbatim as the display label** (approximate dates read as approximate; no fake-precise dates shown). The timeline (§4.1) filters by **overlap** (`date_end ≥ rangeStart AND date_start ≤ rangeEnd`); sort = `date_start` with **`(magazine, slide_in_mag)` tiebreaker** (preserves card order; supersedes the prior spec's "+N seconds" hack).
**Season → months:** Spring=Mar–May · Summer=Jun–Aug · Fall=Sep–Nov · **Winter=Dec–Feb (crosses year)**. **Holidays:** Christmas=Dec 25 · Thanksgiving=4th Thu Nov · Easter=that year's date · Memorial Day=last Mon May · "Early YYYY"=Jan–Apr (precision `approx`). 1 empty `date_raw` → fall back to magazine span.

### 3.9 Importer mapping rules (input encodings → entities)
The manifest + three curation files carry conventions the importer must apply **deterministically**:
- **Photo row:** 1 manifest row → 1 `photo`. `source_file` = `organized_file`; `caption` = `card_caption`; `original_subject` = `mag_subject`; `validation` = manifest `validation` (`match`→confirmed, `uncertain`→keep flag). All 1,140 import (`status` is always `ok`).
- **People field** (`people` column, 491 non-empty rows): split on `;`; trim. A trailing **`?` ⇒ `uncertain=true`** on that `photo_person`. Strip parenthetical role hints (`(Dad)`, `(Mom)`). Resolve each token to a `person` via `person_alias`; **group forms** (`(the Becks)`, `Hollenkamps`) expand to their member persons (heads-only unless members are named — §3.3). Tokens that resolve to **out-of-scope** people (friends, e.g. "Mary Catherine", "the Bowmans") are **dropped** (photo stays). Import source = `manifest`.
- **people_canon_firstpass.csv** → `person` + `person_alias`. Import `person_id, canonical_name, father_id, mother_id, spouse_id, notes` only where `include=Y` (all 25 currently). **`relationship_to_steve` is review-only — do NOT store it** (relationship is derived, §3.3). Explode `aliases_seen` (`;`-separated, includes group forms) into `person_alias` rows. `approx_photos` is informational.
- **places_gazetteer_firstpass.csv** → `place`. Map each manifest `place` string to a `place_id` by matching it against the gazetteer's **`raw_variants_merged`** (`|`-separated). `lat/lon` are **currently empty for all 170** — import as null; a separate **build-time geocode pass** (§3.4) fills them. 5 manifest rows have no place → `place_id` null. `merge_candidates_note` flags pairs still pending human merge.
- **events_firstpass.csv** → `photo_event`. Join on `organized_file`; split `suggested_events`; each → a `photo_event` with `source=auto-suggested` (892/1,140 rows). `event` vocab rows seeded from §3.6.
- **Magazines:** derive 32 `magazine` rows from the manifest (`number`, `title`=`mag_subject`, `span_label`=`mag_date_span`, `slide_count`, dates from §3.8); attach card images by `Mag<N>_card_*` filename.
- **Re-runnable:** importer is idempotent (upsert by natural keys: `photo.source_file`, `person.id`, `place.id`, `event.name`) so it can be re-run after curation-file edits without duplicating.

---

## 4. The four facets

All facets **AND-combine** (`time ∩ people ∩ events ∩ map-region`), each shows **live counts** for the current filtered set, each has an "All/reset," and the result grid updates immediately.

### 4.1 Timeline range
Dual-handle slider over ~1962–1976 (extends as the library grows) with an "All dates" reset. Filters by **overlap** on `date_start`/`date_end` (§3.8), so vague dates appear whenever the range touches them. Optional snap to year/month.

### 4.2 People (multi-select)
Grid of people; select one or several to filter. Phase 1 filters by **name** (manifest authority); no face detection in Phase 1. Each person's thumbnail = an **admin-chosen `representative_photo_id`** (§9 resolved), falling back to the first photo they appear in until set.

### 4.3 Events
Selectable chips/checkboxes from the events vocabulary (§3.6). Multi-select.

### 4.4 Map with region selection
Map (MapLibre) with a pin/cluster per geocoded place; click a location **or draw a rectangle** (bounding box) to filter the grid to that region. Requires lat/lon, geocoded from `place` via the **in-repo gazetteer** (place-name → lat/lon) so results are deterministic and reviewable. First-pass gazetteer exists (`places_gazetteer_firstpass.csv`, 170 entries); it still needs the variant-merge + build-time geocode pass (§3.4).

---

## 5. Enrichment pipeline (Phase 2 — designed-for, deferred)

Offline/batch, runs on a future ML-capable machine, **separate from the serving app**; its only output is data + thumbnails written to the same DB/storage. For each new (non-manifest) photo: extract EXIF date/GPS → **face detection + recognition** (cluster, propose names) → **scene/activity hints** → **geocode** → write tags as `ml-suggested`. Events stay **suggested → human-confirmed**. Nothing in Phase 1's serving stack carries ML weight.

---

## 6. Backend & auth

**Chosen to match Steve's existing stack** (solar-tracker / migraine-tracker on Proxmox).
- **Stack:** **FastAPI (Python 3.12) + SQLite**, **alembic** migrations, `deploy.sh` — same as solar/migraine.
- **API:** REST/JSON. Core endpoint: a **faceted query** taking time range + people + events + map bbox, returning the photo page + per-facet live counts. Plus: photo detail, image/thumbnail serving + download, people/events/places lists, contribution writes, admin (user/role mgmt, person thumbnail, location tagging).

### 6.3 Auth & roles — Cloudflare Access (no custom login)
Put the app **behind Cloudflare Access** (Zero Trust), exactly like migraine-tracker. This replaces the earlier magic-link/email-provider plan entirely.
- **"Invite by email" = add the address to the Access policy.** Cloudflare handles login (email OTP / Google). No password, magic-link, or transactional-email code to build.
- The app trusts the signed **`Cf-Access-Jwt-Assertion`** header, reads the **verified email**, and maps it to a `user` + role. (Verify the JWT against the Access certs; never trust the header un-verified.)
- Roles (in our DB, keyed by email): `admin` (Steve — manage users/roles, edit anything, location tagging, set person thumbnails), `contributor` (view + immediate metadata edits, logged), `viewer` (view + download).
- *Later option:* an in-app admin page calls the Cloudflare API to manage the Access allowlist, for an in-app "invite" feel.

---

## 7. Frontend & look-and-feel

- **Name:** **Maegley Photo Album.**
- **Stack:** **React SPA**, **MapLibre** for the map; static build **served by Caddy** (the same reverse proxy that fronts the API).
- **Aesthetic:** **clean, modern, minimal — NOT skeuomorphic, NOT an "archive" look.** Reference: **Google Photos** for the gallery; Apple-like in that the chrome stays put and content updates in place. **Desktop-first** (Phase 1 is not a mobile/phone experience).

### 7.1 Interaction model — fixed app shell
The **header, date slider, and left filter rail are fixed**; the **gallery pane is the only region that scrolls/updates** (Google-Photos-style justified grid with a live count). The page itself doesn't scroll the chrome away.

### 7.2 Layout
- **Header (top):** "Maegley Photo Album", settings, user menu.
- **Date filter (top, fixed):** the dual-handle timeline slider (§4.1) + "All dates".
- **Map (collapsible band, docked under the date filter):** **hidden by default** (not emphasized); a `🗺 Map` toggle opens a full-width map band; **`📌 pin`** keeps it open so a user can *browse by map*; draw-box / pin-click filters the gallery live (§4.4). Otherwise it tucks away after a selection.
- **Left rail (collapsible):** filter panels — **People** (grouped by derived relationship), **Events**, **Places** — each a slide-out sub-panel; plus a global reset.
- **Gallery (main, scrolls):** the justified photo grid; live count of the filtered set.
- **View toggle:** **Gallery | Rolls** — "Rolls" is the browse-by-magazine view (§3.7) with the index card + clickable caption lines.

### 7.3 Photo view (lightbox)
Opening a photo gives a large view with prev/next and download. **Dad's notes are a right-hand slide-out panel** — clearly present but **not front-and-center** (Steve's call): caption, `date_raw` label, people, place, events, and a link to its Roll. Slides away to view the photo unobstructed.

- Steve wants to **iterate the design** and not be limited by a template; this is the agreed v1 baseline to build and refine against.

> **OPEN (minor):** light vs dark default (lean: light, clean); exact typography/palette — to tune during build.

---

## 8. Hosting & deployment

Matches Steve's established Proxmox pattern.
- **Runtime:** **Docker Compose on a Proxmox LXC** (per solar/migraine; build on LXC 207 — dev VM 201 lacks the compose plugin). Two services: the **FastAPI app** and **Caddy**.
- **Domain / TLS:** **`photos.maegley.org`**, served by **Caddy** with the **`caddy-dns/cloudflare`** image (automatic TLS via the Cloudflare DNS token), exactly like `solar.maegley.org`.
- **Access:** **Cloudflare Access** (Zero Trust) in front, allowlist = the family's emails (§6.3).
- **Data & photos:** SQLite on a mounted `/data` volume; the image library mounted from **`/mnt/photos`**. Thumbnails pre-generated into the data volume.
- **Backups:** SQLite **snapshot + offsite** scripts on a **systemd timer** — reuse the migraine-tracker `infra/` pattern (`db-snapshot.sh`, `backup-offsite.sh`, `.service`/`.timer`, `RESTORE.md`).
- **Secrets:** `.env` (committed `.env.example`): `CLOUDFLARE_API_TOKEN`, Access JWT audience/team domain, paths.
- **"Move to Cloudflare later"** = the edge already is Cloudflare (Access + DNS, optionally a Tunnel) — no app rewrite needed; FastAPI stays on the LXC. Heavy ML (Phase 2) never runs on the serving box.

---

## 9. Open decisions (rollup)

- §2 Phase-1 feature set beyond the core six (favorites? slideshow? per-photo comments?) — revisit during build
- §7 light vs dark default + typography/palette — tune during build

**Resolved (2026-06-21):** people tree + scope (§3.3); places gazetteer + precision + in-app tagging (§3.4); provenance + **immediate** contributions w/ edit log (§3.5); events vocabulary + suggest→confirm (§3.6); magazine overlay + card-line view (§3.7); date parsing + season conventions (§3.8); **no user-built albums**; look-and-feel (§7); **person thumbnail = admin-chosen `representative_photo_id`**; **stack = FastAPI + SQLite + alembic / React + MapLibre / Caddy+Cloudflare-DNS / Cloudflare Access auth / Docker Compose on Proxmox LXC** (§6, §8); domain **`photos.maegley.org`**.

---

## 10. Build log & post-freeze decisions (2026-06-23)

> The frozen sections above are the *design*. This section records what was **built** and the **decisions made during build** that extend/refine them. Where they differ, this section is current.

### 10.1 Built and working (Phase 1, on dev VM 201 @ 10.0.1.121)
- **Importer** (`importer/`): manifest + 3 curation files → SQLite. 1,140 photos, 32 magazines, 27 persons, 67 aliases, 170 places, 15-event vocab, people/event tags. Idempotent. Date parser covers all 120 `date_raw` forms (§3.8).
- **Build-time geocoder** (`importer/geocode.py`): 162/170 places geocoded (1,080/1,140 photos mappable); state-code + DC-override guards.
- **Backend** (`backend/app/`, FastAPI + SQLite): faceted query w/ live counts (self-facet-excluded), photo detail, people (derived, grouped), events, places, magazines, image/thumbnail/card serving (path-guarded), Cloudflare-Access JWT auth + dev bypass. Alembic at head (7 migrations, head `a6b7c8d9e0f1`).
- **Frontend** (`frontend/`, React + maplibre): fixed shell, dual-handle date slider, collapsible map band, filter rail (people/events/places), justified-ish gallery w/ infinite scroll, lightbox, Gallery|Rolls toggle, RollDetail (card + clickable captions).
- **Admin layer** (built 2026-06-22/23) — see §10.3.
- **Code in version control:** `github.com/smaegley/photo-project` (**private**). Repo is **code-only**: `.gitignore` excludes the DB (`data/`), all family-data CSVs (`/*.csv`), `node_modules`/`.venv`/`dist`, caches, secrets. Images never in repo (live under `/mnt/photos`). **Before any future public flip, scrub PII** (steve@maegley.com in `config.py`/`geocoding.py`, `ROOT="steve"` in `family.py`, family names in `CLAUDE.md`/`SPEC.md`).

### 10.2 People — per-viewer rooting (refines §3.3)
Relationships are no longer rooted only at Steve. **`user.person_id`** (FK→person, nullable) links an account to its tree node; the People filter derives relationships **relative to whoever is logged in** ("Self" = them). An **unlinked** viewer sees the canonical Steve-rooted tree but with **no "Self"**. The deriver (`family.py`) takes a `root` param + `mark_self` flag. Family shapes decided for the invite flow: **current wife** = `spouse_id` ↔ Steve ("Spouse"); **ex-wife** = the (future) kids' `mother_id` only, **not** a spouse edge → reads as extended family, never "Spouse", valid login; **kids** = `father_id`=Steve, `mother_id`=ex-wife → "Child". Every family **user is a person node** and may have **0 photos** (exists in the tree, lights up when photographed). The admin sets the person + relationship **at invite**. Invite *screen* deferred (auth still dev-bypass); the data model supports it now.

### 10.3 Admin / contributions — built (implements §3.4, §3.5)
All admin write endpoints under `/api/admin/*`, audit-logged to `contribution`. Built:
- **Event vocabulary:** create / rename / **merge** (re-points all tagged photos, de-dupes) / delete. UI: "Manage events" modal (search, two-step merge confirm).
- **Place vocabulary:** create / rename / edit (region, precision, lat/lon) / **merge** / delete. UI: "Manage places" modal (search, precision dropdown, "no pin" badge).
- **Bulk tagging:** apply/remove an event or person, set/clear a place across a selection. UI: gallery **selection mode** + action bar, "select all in filter" (`GET /api/photos/ids`).
- **Per-photo editing (lightbox, admin):** add/remove people & events (chips), set/clear place. **Show-roll-card** reveal under Events (refines §3.7/§7.3). Lightbox also got **fit-to-window + zoom + pan**.
- **Photo rotate:** `POST /photos/{id}/rotate` rotates the slide JPEG on disk + regenerates its thumbnail (masters safe on Steve's Mac). Image URLs are **mtime-versioned** (`?v=`) so the browser shows the new orientation immediately.
- **In-app geocode lookup:** `GET /api/admin/geocode?q=` (Nominatim, importer's guards) backs a "🔍 Look up coordinates" button in the **map pin editor** (`PinEditor`, maplibre click/drag) — admin confirms before save. New-place creation does **not** auto-geocode.
- **Undo (repeatable LIFO stack):** every op records an **`inverse`** JSON payload; `POST /api/admin/undo` replays the latest not-yet-undone op (`contribution.inverse`/`undone` columns). Events & places **restore with their original id** so overlapping inverses stay valid. **Only edits made after 2026-06-23 are undoable.** Narrow accepted gap: delete highest event-id → create new event grabbing that id → undo collides.

### 10.4 Map — dynamic (refines §4.4)
Selecting place(s) re-frames the map: **fly-to + zoom** for one (zoom by precision), **fit-bounds** for several. Selected pins render above unselected (z-index). **Region shading:** a `precision='region'` selection matched to a US state is **outlined + lightly shaded** (bundled `frontend/public/us-states.geojson`); unmatched regions (e.g. "Canada") keep a pin.

### 10.5 Two-tier admin — DECIDED, build with auth (refines §3.5, §6.3)
Privilege separation so cascading vocabulary changes need higher rights than per-photo tagging. Maps onto existing roles:
- **contributor** = per-photo + bulk **tagging** (add/remove event/person, set/clear place, rotate, geocode lookup) — safe, hand-reversible.
- **admin** = vocabulary (create/rename/merge/delete events & places), the **pin editor**, and **undo** (can reverse ops a contributor couldn't perform).
- **viewer** = read + download.
Frontend gates by role (hide Manage-events/places, Undo, pin editor for non-admins). Enforced **at the deploy/auth phase** (roles only real once Cloudflare Access maps emails→roles). Tier naming TBD (contributor vs editor/curator).

### 10.6 Assets / corrections
- **Index cards = 64** (32 rolls × 2), not 65: `Mag10_card_extra.jpg` was a duplicate of `Mag10_card_2.jpg` (removed). Steve cleaned all 64 (rotate/crop/white-balance) on his Mac; originals archived at `library/index_cards_original_raw/`.

### 10.7 Open / next (post-freeze)
- **Deploy:** ✅ done — live on LXC 209 behind Cloudflare Tunnel + Access (`infra/DEPLOY.md`).
- **GitHub push:** ✅ done (`origin/main`).
- **UX polish pass** — ✅ mostly done (§10.8): region pin-vs-shading redundancy ✅, un-pinned places in the rail filter ✅, caption editing ✅, person `representative_photo_id` picker ✅, light/dark ✅. **Still open (minor):** the roll-card scan in the lightbox notes panel is narrow (340px) — a wider/lightbox view of Dad's card would read better.

### 10.8 UI polish + dark mode + usage tracking (built 2026-07-01, branch `ui-polish`)
Batch after a screenshot UI/UX review (all P1/P2 + the two features):
- **P1 fixes:** lightbox right-nav arrow now returns to the edge when the notes panel is collapsed (`.lightbox.notes-hidden`); the filter rail is hidden in Rolls view (it only applies to the gallery); the admin vocabulary/users/usage/undo buttons are consolidated into one **"Manage ▾" dropdown** (header was over-crowded).
- **P2:** inline **caption editing** in the lightbox (admin; `POST /photos/{id}/caption`, undoable); **representative-photo** picker (a ★ on each tagged person chip; `POST /people/{id}/representative`, admin, undoable); a top **loading bar** on the gallery; the Places filter now lists **all** places incl. un-pinned (was mappable-only); the map **suppresses a region place's centroid pin when it's selected/shaded**.
- **Dark mode** (§7 open item, resolved): per-user `user.theme` (`light|dark|system`, migration `e4f5a6b7c8d9`) via `GET/PATCH /api/me`; a ☾/☀ header toggle; `styles.css` fully tokenized with a `[data-theme="dark"]` palette + `color-scheme`. Default `system`. **Dark map:** the MapLibre OSM raster canvas is inverted via CSS filter in dark mode (`invert(1) hue-rotate(180deg)`) — keeps OSM's strong line/label contrast (CARTO's dark basemap was too faint); markers/controls are DOM siblings of the canvas so they stay correct, and the control buttons are theme-tokenized.
- **Usage tracking** (hybrid, Steve's choice): a minimal `usage_event` table + fire-and-forget `POST /api/usage` beacon (views on lightbox-open, downloads, debounced searches) + an admin **Usage** panel (`GET /api/admin/usage/stats`: view/download totals, most-viewed photos, active users, recent activity). Login/traffic analytics stay in **Cloudflare** (Zero Trust Access logs + Web Analytics) — the in-app log only covers what CF can't see inside the SPA.
- **Color note:** the visible blue/magenta casts on many slides are **source data** (degraded 1962 film, best-effort corrected in Lightroom) — verified not an app/color-management bug (originals carry a correct sRGB profile). Not app work.

### 10.9 Face thumbnails + People-filter grid + usage detail (2026-07-01, branch `ui-polish`)
- **Face thumbnails from Lightroom regions:** `mwg-rs` face regions carry the box (`stArea` x/y/w/h), not just the name — 644 named regions across all 20 tagged people. `apply_lr_people` now stores the box on `photo_person` (migration `f5a6b7c8d9e0`: `region_x/y/w/h`) and **auto-picks each person's representative** as their largest named region (15 people covered). `GET /api/faces/{person_id}` serves a padded square face crop (`derivatives.face_thumb`, cached in `library/faces/`); `PersonOut.face_url` exposes it. The lightbox ★ overrides the auto-pick (crops to that photo's region for the person). A **manual box-drag editor** (⛶ on the person chip → `FaceCropEditor`) sets the face crop for people ★'d on a photo with no Lightroom region (`POST /people/{id}/face-region`, undoable); the face URL/cache is versioned by rep-id + box so edits bust both caches (`derivatives.face_version`).
- **People filter = face grid + list toggle:** circular face thumbnails (fallback initial) grouped by relationship, ▦/☰ toggle (remembered in `localStorage`), selected = accent ring.
- **Usage panel detail:** most-viewed rows show a **thumbnail** (hover-enlarges); a **By user** table gives per-user view/download subtotals alongside the all-user totals.

### 10.10 Infra / ops (2026-07-01)
- **Derivative pre-warm:** `backend/app/derivatives.py` centralizes thumbnail/display/face generation behind one staleness predicate (missing / zero-byte / older-than-source) — used by the server (lazy self-heal) *and* the batch tool. `backend/app/prewarm.py` (`docker compose exec api python -m app.prewarm`, dev wrapper `importer/make_thumbnails.py`) pre-warms thumbnails + display **as a deploy step after a slide rsync**, so browsing never triggers the lazy regeneration burst. The mtime self-heal is preserved (a re-exported slide under the same name refreshes automatically). Lives in the backend package so it runs inside the prod container (`importer/` isn't in the image). See `infra/DEPLOY.md`.
- **Refresh dev from prod** (`scripts/load-prod-snapshot.sh` + `infra/refresh-dev-from-prod.md`): now that prod is the source of truth, a **load-only** (prod→dev, never the reverse) script backs up the dev DB, integrity-checks a prod snapshot, swaps it in, and `alembic upgrade head`s (so a dev branch's newer migration applies on real data). Reuses prod's existing `infra/db-snapshot.sh` gz snapshots; prod pushes the snapshot to dev (LXC 209 → VM 201 works; the reverse isn't set up).
- **Environments** (dev VM 201 `10.0.1.121` vs prod LXC 209 `10.0.1.178`, Cloudflare only on prod): documented in `README.md` "Environments" + `CLAUDE.md`. Dev backend **must** bind `--host 0.0.0.0`; app viewed at `http://10.0.1.121:5173/`.
- **Deploy caveat:** the destructive `import_data.py` (wipe+rebuild) can't be re-run on a live DB (FK-blocked; photo ids regenerate). On prod, apply Lightroom people/faces with the non-destructive `apply_lr_people.py`, or **promote** the dev DB wholesale (Steve's chosen path — resets the prod `user` table, family re-added after).

### 10.11 Pre-1.0 hardening — review-fixes batch (2026-07-02, merged `main` @ `1ae672b`, deployed)
A full-codebase review before inviting a second (non-Steve) user for usability feedback. **Security fundamentals were found sound** — Cloudflare-Access JWT verified (signature + `aud`), image serving path-traversal-guarded, roles enforced server-side (not just hidden UI), secrets out of git. 16 fixes across four batches, all verified on dev, merged, and deployed to prod:
- **Concurrency (the "invite-safe" gate):** SQLite **WAL mode + 5s `busy_timeout`** (`database.py`) — default journaling plus a per-request write meant two concurrent users risked `database is locked`. The per-request **`last_login` write is now throttled** to ≥15 min (`auth.py`) so reads (incl. ~80 thumbnail loads/page) stop turning into writes. **`Cache-Control`** on image responses — `immutable` for the mtime-versioned thumbnails/display/originals, 1-day for faces/cards (`images.py`). *(Note: WAL adds `photos.db-wal`/`-shm` sidecar files; the `.backup`-API snapshot script handles them.)*
- **Gallery infinite-scroll bug (the deferred KNOWN BUG):** root-caused in `App.jsx` — no error handling (a failed fetch left `loading` stuck `true`, killing all further pages) plus no stale-response guard (an old-filter page-N response could overwrite `total` and freeze pagination). Fixed with a **fetch-sequence token** + `.catch/.finally` on every photo fetch.
- **Indexes:** migration **`a6b7c8d9e0f1`** indexes the facet-query columns — `photo(date_start, place_id, magazine_id)`, `photo_person.person_id`, `photo_event.event_id`, `contribution.photo_id` (only `usage_event.created_at` was indexed before). Invisible at 1,140 photos; matters at the §2 10k+ target.
- **Correctness / robustness:** facet counts computed **page-1-only** (scroll pages reuse them); the **N+1** in bulk event-add replaced with one chunked fetch; the three bulk endpoints **reject unknown `photo_ids` with 400** (was a 500 FK error); JWT rejection now returns a **generic message** (detail logged server-side, not echoed to the client); **`usage_event` retention** (prune > 180 days at startup); the Users invite form **keeps its values on failure**.
- **Polish:** **card thumbnails** (`/api/card-thumbs`, 640px — Rolls grid + lightbox panel load ~78 KB not ~3 MB; RollDetail keeps full-res for reading Wendel's hand); **MapLibre code-split** (lazy `MapBand`/`PinEditor` → main bundle **999 KB → 187 KB**, maplibre an 801 KB on-demand chunk); Caddy **`zstd`/`gzip`** compression.
- **Deliberately not done:** a non-root API-container user — needs UID coordination with the LXC 209 host mounts (`./data`, the library LVM), so deferred to a deploy-time task with the Ops Agent.

### 10.12 UX fixes + dev user switcher (2026-07-04, `main` @ `35abaa1`)
Four changes made in preparation for inviting family members:

- **Unlinked-viewer people list:** viewers with no `user.person_id` previously saw the People filter grouped by Steve's family relationships (Parent, Sibling, etc.) but with Steve himself absent — a confusing view. Fix: `facets.py` now returns `relationship=None` for all people when the viewer is unlinked; `FilterRail.jsx` renders them flat (sorted by photo count then name) with no group headers. Linked viewers are unaffected.
- **Map pins filtered to current result:** the map always showed all 162 geocoded pins regardless of active filters. Fix: `run_query` now computes `place_counts` on page 1 (alongside `people_counts`/`event_counts`, places-selection excluded for facet consistency); `PhotoQueryResult` carries the new field; `App.jsx` derives `filteredPlaces` and passes it to `MapBand` in place of the static full list. Pins now reflect only the places present in the current filtered photo set.
- **DateSlider hidden in Rolls view:** the date slider was always rendered even in Rolls view where it has no effect (the filter rail was already correctly hidden there). Wrapped in `{view === "gallery" && …}`.
- **Dev user switcher:** in dev mode (no Cloudflare Access), the `👤` header menu now lists all registered users and lets you switch to any of them with one click — no config editing or server restart required. Implementation: `auth.py` reads a `dev_override` cookie and uses its email in place of `dev_user_email` (role taken from the DB, not forced to admin); `GET /api/dev/switch?email=xxx` sets the cookie + redirects to `/`; `GET /api/dev/users` returns the user list (both endpoints 404 in prod). `MeOut` gained `is_dev: bool` so the frontend can show the switcher vs. a real "Log out" link (prod only — logout redirects to the Cloudflare Access logout URL via `GET /api/logout`).

### 10.13 Gallery sort: mag/slide# as canonical order (2026-07-06, `main` @ `de6d4f3`)
Slide dates were tagged from Dad's index cards and have varying precision ("1963" stored as `1963-01-01`, "Mar 1963" as `1963-03-01`). Sorting by `date_start` scrambled slides within a magazine — e.g. Mag1 rendered `1,2,3,5,13,4,11…` because dates weren't monotone within the roll.

**Decision:** Dad's magazine/slide numbering is the canonical chronological order (he organized them that way). The date tags are for filtering and display, not sorting.

**New sort:** `magazine_id NULLS LAST, slide_in_mag NULLS LAST, date_start NULLS LAST` — slides sort by physical order; non-slide photos (Phase 2, no `magazine_id`) fall after all slides sorted by date. A proper `sort_key` for interleaving digital/scan photos with slides in the timeline is deferred to Phase 2 design (the likely approach: derive a sort key from each magazine's date range for slides, EXIF date for digital).

The roll-gallery sort (when `magazine_id` filter is active) was already fixed in `ca99d09`; this commit extends the same logic to the general gallery.

### 10.14 Person management, admin fixes, filter rail UX (2026-07-07, `main` @ `e0875cd`)

**Person management (admin-only):**
- `PATCH /api/admin/people/{id}` — rename `canonical_name` (undoable).
- `POST /api/admin/people` — create a new person; caller supplies a slug id (validated: lowercase/digits/underscores, 409 on duplicate), optional `father_id`/`mother_id`/`spouse_id`. Slug auto-generated from name in the UI.
- `PATCH /api/admin/people/{id}/links` — update family tree links (father/mother/spouse); pass `null` to clear a link (undoable). `PersonOut` gained `father_id`/`mother_id`/`spouse_id` so the edit UI pre-populates current values.
- **"Manage people"** modal added to the Manage ▾ header menu (wide variant at 740px): searchable list with rename action; per-row "edit links" toggle that expands inline with pre-filled dropdowns; add-person form at the bottom.

**Admin picker fix:** `people` state (photo-filtered) and `allPeople` (all persons, incl. zero-photo) are now loaded separately. Lightbox and AdminBar bulk-picker use `allPeople` so untagged-yet people like Carol Hollenkamp are selectable. Filter rail still uses `people` (photo-filtered only).

**Rolls view admin fix:** `RollDetail`'s `Lightbox` was missing all admin props — editing people/places/events was silently unavailable in Rolls mode. Props now thread `App → RollsView → RollDetail → Lightbox`; `RollDetail` reloads its photo list after each edit before bubbling `onChanged`.

**Filter rail UX:** Sections reordered to **Places → Events → People** (People expanded, Places/Events collapsed by default) so the People face grid is always visible without scrolling. Section headers show **live counts** that update with active filters. Expand/collapse state persisted per-section in `localStorage`.

### 10.15 Notes editing, UX fixes, snapshot hardening (2026-07-07)

**Card notes editing (contributor+, undoable):**
- `POST /api/admin/photos/{id}/notes` — new endpoint; accepts `{ notes: str | null }`, strips whitespace, stores null for blank, logs a `Contribution` row with `inverse` for undo.
- Undo handler added for `op = "photo_notes"` in the undo switch block.
- `NotesReq` schema added to `schemas.py`.
- Frontend: `api.editNotes(id, notes)` added to `api.js`; `Lightbox` gains `notesDraft` state (set on load + reload); admin mode renders an editable `<textarea class="lb-notes-edit">` with `onBlur` save instead of the read-only `<p class="lb-dadnotes">`.
- `scripts/apply-notes-patch-20260707.py` — standalone idempotent prod patch script with 3 caption + 440 notes changes from Ryan's OCR audit embedded as JSON; supports `--dry-run`.

**Prod → dev snapshot hardening:**
- `scripts/load-prod-snapshot.sh` — added WAL/SHM cleanup (`rm -f photos.db-wal photos.db-shm`) before the DB swap to prevent SQLite malformed-disk-image errors when the running backend's WAL was present on the dev box.

**Ryan's UX fixes (5 items):**
1. **"All rolls" back button** — replaced plain `.link` style with `.back-btn` (bordered, hover accent) for better visibility in the roll detail header.
2. **Roll cards in lightbox from Rolls tab** — `RollDetail` now passes `magazines={[roll]}` to its `Lightbox`; the index card panel now appears when a slide is opened from the Rolls tab (was missing, worked only from Gallery tab).
3. **Roll detail layout** — index cards moved to the right column; photo grid is now on the left. CSS grid template flipped from `minmax(280px,380px) 1fr` to `1fr minmax(280px,380px)`.
4. **Download filename** — `Lightbox` builds a `download="Mag01_Slide09_Rock-City-Tenn.jpg"` filename from `magazine_id`, `slide_in_mag`, and the card note text (regex-extracted from `Card: '<text>'` format, slugified, capped at 40 chars). Falls back to browser default if detail not loaded.
5. **Gallery image load errors + scroll restoration** — `Lightbox` image element gains `onError` handler; on failure shows "Photo failed to load / Try again" overlay with a reload button. Closing the lightbox now scrolls the gallery back to the last-viewed tile (`Gallery` gains `scrollToIdx` prop + `tileRefs` array; `App` tracks `galleryScrollTo` and passes it on close).

---

### 10.16 Image serving: DB connection-pool exhaustion (2026-07-14)

**Symptom (prod):** returning to the gallery after being away — typically a day or
two — a scatter of thumbnails failed to load. `docker compose logs api` showed:

```
sqlalchemy.exc.TimeoutError: QueuePool limit of size 5 overflow 10 reached,
connection timed out, timeout 30.00
```

Every broken tile was a 500 on `/api/thumbnails/...`. No OOM (`dmesg` clean), no
container restarts — the process was healthy; individual requests died waiting for
a DB connection.

**Root cause — two compounding bugs, both on the image hot path:**

1. **A pooled connection was held for the whole response transfer.** Image routes
   took `db: Session = Depends(get_db)`. FastAPI registers yield-dependency teardown
   on the *request* exit stack (`fastapi/routing.py`: `scope["fastapi_inner_astack"]
   = request_stack`), and that stack unwinds **after** `await response(scope, receive,
   send)` — i.e. after the body has streamed. So `get_db`'s `db.close()` ran only once
   the JPEG had finished crossing the Cloudflare tunnel. Slow client = pinned
   connection. With the SQLAlchemy default pool (5 + 10 overflow = **15**) sitting
   *below* uvicorn's 40-thread sync pool, a gallery page of ~60 tiles exhausted the
   pool and the remainder died on the 30s checkout wait.
2. **A `last_login` write storm gated on absence.** `current_user` ran on every image
   request and refreshed `last_login` on a 15-minute throttle. The check-then-write is
   not atomic, so when the throttle had lapsed — i.e. **whenever you'd been away >15
   min** — every tile in the burst read the same stale value and committed, serialising
   ~60 writes on SQLite's single writer while each held its pool connection. This is
   why the failure tracked "away for a day or two" and never reproduced in a warm
   session (`dirty=False`, no writes, no herd).

**Fix:**
- `auth.py` — split `_identify()` (no DB) from `_load_user(..., touch: bool)`. New
  `image_user` dependency authenticates image requests using a short-lived
  `SessionLocal()` instead of `Depends(get_db)`, and passes `touch=False`. `last_login`
  is now driven by the `/api/photos` call that renders the page, not by 60 tiles.
- `routers/images.py` — all seven image routes moved to `image_user`; `_resolve()` and
  `face()` scope their own sessions so no connection is held across PIL work or
  streaming.
- `database.py` — pool set explicitly to `pool_size=20, max_overflow=30` (50 > the
  40-thread ceiling, so checkout can never queue) and `pool_timeout=10` to fail fast.

**Verified on dev (VM 201), A/B against stashed original:**

| test | original | patched |
|---|---|---|
| normal tile while 20 slow readers stream | **9.56s** (blocked on pool) | **0.03s** |
| 60-tile burst w/ stale `last_login` | writes `last_login` (storm) | unchanged |
| `/api/photos` still refreshes `last_login` | yes | yes |

The 60-tile burst alone passes on *both* — localhost streaming is instant, so the
connection-hold doesn't bite. Reproducing it requires slow-reading clients to stand in
for tunnel latency. Worth remembering: **this class of bug is invisible on loopback.**

**Note:** client-side retry on a failed tile was considered and rejected — under pool
exhaustion it adds requests to the herd causing the failure.

---

## 11. Phase 2 — Library expansion: ingesting non-slide photos (design, 2026-06-28)

> **Status:** design agreed with Steve **2026-06-28**; **not yet built**. This realizes the §2 / §5 "library expansion" vision for two new photo origins beyond Wendel's slides. The data model (§3) was built for this — most of the work is **storage/serving generalization + a new ingest path**, not a schema redesign.
>
> **Decisions locked (2026-06-28):** (a) **masters stay in Lightroom on the Mac; the app serves exported derivatives** (mirrors the slide model — §3.1); (b) **Lightroom-first authoring** with a controlled keyword hierarchy; (c) a **separate, non-destructive importer** that never touches the manifest-derived slide rows.

### 11.1 Scope & sources
Two new origins join `slide`:
- **`digital`** — born-digital photos carrying EXIF (capture date, often GPS) plus whatever Steve adds in Lightroom.
- **`scan`** — scanned prints with little/no inherent metadata. **EXIF date = the scan date (unreliable)** — it must be set/approximated in Lightroom or left unknown; never let scan timestamps pollute the timeline (§4.1/§3.8).

Slides stay `origin=slide`, untouched. **Magazines / the Rolls view stay slide-only** (§3.7) — new photos leave `magazine_id`/`slide_in_mag` null and live in the same flat stream (§3.2). All four facets, map, and timeline already handle them (`queries.py` is magazine-agnostic).

### 11.2 Authoring in Lightroom — the metadata contract
Lightroom is the **authoring** tool (better at bulk metadata than the per-photo admin UI); the app is the **browser**. Steve populates as much as possible in LR, then exports; the importer reads a **fixed set of fields** via **Pillow** (XMP packet + EXIF — no `exiftool`/system dependency, confirmed working on the slides — §11.8):

| Lightroom / file field | App target |
|---|---|
| Capture date (EXIF `DateTimeOriginal`) | `date_start` + `date_precision` (§3.8) |
| GPS (EXIF lat/lon) | reverse-geocode → `place` (lat/lon) |
| **People / face regions** (XMP `mwg-rs`) | `photo_person` — named, per-photo |
| Caption/Description (IPTC / XMP `dc:description`) | `caption` |
| Title | `original_subject` |
| Keywords (XMP `dc:subject`, **hierarchical**) | events / places / people |
| City / State / Country (IPTC location) | `place` |
| Star rating / pick flag | favorites / `representative_photo_id` signal (later) |

**The discipline that makes this work:** free-form keywords won't auto-resolve. Steve maintains a **controlled keyword hierarchy in Lightroom mapped to the existing vocabularies** — `People > <canon name>` (resolves via `person_alias`), `Events > <vocab term>` (§3.6), `Places > <gazetteer name>` (§3.4). The importer resolves them through the **same alias/gazetteer machinery as the slide importer**, and emits a review report for anything unresolved (as `import_data.py` does today). Lightroom keyword/preset conventions live in a maintained companion doc.

**Provenance (§3.5):** LR human-entered tags import as **`human-confirmed`** (authoritative, like `manifest`); any future ML output is **`auto-suggested`**.

### 11.3 Storage & identity (masters in Lightroom)
- **Masters:** stay in the Lightroom catalog on the Mac — **not** on the serving LXC (consistent with §3.1's no-originals rule for slides).
- **Derivatives:** a Lightroom **Export preset** → sized JPEG (long edge ~2560, sRGB, **metadata embedded**, **rotation baked into pixels** — the app ignores EXIF orientation, see §10.6 note) written into a new tree **`/mnt/photos/library/photos/<YYYY>/`** (alongside `slides/`, `index_cards/`, `thumbnails/`). *(Layout superseded by §12.2: batch/subject folders, `photos/<batch>/`.)*
- **Thumbnails + a display derivative** are generated by the serving/ingest layer (as for slides) — a high-res scan/photo should **not** be served full-res to the lightbox.
- **Identity:** each asset gets a **stable storage key** (content hash or assigned slug) recorded as `Photo.source_file` (still globally unique); the original filename is kept separately. This avoids cross-folder filename collisions and decouples identity from the slide naming scheme.

### 11.4 Schema additions (one new migration; backfill existing rows `origin=slide`)
- `Photo.origin` — `slide | scan | digital` (default `slide`).
- `Photo.storage_path` (or relative path) — **decouples serving from the hardcoded slide regex**; the row, not a filename pattern, tells the server where the file is.
- Optional: `Photo.original_filename`, `imported_at`, `width`, `height`.

### 11.5 Serving generalization (the current blocker — `images.py`)
Today `images.py` and `queries.py:_version` gate every image on `^Mag\d+_Slide\d+\.JPG$` and reconstruct the path as `slides/Mag<N>/file`; any other filename 400s. Change:
- Resolve the file path by **DB lookup** (`source_file` → `Photo.storage_path`), not regex path-reconstruction; path-guard by verifying the resolved path stays **under `library_root`** (containment check) instead of the slide regex.
- Add a **display-derivative** path for large images (lightbox), keeping the existing thumbnail path.
- Generalize `_version` to any file's mtime.

### 11.6 The non-destructive importer (`importer/import_photos.py`)
A **separate** module from the slide `import_data.py`. It **never deletes or rebuilds the manifest-derived slide rows**.
- **Input:** the exported files under `library/photos/` (read with `importer/metadata.py`'s Pillow-based `extract()` — the same reader already used for slides), or a **sidecar CSV exported from Lightroom**.
- **Resolution (reuse existing machinery):** keywords/face-regions → people (`person_alias`), → events (vocab, §3.6), → places (gazetteer, §3.4); GPS → reverse-geocode (`geocode.py` guards) → match/create a `place`; caption/title/date per §3.8.
- **Idempotent + non-destructive:** upsert by storage key; re-running updates changed metadata, never duplicates, never touches slides.
- **Review report** for unresolved keywords/people/places (like the slide importer), so the LR keyword hierarchy can be corrected and the run repeated.

### 11.7 UI/UX for a mixed library
- **Origin badge** in the lightbox; **Rolls view stays slide-only**.
- A **"needs review / untagged"** filter to surface bare scans, curated via the **existing bulk-tag admin UI** (§10.3) — no new tagging UI required to start.
- Facets / map / timeline already work for the new rows.

### 11.8 Build plan (phased)
- **Phase A — Decisions & conventions** ✅. Remaining: the **Lightroom keyword-hierarchy + export-preset companion doc**.
- **Phase B — Storage & serving** ✅ (built 2026-07-01, branch `phase2-ingest`): migration `d3e4f5a6b7c8` adds `origin`/`storage_path`/`original_filename`/`width`/`height`/`imported_at` (existing rows backfilled `slide` + `slides/Mag<N>/<file>`); `images.py` now serves by **DB storage_path** with a containment guard (no slide regex) and generates a **display derivative** (`/api/display`, ≤2560px — originals are 24MP) + thumbnail on demand; `queries.py:_version` generalized; `PhotoOut.origin`/`display_url` added; lightbox uses the display derivative, download stays full-res. Shared metadata reader `importer/metadata.py` (Pillow XMP/EXIF — no exiftool). Still TODO for digital/scan: create `library/photos/<YYYY>/`.
- **Phase C — Importer:**
  - *Slide LR-people overlay* ✅ (built 2026-07-01): `importer/apply_lr_people.py` — **non-destructive, idempotent** overlay that reads each slide's Lightroom face-tags and union-merges them as `human-confirmed` (manifest wins on overlap); unresolved names → `review/people_lr_unresolved.csv`. On dev: 314 LR tags added over 687 manifest tags; the 4 non-family names correctly land in the review report. Four alias fixes added to `people_canon_firstpass.csv` (Mary Catherine/AJ "Mobius"→canon Moebius; Mary Francis→Mary Frances; Nick Hollenkamp Sr).
  - *Digital/scan ingest* ☐: `import_photos.py` reading exported files (`metadata.extract`), reverse-geocode GPS, idempotent non-destructive upsert keyed by storage key. **→ Build-specced in §12.6 (as `backend/app/import_photos.py`).**
- **Phase D — UI** ☐: origin badge; "needs review/untagged" filter. **→ Build-specced in §12.8.**
- **Phase E — ML enrichment** ☐ (deferred, off-box, §5).

> **⚠️ Prod-reimport caveat (learned 2026-07-01):** the destructive `import_data.py` (wipe + rebuild) **cannot be safely re-run on a populated DB** — `contribution.photo_id`, `person.representative_photo_id`, and `user.person_id` FK-block the wipe, and photo ids regenerate (breaking the contribution log's photo links). It is a **from-scratch builder only**. On the live LXC-209 DB, apply Lightroom people with the non-destructive `apply_lr_people.py` (and future photos with `import_photos.py`), **not** by re-running `import_data.py`. (`import_data` got a partial FK fix — it now clears `representative_photo_id` before wiping — but still isn't re-run-safe on a live DB.)

**Out of scope for Phase 2 ingest:** face-recognition/ML at serve time (§5 is offline/deferred), per-line index-card hotspots (§3.7), mobile (§7).

---

## 12. Phase 2a build spec — Scanned Photos (decided 2026-07-17)

> **Status:** decisions locked with Steve 2026-07-17. This section turns §11's design
> into a **developer-ready build spec** for `origin=scan`: prints from the
> **1970s–1990s**, scanned on an **Epson FastFoto FF-680W**, people-tagged in
> Lightroom exactly like the slides. Corpus: **< 1,000 photos likely, ≤ 2,000 upper
> bound**, scanned in batches over time (the importer will run many times).
> `origin=digital` is a **later phase** — but everything here except the FastFoto
> filename parsing is shared with it; don't paint it out.
> **Where this section refines §11, this section is current** (same rule as §10 vs §§1–9).

### 12.1 Decisions locked (Steve, 2026-07-17)
1. **Gallery = everything mixed** (slides + scans + future digital), renamed **"All Photos"**.
2. **Interleave by date** — the §10.13 deferred `sort_key` design comes due now (§12.5).
3. **Batch = the FastFoto subject folder.** Scanner batches carry year/decade +
   month/season + subject; subject becomes the folder, date+subject go into filenames.
4. **"Rolls" tab renamed "Slide Photos"** — label only; the browse-by-magazine
   mechanic and in-page "roll" wording stay as-is.
5. **EXIF date cleanup in the masters is left open** — deliberately decoupled: the app
   derives scan dates from the **filename/batch**, so file-level EXIF hygiene is
   optional archival work, not a blocker (§12.4).
6. **Date precision is expressed at the scan-batch level** (scanner supports decade /
   year / month / season / exact) — not in Lightroom.
7. **No camera/scanner column** — `origin` (`scan|digital`) is the differentiator;
   don't write scanner EXIF into files.
8. **Lightroom location channel = TBD by probe** (§12.9 P2).
9. **Non-family people now allowed** — flagged, grouped separately in the People
   filter (§12.7). Relaxes §3.3's "friends out of scope".
10. **Importer lives in the backend package** (`python -m app.import_photos`, like
    `prewarm`) so it runs in the prod container.
11. **Back-of-photo scans** (FastFoto `_b` files, only when something is written on
    the back) are **linked to their photo** and shown in the lightbox (§12.6, §12.8).

### 12.2 Intake pipeline & file conventions (FastFoto → Lightroom → library)
**Pipeline:** FastFoto scan (batch = subject + date) → Lightroom import (people
face-tags, curation — same workflow as the slides) → **LR export preset** (§11.3:
long edge ~2560, sRGB, metadata embedded, rotation baked, **original filename
preserved**) → copied to **`/mnt/photos/library/photos/<batch folder>/`**.
*(Supersedes §11.3's `photos/<YYYY>/` layout — the batch/subject folder is the unit;
the year lives in the filename.)*

**FastFoto naming (CONFIRMED by probe P1, 2026-07-17):**
`<Year>_<MonthOrSeason>_<Subject>_<NNNN>[_b].jpg`, inside a folder named
`<Year>_<MonthOrSeason>_<Subject>`:
- **Year** = `1985` or a decade `1980s`; **Month** = full English name (`July`);
  **Season** = capitalized (`Summer`). **Omitted tokens vanish entirely** (no empty
  slot): `1992_ProbeYear_0001.jpg`.
- **Spaces in the subject are preserved** in both folder and filename
  (`1980s_Summer_Probe Decade/…`).
- **No subject ⇒ no folder**: files land as `Scanned_NNNN.jpg` at the tree root with
  no date anywhere. **Workflow rule for Steve: always enter a subject when
  scanning.** The importer treats files directly under `photos/` as `batch=null`.
- **`_b` = back-of-photo scan** (confirmed). **`_a` enhanced copies never appeared**
  in probe output (FastFoto configured to keep a single copy) — keep §12.6's `_a`
  handling as a cheap defensive rule anyway.

Backs are scanned only when annotated; they may skip Lightroom (no tags needed) but
**must keep their `_b` filename and land in the same batch folder** as their front.

### 12.3 Schema (one migration)
- `photo.batch` — TEXT NULL. The batch folder name (scans only; slides stay null).
- `photo.back_path` — TEXT NULL. Library-relative path of the paired `_b` scan.
- `photo.sort_date` — DATE NULL, **indexed** (composite `(sort_date, magazine_id, slide_in_mag)`). See §12.5.
- `person.is_family` — BOOLEAN NOT NULL DEFAULT 1. See §12.7.
- **Backfill:** every existing photo gets `sort_date = magazine.date_start` (join via
  `magazine_id`); every existing person gets `is_family = 1`.

### 12.4 Dates & precision for scans — filename-first
**Rule: for `origin=scan`, the batch/filename-encoded date is authoritative.** EXIF is
at most a day-level refiner. (The FF-680W writes Steve's entered date into
`DateTimeDigitized`, not `DateTimeOriginal`; `metadata.capture_date_from_exif` already
falls back Original → Digitized → DateTime, so EXIF works as a refiner today. Fixing
the masters' EXIF is optional hygiene, tracked outside this build.)

Parse the filename date tokens with the **same conventions as §3.8** (`importer/dates.py`):

| Filename tokens | `date_start` / `date_end` | `precision` | `date_raw` label |
|---|---|---|---|
| `1980s` | 1980-01-01 / 1989-12-31 | `approx` | `1980s` |
| `1985` | 1985-01-01 / 1985-12-31 | `year` | `1985` |
| `1985_07` (or month name) | 1985-07-01 / 1985-07-31 | `month` | `Jul 1985` |
| `1985_Summer` | per §3.8 season map (Winter crosses year) | `season` | `Summer 1985` |
| exact date | that day | `day` | `Jul 4, 1985` |

- **EXIF is IGNORED for scan dates — confirmed by probe P1 (2026-07-17).** FastFoto
  *derives* `DateTimeDigitized` from the batch tokens (`1980s`+`Summer` →
  `1980:07:01 12:00:00`; `July 1985` → `1985:07:01`; year-only → `1992:01:01`;
  no date → field absent), so EXIF can never add precision beyond the filename.
  There is no exact-date entry in FastFoto.
- **⚠ Poison fallback:** every LR export stamps EXIF `DateTime` (0x0132) with the
  **export timestamp**. The shared reader's Original→Digitized→DateTime fallback
  chain must NOT be used as-is for scans — a no-date scan would import dated
  export-day. `import_photos` parses dates from the filename only.
- Unparseable/no date → `date_start/end` null, `date_raw` null; the photo still
  imports (browsable, no timeline position; sorts last per §12.5).

### 12.5 Interleaved sort (resolves the §10.13 deferred design)
New materialized **`photo.sort_date`**:
- **Slides:** `magazine.date_start` — all slides in a roll share it, so a roll stays
  contiguous and in card order.
- **Scans/digital:** the photo's own `date_start` (null if unknown).

**New global ORDER BY** (in `queries.py:run_query`, replacing the §10.13 order):
`sort_date IS NULL, sort_date, magazine_id IS NULL, magazine_id, slide_in_mag,
date_start IS NULL, date_start, id`
— i.e. rolls interleave with scans by date; where a roll's span-start equals a scan's
date, the roll's slides come first; unknown-date photos sort last, stable by id.

**Accepted consequence:** magazines now order by **span start date**, not magazine
number (Wendel's numbering is broadly chronological, so drift is minor — and it's the
point of a mixed timeline). Slide order **within** a roll is unchanged. The roll-detail
gallery (magazine filter active) is unaffected. This ordering change is visible even
before any scans import — intended.

The importer sets `sort_date` on every upsert; the migration backfills slides (§12.3).

### 12.6 Importer — `backend/app/import_photos.py`
Non-destructive, idempotent, **never touches `origin=slide` rows** (assert this in
code). Run: `docker compose exec api python -m app.import_photos [--dry-run]`
(dev: `python -m app.import_photos` from `backend/`). Walks `library/photos/**`.

- **Skip:** macOS `._*` AppleDouble files; `_b` files (they are attachments, not photos).
- **`_a`/base duplicates:** if both `X.jpg` and `X_a.jpg` exist, **import `X_a` (the
  enhanced copy), skip the base, and report the pair** so Steve can prune. If only one
  exists, import it.
- **Back pairing:** for each `X_b.jpg`, find the sibling front (`X_a.jpg` else
  `X.jpg`) in the same folder → set that photo's `back_path`. Unpaired `_b` files →
  review report.
- **Identity:** `source_file` = **library-relative path** (`photos/<batch>/<file>`) —
  guaranteed unique across batches (bare filenames are not); `storage_path` = the
  same; `original_filename` = bare filename; `batch` = folder name.
  *Implementation note:* image URLs embed `source_file`, so the image routes'
  path params must be `:path`-typed (slashes) — the existing DB-lookup + containment
  guard (§11.5) already handles resolution safely.
- **Metadata (via `importer/metadata.py`, extended):**
  - **People:** `people_from_xmp` + `face_regions_from_xmp` → `photo_person` with
    region boxes, `source=human-confirmed` — the same resolution as
    `apply_lr_people.py` (canonical names + `person_alias`); unresolved → review CSV.
    The importer **never auto-creates persons** — Steve adds them via Manage People
    (§12.7) and re-runs.
  - **Events:** `dc:subject` keywords matched against the §3.6 vocabulary (exact
    name match, case-insensitive) → `photo_event`, `source=human-confirmed`;
    unmatched keywords → review CSV (never auto-create vocab).
  - **Caption / title:** extend `metadata.py` to read `dc:description` → `caption`
    and `dc:title` → `original_subject` (not currently parsed). Fallback: EXIF
    `ImageDescription` (0x010e) — probe P2 showed the LR caption survives there even
    when XMP is stripped.
  - **Orientation:** LR exports bake rotation into pixels, but `_b` backs that skip
    LR carry a live EXIF `Orientation` flag (values 3/6 seen in probe P1). The
    derivative pipeline must apply `PIL.ImageOps.exif_transpose` when generating
    back-scan derivatives (harmless no-op for orientation=1).
  - **Place (both channels, GPS wins — probe P2, §12.9):** if EXIF GPS is present
    (LR Map module), reverse-geocode with `geocode.py`'s guards → match an existing
    gazetteer place (nearby + name match) or create one (`precision=exact`).
    Otherwise use IPTC text (`Iptc4xmpCore:Location` → `photoshop:City` →
    `photoshop:State`, most-specific first) matched against gazetteer names/
    `raw_variants` with state-name/code normalization; unresolved → review CSV,
    never auto-create from text alone.
  - **Dates + `sort_date`:** per §12.4 / §12.5.
- **Upsert key = `source_file`**; re-runs update changed metadata, never duplicate.
- **Review reports** → `/data/review/` (host-visible at `./data/review/`):
  `unresolved_people.csv`, `unmatched_keywords.csv`, `unpaired_backs.csv`,
  `duplicate_versions.csv`.
- **After import:** `python -m app.prewarm` (thumbnails + display derivatives, §10.10).

### 12.7 People — family and others (refines §3.3, §10.12)
- `person.is_family` (§12.3). **Deriver short-circuit** (`family.py`): if
  `not is_family` → relationship **"Friends & others"** (skip tree derivation; today
  un-derivable people fall into "Extended family", which would be wrong for friends).
  Append "Friends & others" **last** in `REL_ORDER` (`facets.py`). Unlinked-viewer
  flat list (§10.12) unchanged.
- **Manage People modal:** add a "Non-family (friend/other)" checkbox on create and
  edit; `PersonOut` gains `is_family`. Non-family persons take no tree links.
- **Slide-era friends** (e.g. the 4 names in `review/people_lr_unresolved.csv`, incl.
  friend "Mary Catherine") **may now be added** as `is_family=0` + aliases, then
  `apply_lr_people.py` re-run — reversing §3.9's drop-on-import where Steve chooses.

### 12.8 Frontend
- **View toggle: `All Photos | Slide Photos | Scanned Photos`.**
  - *All Photos* = the current gallery (now mixed, new sort). *Slide Photos* = the
    Rolls view, renamed at the toggle only. *Scanned Photos* = the **gallery
    mechanic scoped to `origin=scan`**: full chrome — date slider, filter rail, map,
    selection mode, infinite scroll.
  - Backend: `PhotoFilter` gains `origin: str | None`; `run_query` applies it as a
    **hard scope** (filters results *and* all facet counts; no facet self-exclusion —
    it's a view scope, not a facet).
  - Frontend: `view` state adds `'scans'`; audit every `view === "gallery"`
    conditional ([App.jsx](frontend/src/App.jsx) — DateSlider, rail, body class,
    map band) → chrome shows for `view !== "rolls"`.
- **Dynamic year bounds:** new `GET /api/photos/meta` → `{year_min, year_max}` from
  `min(date_start)` / `max(coalesce(date_end, date_start))`. Frontend fetches once at
  load; `YEAR_MIN/YEAR_MAX` constants ([App.jsx:18](frontend/src/App.jsx#L18)) become
  the fallback until it resolves; "All dates" logic compares against the fetched
  bounds. (Register the route before `/photos/{id}` — the `/photos/ids` precedent.)
- **Lightbox:** origin badge for non-slides ("Scanned print" + batch name in the
  notes panel); the **back-of-photo scan is shown automatically** in the notes
  sidebar (sized to the panel, click-through to full size) when `back_path` is set,
  served through the display-derivative pipeline; download filename for scans =
  `original_filename`.
- **Untagged filter (stretch, admin-only — §11.7 Phase D):** a rail toggle filtering
  to photos with zero `photo_person` rows. Build last; drop if the batch runs long.

### 12.9 Probes — results (run 2026-07-17 on Steve's samples; tool: `python -m importer.probe <file-or-dir>`)

**P1 — FastFoto raw output: ✅ CLOSED.** Findings folded into §12.2 (filename
grammar, no-subject `Scanned_NNNN` root files, no `_a` copies) and §12.4
(`DateTimeDigitized` is token-derived — EXIF ignored for scan dates). Additional
notes: raw scans carry a live EXIF `Orientation` flag (→ §12.6 transpose rule);
FastFoto writes no Make/Model, but LR exports surface `UserComment =
"EpsonFF-680W"` — informational only, `origin` stays the differentiator (§12.1 #7).

**P2 — Lightroom roundtrip: ✅ CLOSED** (after a false alarm: the first probe blamed
the export preset for a missing XMP packet, but the packet was present in the file —
**older Pillow (10.0.1) never populates `info["xmp"]`**. `metadata.read_xmp` now
falls back to scanning the JPEG `applist` for the XMP APP1 segment; fixed
2026-07-17, version-proof either way). Confirmed on Steve's exports:
- **People + face regions:** `PersonInImage` + `mwg-rs` with `stArea` boxes — the
  slide contract holds unchanged on scans. Person names also echo into
  `dc:subject`; the importer must not double-treat them as keywords.
- **Locations — both channels work:** Map-module GPS → **EXIF GPS IFD** (existing
  `gps_from_exif` reads it); typed IPTC → **`photoshop:City` / `photoshop:State` /
  `photoshop:Country`** + **`Iptc4xmpCore:Location`** (sublocation) +
  `Iptc4xmpCore:CountryCode`. Hand-typed values vary in form (`OH`/`USA` vs LR's
  `Ohio`/`United States`) — normalize state names/codes like the geocoder guards do.
- **Keywords:** flat `dc:subject` entries, parents included as separate terms
  (`Events`, `Birthday`, `Places`, `Normandy`); **no `lr:hierarchicalSubject`** in
  this export. Vocabulary-driven matching makes parent terms harmless noise; the
  reader should still prefer `lr:hierarchicalSubject` when present.
- **Caption/title:** `dc:description` / `dc:title` confirmed (plus EXIF
  `ImageDescription` as a caption echo).
- **Capture time:** LR *Edit Capture Time* (Library → Metadata menu) writes
  **`DateTimeOriginal` + `photoshop:DateCreated`** on export while
  **`DateTimeDigitized` survives untouched** — so the archival-hygiene path exists
  and never endangers the scan-entered date. (Steve accidentally changed capture
  time on the probe photos; harmless — app dates are filename-first, and
  *Metadata → Revert Capture Time to Original* can undo it in LR.)

**P3 — resolved.** Exact-date rule: no exact-date entry exists in FastFoto;
filename-only (§12.4). Location channel: support **both** — GPS when present
(reverse-geocode → place, most precise), else IPTC text matched against the
gazetteer (Sublocation → City → State specificity order); unresolved → review CSV.
`metadata.py` extensions needed: `dc:title`, `dc:description`,
`photoshop:City/State/Country`, `Iptc4xmpCore:Location/CountryCode`,
`lr:hierarchicalSubject` (preferred over flat `dc:subject` when present).
Remaining Phase-A task: write the LR conventions companion doc (export preset =
the slide preset's settings; keyword vocabulary = §3.6 event names + gazetteer
place names).

### 12.10 Ops & rollout
- **Files:** Steve rsyncs LR-exported batches from his Mac → prod
  `/mnt/photos/library/photos/<batch>/`. Copy one **sample batch to dev** (VM 201's
  `/mnt/photos`) first — all importer development/testing happens on dev against a
  prod snapshot (`scripts/load-prod-snapshot.sh`).
- **Prod import:** `--dry-run` first, review the `/data/review/` CSVs, then the real
  run, then `python -m app.prewarm`. Safe on the live DB by design (non-destructive,
  upsert-only). **Never** `import_data.py` (§11.8 caveat stands).
- **Backups:** DB snapshot timer unaffected. The scan derivatives are re-exportable
  from the Mac masters (same recovery story as the slides).

### 12.11 Build order (slices for the developer agent)
1. **Probes** (§12.9) — close the P1/P2 contracts; update §12.4/§12.6.
2. **Migration + models** (§12.3).
3. **Interleaved sort** (§12.5) — shippable alone; visible reordering is intended.
4. **`metadata.py` extensions + `app/import_photos.py`** (§12.6) — verify on a dev
   sample batch: dry-run report, import, re-run idempotency, back pairing.
5. **People family/others** (§12.7) — deriver, REL_ORDER, Manage People checkbox.
6. **Frontend** (§12.8) — toggle rename/third view, origin scope, meta bounds,
   lightbox badge + back reveal.
7. **Rollout** (§12.10) — rsync batches, prod import, prewarm, deploy.

**Out of scope for 2a:** digital ingest specifics (shares this code; needs no FastFoto
parsing), ML enrichment (§5), any batch-browse UI (batches are provenance labels for
now — a "browse by batch" view is a possible future analog of Rolls).

### 12.12 Build status — BUILT & VERIFIED ON DEV (2026-07-17), prod rollout pending
Slices 1–6 built and verified on VM 201 against the probe sample batches; slice 7
(prod rollout) is the only remaining step. Migration `a7b8c9d0e1f2` (down_revision
`a6b7c8d9e0f1`) applied on dev — 1,140 slides backfilled `sort_date`, all persons
`is_family=1`.

**Built:**
- Schema/models + migration (§12.3); interleaved `sort_date` sort (§12.5) — verified a
  1963 scan lands between Mag1 (span-start 1962-09) and Mag4.
- Shared readers **moved into the backend package** (`app/metadata.py`, `app/dates.py`)
  so the importer runs in the prod image; `importer/` scripts + `probe.py` updated to
  `from app…`. `read_xmp` also gained an `applist` fallback (older Pillow) — committed
  in `da8c18d`.
- `metadata.extract` extended: `dc:description`/`dc:title`, IPTC location
  (`photoshop:City/State/Country` + `Iptc4xmpCore:Location/CountryCode`),
  `lr:hierarchicalSubject`, EXIF `ImageDescription` caption fallback, face regions.
- `app/import_photos.py` (§12.6): non-destructive, idempotent (verified: 8 new →
  re-run 0 new/0 tags), batch-date parsing, `_b` back pairing (4 linked), `_a` dedup,
  union-add tags, fill-if-empty scalars, review CSVs. **Friend workflow verified**:
  adding an unresolved LR name as `is_family=0` + re-run resolves it and groups it
  under "Friends & others".
- People family/others (§12.7): deriver short-circuit, `REL_ORDER`, `is_family` on
  `PersonOut`/create/edit, Manage People checkbox + per-row toggle.
- Frontend (§12.8): `All Photos | Slide Photos | Scanned Photos` toggle, origin scope,
  `/api/photos/meta` dynamic bounds (dev now shows 1962–**1992**), image routes
  `:path`-typed + URL-encoded (spaced/slashed scan paths serve 200), lightbox origin
  badge + batch + auto-shown back-of-photo (sized to the sidebar) + `original_filename`
  download name.
- `prewarm` extended to cover non-slide photos (path-based cache keys).

**Deliberate deviations / deferrals (for the developer + Steve):**
- **Reverse-geocoding is NOT done in the importer.** `importer/geocode.py` isn't in
  the container image and per-import network calls are undesirable on the prod DB.
  GPS resolves by **proximity to existing gazetteer places** (≤25 km); IPTC text by
  name match; genuine new places go to `review/unresolved_places.csv` for Steve to add
  via the pin editor, then re-run. (Refines §12.6's "reverse-geocode … or create".)
- **Scalar metadata is fill-if-empty on re-import** (caption/title/date/place), and
  tags are **union-add only** — a re-run never clobbers in-app human edits, but also
  won't propagate a later LR caption/tag *change* to an already-imported photo. A
  `--refresh-meta` flag can be added if that's wanted.
- **`_a` dedup / unpaired-back reports:** code paths present but not exercised (the
  probe batches had no `_a` copies and no orphan backs).
- **"Needs review / untagged" filter (§12.8 stretch): NOT built** — drop-if-long item.
- Non-family rename toggle is **not undoable** (low-stakes, one-click reversible).

**Rollout (slice 7, §12.10) — for the Ops step:** rsync LR-exported batches to prod
`/mnt/photos/library/photos/<batch>/`, then in the container:
`docker compose exec api python -m app.import_photos --dry-run` → review
`./data/review/*.csv` → real run → `python -m app.prewarm`. Non-destructive; **never**
`import_data.py`.

### 12.13 Catalog-read people path (added 2026-07-24, refines §12.6)
Real-data rollout surfaced that **file XMP is an unreliable source for people/events**:
Lightroom's per-keyword `includeOnExport` flag suppresses a keyword from *all*
file-metadata writes (not just export), and 18-year-old person keywords in Steve's
catalog (e.g. `Abby`/`Toby`, created 2008) had it off — 113 photos exported with no
people at all, unfixable from the file side. The catalog is authoritative, so people/
events are now read directly from it:
- **`app/read_lrcat.py`** — opens the `.lrcat` (SQLite, read-only/immutable), scopes to
  the `FastFoto/%` folder, and emits a **sidecar** `data/review/lr_people.csv`
  (`base_name,people,events`; people = keywords with `keywordType='person'`, events =
  ordinary keywords minus hierarchy-parent noise) plus a complete refreshed
  `people_seed.csv`. This is the §11.6 "sidecar CSV from Lightroom" input, realized.
- **`app/import_photos.py --people-csv <sidecar>`** — unions catalog people/events onto
  file XMP, keyed by front stem (catalog wins where XMP is empty).
- **`app/seed_people.py`** — idempotent seeder for the new cast; CSV contract
  `is_family=Y|N|Pet` (Pet → `is_family=0` + `person.notes='pet'`, a durable marker for
  a future Pets grouping), `resolved_person_id` on a row = alias to that existing person
  (not a new row). Re-runs sync `is_family`/`notes`.
- **Rollout carries the two CSVs, not the catalog** (the `.lrcat` stays on the Mac).
  Verified on dev: 770 photos, 1222 tags, 0 unresolved, pets recovered. Ops runbook in
  `STATUS.md`.

---

## 13. Phase 2b design — B2-backed digital photos (`origin=digital`) (decided 2026-07-21)

> **Status:** design agreed with Steve **2026-07-21**; **not yet built.** This realizes
> the `origin=digital` half of §11 for Steve's born-digital library. It **refines
> §11.3 and §12** where they assume every master lives on the LXC: for digital photos
> the **masters stay in Backblaze B2**, and the app serves from them by pointer + a
> local derivative cache. Nothing here changes slides or scans. Where §13 refines §11,
> §13 is current (same rule as §12 vs §11).
>
> **What makes this cheaper than it looks:** §11.5 already replaced the slide filename
> regex with a **DB `storage_path` lookup** ([routers/images.py:27-38](backend/app/routers/images.py#L27-L38)),
> so the "where is this file" indirection layer already exists. §13 is mostly (a) a
> storage backend behind that lookup, (b) a manifest-driven importer, and (c) making a
> handful of `.stat()`-on-the-master calls stop assuming a local disk. It is **not** a
> schema redesign or a serving rewrite.

### 13.1 Context — Steve's setup (established 2026-07-21)
- **The whole digital library (~65k photos) lives in a B2 bucket.** Only a **curated
  subset — several thousand** — goes into the app (non-family, duplicate, and
  near-identical shots are culled out). Goal is explicitly to **eliminate the second
  export + the file movements**, not to save LXC disk (the volume has ~32 GB free).
- **B2 holds RAW+JPG pairs** (camera writes both); a few are RAW-only.
- **The JPGs are untouched camera originals** — Steve typically does *not* adjust in
  Lightroom and re-export, so LR develop settings are generally NOT baked into the
  JPGs. Consequence: the camera JPG **is** the intended rendering (serving it direct
  loses no fidelity) — with the accepted exception in §13.10.
- **On-disk layout mirrors B2 exactly.** LR import copies files into a Photo Album tree
  organized `YYYY/mmm-dd/` (sometimes `YYYY/`) on a USB NAS (DS223j); GoodSync mirrors
  that **near-realtime** to the primary NAS (DS418); Backblaze sync copies DS418 → B2
  **nightly**. So a B2 object key = `<prefix>/YYYY/mmm-dd/<file>` with the same relative
  path the LR catalog sees — **no per-photo mapping table needed** (§13.9).

### 13.2 Decisions locked (Steve, 2026-07-21)
1. **B2 is the master tier for `origin=digital`.** The app points at it; it does not
   hold a second copy of the exported JPG.
2. **Pixels from B2, metadata from a manifest, no image export.** The importer reads a
   small **LR-generated manifest** (selection + catalog-only fields); image bytes are
   fetched exactly **once per photo** (prewarm), never on the browse path.
3. **Selection = a Lightroom keyword** (e.g. `Archive > Album`) driving a **Smart
   Collection** — extends the §11.2 controlled-hierarchy contract. Not filenames
   (§11.3 made identity independent of filenames on purpose).
4. **Serve the JPG of a RAW+JPG pair; RAW-only → review CSV** (don't build a RAW
   pipeline for the tail — §13.6).
5. **EXIF leads the date for digital** (`DateTimeOriginal` is reliable and precise);
   the `YYYY/mmm-dd` path is the sanity-check + fallback. **This inverts §12.4's
   filename-first rule for scans** — deliberately, because scan EXIF is scanner-derived
   and digital EXIF is camera-truth.
6. **No full-res download path for `origin=digital`** (display derivative only, §13.7).
   Steve already holds these masters in B2; the app need not be a second door to them,
   and this avoids presigned-URL bearer-token exposure outside Cloudflare Access.
   **Amended 2026-07-27 (Steve): digital *does* get a download button, serving the
   2560px display derivative from the local cache.** The original rationale reasoned
   from Steve's own B2 access; family viewers have none, so hiding it entirely left
   them able to download a 1978 scan but not a 2015 photo of themselves. Full-res
   proxying from B2 stays out for now (§13.10) — and presigned URLs stay rejected.
7. **Importer is manifest-diff aware → gives deletion.** Untagging in LR removes the
   photo from the app (§13.8). This makes the keyword a true bidirectional control
   surface — unlike the scan folder-walk, which can only ever add.
8. **Local derivative cache stays on the LXC** (thumbnails + display), same dirs as
   slides/scans. Browsing never touches B2 in steady state.

### 13.3 Storage abstraction (the one real serving change)
Today `photo_file()` and `_version()` do `library_root / storage_path` and
`.stat()` the result — pure local disk. Generalize to a **backend behind the existing
DB lookup**:

- **New `Photo.storage_backend`** — TEXT NOT NULL DEFAULT `'local'`, values
  `local | b2`. `storage_path` keeps meaning "the key within that backend"
  (`2015/Jul-04/IMG_1234.JPG` — a relative path for both; B2 prefixes with the
  configured bucket root). Existing slide/scan rows are all `local` (backfill default).
- **`app/storage.py`** — thin resolver:
  - `open_master(photo) -> file-like` — `local`: open the file; `b2`: fetch the object
    (B2 S3-compatible API via `boto3`, or the native b2 SDK) into a `BytesIO`/temp.
  - `master_exists(photo) -> bool` — `local`: `path.exists()`; `b2`: `HEAD` the key.
  - `master_version(photo) -> str` — a cheap change-token: `local`: mtime (today's
    behavior); `b2`: the value the **manifest** carried at import (ETag/size/mtime),
    stored on the row (§13.5) — **never a live HEAD per photo** (that would be a B2
    round-trip per gallery tile; the §10.16 pool-exhaustion lesson).
- **`routers/images.py`** switches to `storage.*`; the containment guard stays for
  `local`. **Derivatives already stream from the local cache**, so `/api/thumbnails`
  and `/api/display` are unchanged once the cache is warm — only a *cold miss* pulls
  from B2 (§13.7).
- **B2 config** in `config.py` / `.env`: `B2_BUCKET`, `B2_KEY_PREFIX` (the album-root
  prefix), `B2_KEY_ID`, `B2_APP_KEY`, `B2_ENDPOINT`. Absent ⇒ no `b2`-backed serving
  (dev without credentials still runs; digital rows just 404 their masters, caught).

### 13.4 Kill the per-photo master `.stat()` (do this regardless)
`queries.py:_version()` ([queries.py:19-27](backend/app/queries.py#L19-L27)) stats the
master **once per photo during serialization** — 60 syscalls per gallery page locally,
which would become **60 B2 HEADs per page** for digital rows. This is a latent wart
even today. Fix as part of §13:
- **New `Photo.file_version`** — TEXT NULL, the change-token from
  `storage.master_version` **recorded at import/prewarm time**. `_version()` reads the
  column, never the filesystem. Backfill slides/scans from current mtime in the
  migration; the importer/prewarm refresh it.
- **Derivative staleness for remote masters:** `derivatives.needs_regen` compares cache
  mtime vs *source* mtime — impossible cheaply for B2. Instead **fold `file_version`
  into the cache key** (`safe_key(source_file) + "." + file_version`): when the master
  changes, the key changes, the old derivative orphans (GC'd later). Local slides/scans
  keep the mtime predicate unchanged.

### 13.5 The manifest (LR → importer), the only thing that moves at import
A small CSV/JSON exported from Lightroom for the Smart Collection — **kilobytes, no
pixels**. It carries only what lives *solely* in the LR catalog; date/GPS/caption come
from the JPG's own EXIF/XMP, which `metadata.extract()` already reads and prewarm has
to open the file for anyway (§13.7). Columns:

| Field | Purpose |
|---|---|
| `relative_path` | `YYYY/mmm-dd/<file>` — becomes `storage_path`; B2 key = prefix + this |
| `filename` | bare name → `original_filename`; RAW/JPG pairing key is its stem |
| `version_token` | ETag/size/mtime → `file_version` (§13.4); lets a re-export re-derive |
| `people` | face-tag / `PersonInImage` names (catalog-only) → `photo_person` |
| `keywords` | `Events`/`Places` vocab terms (catalog-only) → events/places |
| *(date/GPS/caption)* | **NOT required** — read from EXIF at prewarm; manifest may override |

- **Resolution reuses the existing machinery** exactly as §12.6: people via
  `person_alias` (unresolved → review CSV, **never auto-create persons**); keywords via
  the §3.6 event vocabulary + §3.4 gazetteer (unmatched → review CSV, never auto-create
  vocab); provenance `source=human-confirmed`.
- **Companion doc:** the §11.2/§12.9 "LR conventions" doc gains the selection-keyword +
  Smart-Collection + manifest-export recipe.

### 13.6 RAW+JPG pairing
- A manifest row names one file. If it's a JPG, use it. If it's a RAW (`.CR2/.NEF/
  .ARW/.DNG/…`), **look for a sibling `.jpg`/`.jpeg` with the same stem** in the same
  `relative_path` folder and serve that instead (record it as `storage_path`; keep the
  RAW name in a note if useful).
- **RAW-only (no JPG sibling) → `review/raw_only.csv`.** Small minority; Steve exports
  those few by hand or lets them sit. Pillow can't decode RAW and rendering it outside
  LR would ignore develop settings — out of scope by decision #4.

### 13.7 Serving & prewarm — one B2 read per photo, ever
- **Prewarm is the fetch point.** Extend `app/prewarm.py` (which already loops
  non-slide rows — [prewarm.py:47-72](backend/app/prewarm.py#L47-L72)): for a `b2` row,
  `storage.open_master` → generate thumb (400) + display (2560) into the local cache →
  **extract EXIF/XMP from the same in-memory bytes** (`metadata.extract` accepts a
  file-like; small change from its current path arg) to fill date/GPS/caption →
  discard the master. Record `file_version`.
- **Steady state:** every browse hits the **local** cache — identical latency to slides
  today. B2 is touched only at prewarm and (if ever re-enabled) full-res download.
- **Cold-miss safety net:** if a display/thumb is requested and absent (cache cleared,
  new import not yet prewarmed), the image route may lazily pull-and-generate — but the
  **intended path is prewarm-at-import**, because a lazy 8 MB B2 pull in the request is
  exactly the slow-client latency §10.16 warned about. Prewarm first; treat lazy as
  fallback only.
- **One-time egress: ~5.4 GB for the 4,680-photo set** (measured 2026-07-27: mean master
  **1.17 MB**, min 0.15 / max 3.04 — the original ~40 GB estimate assumed 8 MB/photo and
  was ~7× too high). At B2's $0.01/GB that is pennies, and free egress is 3× stored bytes.
  **⚠ Cost is not the constraint — the account CAP is.** The first full prewarm died at
  1,900 photos against B2's **default 1 GB/day free-tier download cap**
  (`AccessDenied: download bandwidth or transaction (Class B) cap exceeded`), not a code
  fault. Steve raised the cap to **$25** (~2,500 GB) on 2026-07-27, ~450× headroom.
  Also budget **transactions**: `import_digital` HEADs every sidecar row per run
  (~4,700), so repeated runs are the real Class-B consumer, not the pixels.
- **Local cache footprint:** ~7–10 GB for several thousand photos, inside the 32 GB
  free; pure cache, rebuildable by prewarm.

### 13.8 Sync lag & deletion — the importer's freshness contract
The DS418→B2 copy is **nightly**, so a just-imported LR photo can be **up to ~24 h
ahead of B2**. The importer must be *eventually consistent with what's tagged*, not
assume the object is present:
- **HEAD before create.** A manifest row whose B2 key `master_exists()==False` → 
  `review/not_in_b2_yet.csv` instead of a broken `Photo` row. **Re-running after the
  nightly sync sweeps up the stragglers** — this is the normal workflow, not error
  recovery (the upsert is already idempotent, §12.6).
- **Deletion via manifest diff (decision #7).** Any `origin=digital` row whose
  `storage_path` is **absent from the current manifest** = untagged in LR → soft-remove
  (delete the Photo row + its derivatives; slides/scans untouched). Gate behind
  `--prune` (dry-run lists first) so a truncated/partial manifest can't nuke the set.
- **Topology note (not introduced here, but now load-bearing):** GoodSync *mirrors*, so
  the DS418 is the only always-on copy of a same-day import until the nightly runs, and
  a USB-drive deletion propagates. The app's "in the app" state trails "tagged in LR"
  by up to a day — fine for a family archive nobody browses by the minute.

### 13.9 Schema delta (one migration, down_revision = `a7b8c9d0e1f2`)
- `photo.storage_backend` TEXT NOT NULL DEFAULT `'local'` (`local|b2`).
- `photo.file_version` TEXT NULL — change-token for `?v=` + derivative keys (§13.4).
- **Backfill:** all existing rows `storage_backend='local'`,
  `file_version = str(int(master mtime))` (or leave null → `_version` falls back to a
  one-time stat, self-heals on next prewarm).
- No change to `origin` (the `digital` value already exists, §11.4). Reverse-geocode of
  new GPS follows §12.12's deviation (proximity-match existing gazetteer; genuine new
  places → `review/unresolved_places.csv`, added via pin editor, re-run).

### 13.10 UI/UX
- **Fourth view toggle: `All Photos | Slide Photos | Scanned Photos | Digital Photos`**
  — the §12.8 `origin` hard-scope generalizes with no new mechanic (`view` state adds
  `'digital'`; `PhotoFilter.origin='digital'`). *Optional* — could fold digital into
  *All Photos* only; add the fourth tab if/when the digital set is large enough to
  warrant its own scope. Recommend adding it for symmetry with the scan view.
- **Lightbox origin badge** "Digital photo" + the `YYYY/mmm-dd` (or a friendlier date).
  No back-of-photo, no Rolls membership.
- **Download for digital = the display derivative — DECIDED 2026-07-27 (Steve).** The
  button is present, but its href is the **2560px `/api/display/` derivative** off the
  local cache, not `/api/images/` (which serves a local master and would 404 for a
  `b2` row). Those are the same bytes the lightbox already loaded, so the download is
  free — no B2 fetch, no new failure mode.
  - **Label it honestly.** For slides/scans "Download" means the true original; for
    digital it does not. Use distinct wording (e.g. "⬇ Download (large JPEG)") so the
    difference is visible rather than silent — this is a §13.11-class quiet mismatch
    otherwise.
  - **Do NOT wire download to `storage.open_master`.** That puts an unbounded
    multi-MB B2 GET inside a user request, and `open_master` currently buffers the
    whole object via `BytesIO(...read())`. Full-res proxying would need a streaming
    variant + connection-pool care (the §10.16 lesson) — deferred until the family
    actually asks for originals. It layers on top of this cleanly; nothing here
    forecloses it.
  - `logUsage("download", ...)` still fires, so digital downloads stay visible in the
    §10.9 usage panel alongside slide/scan ones.
- Facets / map / timeline already work for the new rows (`queries.py` is origin-agnostic
  apart from the scope filter).

### 13.11 Accepted trade-offs — record in STATUS.md the day this ships
1. **Unadjusted-JPG divergence.** If Steve *does* adjust a photo in LR and doesn't
   re-export, the app shows the **unedited camera JPG** — silently, permanently. Fine
   given the workflow, but exactly the kind of quiet mismatch that becomes a baffling
   bug report in two years. Document it, don't fix it.
2. **The DB becomes system-of-record for identity.** For B2-backed rows the SQLite DB
   is the *only* thing mapping a bucket key to a photo's meaning — losing it unbacked
   leaves opaque objects in B2. This **raises the stakes on the two accepted backup
   gaps** (STATUS.md known issues #2 snapshot-verify no-op, #4 off-box coverage). Revisit
   those before, not after, digital goes live.
3. **~24 h tag→app lag** (§13.8) — accepted, inherent to the nightly B2 sync.
4. **First-cull is manual in LR** — the app trusts the Smart Collection; it does not
   help you pick the subset.

### 13.12 Open items / probes before build
- **P-B2a — manifest export mechanics:** which LR facility emits the manifest (plugin,
  metadata export preset, `Export as Catalog`, or reading the `.lrcat` SQLite directly)
  and can it include a stable `version_token`? *(Reading `.lrcat` directly is possible —
  it's SQLite — but the schema is reverse-engineered and shifts across LR versions;
  treat as fallback, not default.)*
- **P-B2b — B2 access shape:** S3-compatible endpoint + `boto3` vs native b2 SDK;
  application-key scoping to a single bucket/prefix, read-only.
- **P-B2c — key derivation:** confirm the exact `B2_KEY_PREFIX` such that
  `prefix + relative_path` is the literal object key (account for any bucket-side
  top-level folder the Backblaze sync adds).
- **P-B2d — `mmm-dd` grammar:** exact month token form (`Jul` vs `July` vs `07`) and the
  `YYYY`-only fallback, for the path date sanity-check (`dates.py` already handles year
  precision).

### 13.13 Build order (slices)
1. **Probes** P-B2a–d — close the manifest + key-derivation contracts.
2. **Migration + models** (§13.9) + `storage.py` skeleton (`local` passthrough — no
   behavior change; verify slides/scans unaffected).
3. **Kill per-photo master stat** (§13.4): `file_version` column, `_version` reads it,
   derivative cache key includes it. Shippable alone, benefits slides/scans too.
4. **B2 backend** in `storage.py` (open/exists/version) + config/`.env`.
5. **Manifest importer** — extend `app/import_photos.py` (or a sibling `import_digital`)
   for manifest input, RAW/JPG pairing, HEAD-before-create, `--prune` deletion diff;
   dry-run reports.
6. **Prewarm from B2** (§13.7) — fetch-once, derive, EXIF-from-bytes, record version.
7. **Frontend** — fourth view + digital lightbox badge/download (§13.10).
8. **Rollout** — dev against a small tagged sample + a scratch bucket/prefix first;
   then prod. Non-destructive; **never** `import_data.py`.

**Out of scope for 2b:** RAW rendering (decision #4); ML enrichment (§5); serving the
65k full library (only the tagged subset); presigned-URL public sharing.

### 13.14 Build plan — catalog-read revision (decided 2026-07-25)
The scan rollout (§12.13) proved that **reading the Lightroom catalog directly beats
file/manifest export** (no manual step, no `includeOnExport` surprises). Steve chose
to apply the same to digital: **selection + metadata from the `.lrcat`; pixels from
B2; derivatives cached locally.** This supersedes §13.5's manifest and §13.12/§13.13's
manifest-export slices; the rest of §13 (storage backend §13.3, kill-per-photo-stat
§13.4, prewarm-once §13.7, trade-offs §13.11) stands.

**Selection rule (locked 2026-07-25):** a **people gallery** — include a digital photo
**iff it is tagged with ≥1 person from an include-set** (immediate family to start:
Steve, Cori [catalog name **"Cori Johnson"**, not yet in DB], Kate, Ryan, Marilyn,
Wendel; extensible). People not in the set neither include nor exclude. Untagged
photos (landscape/nature) are excluded by construction.

**Scope + baseline (re-probed on the 2026-07-26 catalog):** digital library = the
**`PhotoAlbum` folder tree**, now rooted under the DS223j USB-NAS mount
(root `Mac_DS223j`, path `PhotoAlbum/…` = `/Volumes/Mac_DS223j/PhotoAlbum/…`), ~67,954
photos — separate from scans (`FastFoto`) and slides. **Scope must NOT hardcode the
root name** — it moved between 7/24 (root `PhotoAlbum`) and 7/26 (root `Mac_DS223j` +
`PhotoAlbum/%` path) when Steve remounted the drive; define it as "the PhotoAlbum tree
wherever rooted" and confirm each sync. **Person-tagged: 5,728** (was 1,618 on 7/24);
**immediate-family rule yield: 4,723** (was 1,137) — Kate 2,350, Ryan 2,192, Steve 726,
Cori 659, Marilyn 135, Wendel 1. **Yield is capped by tagging coverage, not the rule**;
it grows as Steve tags (a single 7/25–26 tagging pass ~4×'d it), re-running the sync
absorbs new tags with zero code change. Note: some photos have `.jpg`+`.psd`/RAW
siblings and some sit loose in `PhotoAlbum/` (not a `YYYY/` subfolder) — "serve the JPG"
must handle both.

**Prerequisites (before go-live):**
1. **Backup hardening — HARD prerequisite. ✅ SUBSTANTIALLY MET (2026-07-27).**
   B2-as-master makes the DB the sole map from bucket-key→meaning; losing it unbacked =
   opaque objects. Status of the two gating issues:
   - **#2 snapshot-verify no-op — fixed in git** (`db-snapshot.sh` now verifies the
     finished artifact and stages via `.partial`). **⚠ Not yet on prod** — ships with
     the deploy below, and until then the B2 round-trip check is prod's only verification.
   - **#4 off-box coverage — closed for the DB.** Snapshots replicate direct from LXC 209
     to B2 (`maegley-apps-offsite/photo-album/db/`, 90-day retention, verified by pulling
     the object back down). **Restore-drilled and passing 2026-07-27**, including
     B2-only recovery of a snapshot local retention had already pruned, and the
     old-schema path (a snapshot one migration behind, upgraded on start, serving 200s).
     Recovery is under a minute — measured, not assumed. See `infra/RESTORE.md`.

   **Residual, and acceptable to ship against:** the whole-container vzdump restore is
   still undrilled, and backup alerting catches "ran and failed" but not "never ran".
   Neither blocks digital — both concern container-rebuild speed, not the DB whose loss
   would orphan the B2 objects.
2. **B2 read-only application key** scoped to the bucket + endpoint → `.env` (Steve
   provisions).
3. **Add Cori Johnson + any new trigger people** to the DB (`seed_people` flow).
   **✅ RUN 2026-07-27** — 28 created from `people_seed_digital.csv` (1 family, 27
   friends), 37 already existed, 0 refused. Import then resolved **0 unresolved people**.
   **Two duplicate identities found and RESOLVED as aliases (Steve confirmed 2026-07-27):**
   - **"Cori Johnson" → `cori_maegley`.** Her maiden name — Steve began tagging her in
     Lightroom pre-marriage and **has not updated the catalog**, so the sidecar will keep
     emitting "Cori Johnson" indefinitely. That makes the alias the correct *permanent*
     resolution, not a stopgap. Left unfixed this would have put **646 digital photos**
     on an identity outside the family tree (`cori_maegley` is family, spouse=`steve`)
     while her slides/scans stayed on the other.
   - **"nath" → `nathan_dee`.** Enter pressed before autocomplete finished.

   Seeding had already created both as new persons (the reviewed CSV left
   `resolved_person_id` blank), so those rows were **deleted before aliasing** — leaving
   them would double-tag every photo, since the name would resolve to both the alias
   target and the stray canonical. Verified unreferenced first (0 photo tags, 0 family
   links, 0 user links). 116 → 114 persons.

   **⚠ The corrected `people_seed_digital.csv` is gitignored** (`data/` — family data
   travels out-of-band, as in the §12.13 scan rollout). **rsync it to prod** with the
   sidecar, or prod's seed run will recreate both strays.

**Probes to close first (next session):**
- **P-D1 B2 key derivation — ✅ CLOSED (2026-07-26).** Bucket `PhotoAlbum1`, S3 endpoint
  `s3.us-west-001.backblazeb2.com`. Catalog on-disk
  `/Volumes/Mac_DS223j/PhotoAlbum/2001/2001_04_08_004.jpg` maps to B2 key
  `Photo Album/2001/2001_04_08_004.jpg` — everything after the top folder is identical;
  only the top folder is renamed **`PhotoAlbum` (catalog) → `Photo Album` (B2, with a
  space)** somewhere in the DS223j→DS418→B2 sync. **Rule: `B2 key = "Photo Album/" +
  (catalog pathFromRoot with leading "PhotoAlbum/" stripped) + baseName.ext`** (handles
  loose-in-PhotoAlbum files too). ⚠ The hand-named `PhotoAlbum`/`Photo Album` mismatch is
  a latent fragility — if the sync ever normalizes it, keys break; worth Steve tidying the
  DS223j naming (also the cause of his LR re-link/path churn).
- **P-D2 B2 auth/fetch — ✅ CLOSED (2026-07-26).** `boto3` S3 client against
  `https://<b2_endpoint>` with `region_name=us-west-001`, `signature_version=s3v4`,
  the read-only app key. HEAD + GET both work; keys with spaces (`Photo Album/…`) pass
  through fine. boto3 not yet in requirements — add at build (slice 2).
- **P-D3 EXIF — ✅ CONFIRMED:** `DateTimeOriginal` read straight from the fetched JPEG
  bytes and matched the folder date (2015-01-10) — EXIF-leads-date is reliable for
  digital. *Still TODO in the importer:* RAW/JPG sibling selection (serve JPG, RAW-only
  → review) and GPS.

**Build slices:**
1. **Schema + storage abstraction — ✅ DONE (2026-07-27).** Migration `b8c9d0e1f2a3`
   (`photo.storage_backend` `local|b2` default local, `photo.file_version`) landed
   2026-07-26; the **caller integration** landed 2026-07-27:
   - `queries._version()` reads `file_version` via `storage.master_version()` instead
     of stat'ing the master during serialization — **the per-photo `.stat()` is gone**
     (was 60 syscalls/gallery page; would have been 60 B2 HEADs/page for digital).
     Verified by forcing a sentinel token into the column and seeing it served.
   - `routers/images.py` resolves through `storage.local_path()` (one containment
     guard, not two copies); `_derivative()` handles both backends — local unchanged
     (mtime predicate), remote serves the versioned cache and 404s on a miss rather
     than pulling from B2 inline (§13.7).
   - `derivatives.cache_key()` folds `file_version` in **for remote only**, so every
     local derivative already on disk stays valid — no mass regeneration on deploy.
     `needs_regen(None, cache)` is the remote predicate (existence + non-empty).
   - `prewarm.stamp_versions()` records the token for local rows; idempotent, runs
     from `python -m app.prewarm` and `importer.make_thumbnails`.
   - **`admin._rotate_file()` restamps `file_version`** after writing the rotated
     master. Easy to miss and load-bearing: image URLs are served `immutable`, so
     once `?v=` came from a column a stale token would have pinned the old
     orientation in every browser that had already loaded the photo.

   *Verified on dev 2026-07-27:* 1,910/1,918 rows stamped (the 8 unstamped are the
   dev probe rows whose files are gone — they degrade to no `?v=`, as before); a
   simulated `b2` row 404s cold, serves its versioned cache in 4–6 ms warm, 404s on
   `/api/images/`, and re-404s when its token changes (old derivative orphans);
   rotate-via-API restamps to the new mtime; slides/scans/faces/cards all unchanged.
2. **B2 backend** in `storage.py` (HEAD/GET/version via the P-D2 choice) + `.env` config.
3. **Catalog digital reader — ✅ DONE (slice 3, `cdd46db`).** `read_lrcat --digital`:
   PhotoAlbum photos tagged with ≥1 `DIGITAL_INCLUDE_PEOPLE`; mount-independent B2-key
   derivation (anchor on last `PhotoAlbum/`); RAW+JPG pairs collapsed by key; capture
   date + GPS from the catalog. Emits `digital_sidecar.csv` + `people_seed_digital.csv`.
   Live catalog: **4,704 selected, 65 people**.
4. **Digital importer — ✅ BUILT & RUN ON DEV (2026-07-27, `app/import_digital.py`).**
   Live import: **4,680/4,704 keys resolved → 4,680 `origin='digital'` rows**, 7,168
   people tags, 397 events, 379 places, 0 unresolved people, 0 awaiting sync, 24
   raw-only. Dev now holds **6,598 photos** (1,140 slides + 778 scans + 4,680 digital),
   spanning 1999–2026. Every digital row carries its B2 ETag as `file_version`, so the
   gallery serves `?v=` with no B2 call. Earlier dry-run: 7,167 people tags, 397 event tags,
   379 places, **0 unresolved people**, 0 awaiting sync, **25 raw-only** — matching the
   ~25 predicted below exactly. Key resolution is a *probe*: the sidecar proposes
   lowercase `.jpg`, the bucket holds the camera's casing, so each row HEADs an ordered
   candidate list (12-way parallel, ~4 min for the full set) and stores the found key +
   its ETag as `file_version`. Misses split by cause — `raw_only.csv` (permanent) vs
   `not_in_b2_yet.csv` (nightly lag, swept up on re-run).

   *Two things the live data forced, worth keeping in mind for future catalogs:*
   the sidecar's `people` column carries full names while `events` carries short forms,
   so every tagged person's first name read as a stray event keyword (638 "Kate", 558
   "Ryan") — now suppressed against per-photo **and** global person-name tokens, for
   reporting only (the event vocabulary is still consulted first). And "Google Upload"
   (449) / "Photo Stream" (92) are Lightroom sync plumbing, not events → `DIGITAL_NOISE`.

   *Keyword review — ✅ DONE (Steve, 2026-07-27).* 32 marked add / 18 ignore →
   `seed_events` created 31 events → re-import attached **525 event tags** (Christmas
   173, Easter 120, Birthday 93, Halloween 80, Vail 65, Zoo 55…). Unmatched fell 50 → 18,
   which is exactly the ignore list and is expected to reappear every run —
   `events_seed_digital.csv` is the durable record, not the report.

   *Places — DEFERRED (Steve, 2026-07-27): "not important yet, I'll look them up later."*
   671 digital photos carry GPS with no gazetteer place within 25 km (largely Colorado,
   which the slide-era gazetteer never covered). The analysis is done and parked in
   **`data/review/places_seed_digital.csv`**: the points cluster into just **26 distinct
   locations** at 15 km, sorted by size, with blank `name`/`region` to fill in — **the
   top 9 cover 91%** of them (the largest, 421 photos at 39.99889/-105.09500, looks like
   home). Per §13.9 places are added via the admin pin editor and picked up on a re-run;
   if that CSV gets filled in instead, a `seed_places` mirroring `seed_people`/
   `seed_events` would be the consistent way to consume it. Nothing else blocks on this —
   the photos are imported and browsable, just not mapped.

   ~~Digital importer~~ — consume the sidecar → `origin='digital'`,
   `storage_backend='b2'`, `storage_path=<resolved B2 key>`; resolve people/events
   (reuse §12 machinery); **HEAD-check B2 and defer misses** (nightly-sync lag, §13.8);
   `--prune` removes rows no longer selected. **B2-verified key resolution (from slice-3
   probes):** try `.jpg / .JPG / .jpeg / .JPEG` for the JPG-of-pair (3,673 jpg-origin +
   **875 `.cr2/.orf/.cr3` resolve via UPPERCASE `.JPG`**); HEIC-origin (131) has no JPG
   twin → use the `.HEIC` key (decode in slice 5); ~25 `.nef/.dng/.tif/.psd` are RAW-only
   → review. Store the resolved `file_version` (ETag) at import so serving never HEADs.
5. **Prewarm from B2 — ✅ BUILT & RUN (2026-07-27).** `prewarm_b2()`: one GET per photo,
   both derivatives from the same in-memory bytes, `width`/`height` filled while decoded,
   master discarded. **All 4,680/4,680 digital photos now have thumbnails + display
   derivatives** (191 MB + 4.3 GB local cache). `pillow-heif` pinned to **0.21.0
   deliberately** — ≥1.0 requires Pillow ≥12, and that bump would change JPEG/resampling
   for every slide and scan derivative too.

   *Two operational findings:* (a) the first run died at 1,900 photos on B2's **default
   1 GB/day free-tier cap**, not a code fault — Steve raised it to $25 (~2,500 GB) and the
   rerun completed clean; see the corrected egress numbers in §13.7. (b) One master
   (`Photo Album/2004/December/2004-12-12-006.JPG`) is **truncated in B2 itself** — the
   download matched the object's own ContentLength, so the stored file is short 48 bytes.
   Prewarm now decodes strictly first and only falls back to `LOAD_TRUNCATED_IMAGES` on a
   truncation error, **salvaging the photo while reporting it**, so archive damage
   surfaces instead of silently becoming a slightly-wrong thumbnail. Worth checking that
   file at the source (Mac/NAS) — the sync may have faithfully copied a bad original.
6. **Frontend — ✅ BUILT (2026-07-27).** Fourth view **"Digital Photos"** added as a
   hard origin scope; the §12.8 mechanic generalized to a `VIEW_ORIGIN` map rather than
   another `view === "scans"` branch, so a fifth origin would be one line. Lightbox badge
   reads **"Digital photo"**. Download points at the **2560px display derivative** and is
   labeled **"⬇ Download (large JPEG)"** with a tooltip saying the full-res original
   stays in B2 — because "Download" means the true original everywhere else in the app
   and a silent downgrade is exactly the §13.11-class quiet mismatch. Back-of-photo and
   Rolls panels need no guard: `back_url`/`magazine_id` are null for digital.

**Prove-out milestone — ✅ DONE (2026-07-26).** Validated on 3 tagged Kate photos: catalog
→ derived `Photo Album/…` key → boto3 HEAD (all exist) → GET (1.38 MB) → PIL decode
(3264×1836) → 400px thumbnail → EXIF `DateTimeOriginal` matching the folder date. The
whole model is de-risked on live data; config/creds wired (`b2_enabled`). Remaining is
turning this into the real code (slices 1–6): `storage.py`, migration, importer, prewarm,
frontend — plus the backup-hardening prerequisite before go-live.

**The weekly sync (Steve's idea):** the whole chain is **idempotent + additive +
`--prune`**, so re-running reconciles the DB to the current tag state — safe to run on
a cadence. One friction: the `.lrcat` copy needs Lightroom **closed** (file lock), so a
fully-unattended cron is awkward. Simplest = a **Steve-triggered `sync` script** (copy
catalog → `read_lrcat` → import → prewarm) run when he's done a tagging pass; a real
weekly cron is possible only if LR is reliably closed on schedule. Decide the trigger
model when we build slice 4.

**Status:** planned 2026-07-25; **build starts next session.** Steve tagging in the
meantime. Nothing here is blocked by tagging coverage — build against the current
~1,137 and it scales as tags grow.

---

## 14. Phase 3 design — Face matching & bulk confirm (2026-07-27)

> **Status: slices 1–5 BUILT and IN USE on dev (2026-07-28).** Designed 2026-07-27; all
> four probes closed the same day. Realizes the face-recognition half of **§5**'s
> enrichment pipeline, which reserved the slot but never specified it.
>
> **Where it stands:** 14,245 faces detected across 6,598 photos · 10,241 enrolled regions
> · **1,008 suggestions accepted, 44 rejected (95.8% observed precision)** · 22 unknown
> groups named, 34 ignored. Remaining: **slice 6** (fold into the weekly sync) and the
> prod-facing export of confirmed tags. **Dev only** — prod never runs detection (§14.8a).
> It **refines §5** where §5 is vague, and depends on §13 having landed: matching needs
> pixel access, which the B2 storage layer now provides.
>
> **Origin (2026-07-26):** Steve, mid-tagging — *"LR is pretty bad at this. Do you think
> that if I reach a critical mass with IDs that an AI could do a better job?"* The
> answer was yes, decisively, and this section is that answer made concrete.

### 14.1 Why — the point is the workflow flip, not the accuracy
Lightroom's face tool is slow, its suggestions are poor, and the confirm loop is
tedious. Today Steve grinds that UI to **author** tags one at a time.

With a matcher the direction reverses: the system proposes *"this is Kate (94%)"* across
a whole batch and Steve **confirms in bulk**. Tagging stops being authoring and becomes
reviewing. This maps onto machinery that already exists — §3.5's provenance model
(`auto-suggested` vs `human-confirmed`, both constants already in `models.py` and in
use) and the §10.3 bulk-tag admin UI. **That is the deliverable. Accuracy is just the
enabler.**

### 14.2 Why this is the easy case
1. **Closed set** — a known cast (116 persons in the DB, ~111 in the catalog), not
   open-world identification.
2. **Rich labels** — years of Steve's manual work is a serious reference set. LR ignores
   most of that signal; a proper matcher uses all of it.
3. **Mature, local, free** — ArcFace/InsightFace-class embeddings run offline on
   ordinary CPUs. **Never a cloud face API**: family faces don't leave the house. That
   is a privacy decision, and it is also simply unnecessary here.

### 14.3 Enrollment audit — ✅ GAP CLOSED (2026-07-27)

> **Resolved the same day it was found.** `read_lrcat --faces` + `import_faces` pulled the
> catalog's geometry in, taking enrollment from **1,784 regions / 82 people** to
> **9,173 regions / 109 people** — and, critically, from **zero references after 2009** to
> 2,092 in the 2010s and 948 in the 2020s. Per-person the change is decisive:
> Kate 204 → **2,374** (now 1990s–2020s), Ryan 107 → **2,307**, Steve 339 → **1,050**
> spanning *all seven decades*, Cori 0 → **646**. Steve did not have to tag anything.
>
> Import behaviour: **adds people tags, not just geometry** (Steve, 2026-07-27) — 240 new
> tags plus 7,149 regions backfilled onto tags that already existed. One region per
> (photo, person), largest box wins. Names resolving to nobody are reported, never
> auto-created; `ignore` in `people_seed_faces.csv` is the opt-out.
>
> The original audit below is kept because it is why this mattered.

#### Original audit (what prompted it)
The reference set is **not** the same as the tag count, and the gap matters:

| | |
|---|---|
| `photo_person` rows | 9,405 |
| …**with a face-region box** | **1,784** (the actual enrollment set) |
| distinct people with ≥1 box | 82 |
| by origin | **scan 1,151 · slide 633 · digital 0** |
| best-enrolled | steve 339, karen 336, marilyn 268, kate 204, ryan 107, wendel 99 |

**Two consequences, and the second is the important one.**

*First*, 1,784 boxes across 82 people is already ample — a matcher needs ~5–20 examples
per person, so the core family is enrolled 10–30× beyond requirement.

*Second, and easy to miss:* **every one of those boxes is from a slide or a scan.**
`import_digital` takes people from the catalog sidecar, which carries names but no
region geometry, so the 4,680 digital photos contributed **zero** reference faces. Our
entire enrollment is therefore **pre-digital-era** — the era where the aging problem
(§14.8) bites hardest. The catalog itself holds far more (~10,639 person links as of
2026-07-26, including recent-era digital faces with regions). **Extracting digital-era
regions from the `.lrcat` is the single highest-value input to this build**, because
recent adults are exactly where face matching is strongest. See probe **P-F1**.

### 14.4 Decisions to confirm with Steve (nothing locked yet)

**D1 — Where does it run?** §5 said "a future ML-capable machine"; that machine still
doesn't exist. Dev VM 201 is **4 cores (i5-8259U, avx2), 3 GB RAM, no GPU, ~1 GB free
while the dev servers run**. Prod LXC 209 (2 GB) is out of the question.
- *Recommended:* **run it on dev VM 201 as an offline batch, with the dev servers
  stopped.** CPU inference is ~0.3–1 s/photo, so a full 6,598-photo pass is roughly
  1–2 hours, once. RAM is the real constraint, not speed — mitigated by batching and by
  writing work files to `/mnt/photos` (162 GB free) rather than `/home` (7 GB).
- *Alternative:* Steve's Mac is far faster, but then the pipeline lives outside this
  repo's deploy story. *Do not* run it on prod — §5 and §8 both say enrichment never
  touches the serving box, and 2 GB makes it moot anyway.

**D2 — Enrollment source. ✅ DECIDED (2026-07-27): (b), extract from the `.lrcat`.**
P-F1 closed yes — 49,459 digital-era regions are sitting in the catalog, a **28× increase**
over the DB's 1,784, covering precisely the 2010s/2020s where we had none. No manual
tagging required.

*Still to settle when the extractor is built:* the catalog names people we have never
seen (Paul Woods, Paxton Leyman, Mallory Layman…). The never-auto-create rule (§12.6)
says those go to a review CSV rather than becoming persons — which is right, but at this
volume the review list will be long, so expect a `people_seed_faces.csv` pass like the
digital one. And decide whether the face import may **add people tags** or only attach
**geometry to tags that already exist** — the conservative default is geometry-only,
since the image-level keyword links already produced 7,168 digital people tags.

**D3 — Detection scope.** All 6,598 photos, or digital-only first? *Recommended:*
**digital first** — it is the largest set, the most recent, the best-matching era, and
the one Steve is actively tagging. Slides/scans are already well tagged from the
manifest and can follow.

**D4 — Threshold policy.** A single global cosine threshold, or per-person? *Recommended:*
one conservative global threshold to start, tuned against held-out confirmed faces, with
the review queue sorted by confidence so the easy bulk clears first.

**D5 — Pets. ⚠ THE PREMISE WAS WRONG (corrected 2026-07-27).** I claimed human face
detectors would not find animals, so pets were out of scope. **SCRFD detects them.** Steve
found Abby and Toby grouped together in the review queue — cluster 10, 86 faces — and the
data backs it: 50 detected faces on Abby-tagged photos, 52 on Toby's.

*Why they group:* ArcFace maps anything out-of-domain into a similar corner of embedding
space, so **all dogs look alike to it**. That also explains the group's low prominence
(0.0014 vs ~0.008 for human clusters) — weak, low-confidence detections.

*Consequence:* pets are **usable but not separable by the matcher**. Clustering groups by
appearance, not identity, so it cannot tell Abby from Toby — a human can, in one glance.
That is exactly what per-face splitting (§14.7a) is for, and it makes pet tagging a
practical side-benefit rather than the out-of-scope item this decision assumed.

### 14.5 Model & runtime
- **InsightFace `buffalo_l`** (SCRFD detector + ArcFace R100 recogniser) on **ONNX
  Runtime CPU**. ~350 MB of models, avx2 is present, no GPU needed.
- Embeddings are 512-float vectors — ~2 KB per face, so even 20k faces is ~40 MB.
  Matching is cosine similarity against per-person **centroids** (plus nearest-neighbour
  against raw references for the hard cases); at this scale a brute-force NumPy dot
  product is instant and **no vector database is warranted**.
- **Offline and batch, never in a request path.** Nothing here is imported by
  `app.main`; the serving stack carries no ML weight (§5, §8).

### 14.6 Schema delta (one migration, additive)
Deliberately **does not** write speculative rows into `photo_person` — suggestions live
apart until confirmed, so an un-reviewed guess can never leak into the gallery, and
discarding the whole ML layer stays a `DROP TABLE`.

- **`face`** — one row per *detected* face: `photo_id`, bbox (normalized, matching
  `photo_person`'s convention), `det_score`, `embedding` BLOB, `detector_version`.
- **`face_suggestion`** — `face_id`, `person_id`, `score`, `status`
  (`pending|accepted|rejected`), `decided_by`, `decided_at`.
- **`face_cluster`** (§14.7a) — `id`, `status` (`pending|named|ignored`), `person_id`
  (set when named), `centroid` BLOB, `n_faces`, `prominence`, `decided_by`, `decided_at`;
  `face.cluster_id` FK points into it. The stored centroid is what makes an `ignored`
  decision **stick across runs** — a new unnamed face near an ignored centroid joins it
  silently instead of re-asking.
- **Confirming a suggestion writes a normal `photo_person` row** with
  `source='human-confirmed'` and the face box copied in — indistinguishable from a
  hand-made tag, which is the point. Rejections are retained so the same wrong guess is
  never re-offered.
- `photo_person.source='auto-suggested'` (constant already exists, currently unused)
  is reserved for a future *auto-apply-above-threshold* mode. **Not enabled in v1** —
  D4 says suggest, never auto-apply.

### 14.7 UI — the bulk confirm queue (**organised BY PERSON** — Steve, 2026-07-27)
A new admin view, reusing the §10.3 bulk-tag patterns:
- Grid of **face crops** (not whole photos) for one proposed person, sorted by
  confidence descending — the visual judgement is fast and near-binary.
- **Accept all / accept above threshold / reject selected**, one click for a screenful.
- Every action is a `contribution` row, so it is **undoable** like every other edit.
- Entry point: a "Suggested people" count badge in the admin bar.

#### 14.7a Unknown-face clusters — the other half of the queue
**Steve's requirement (2026-07-27):** *"there are a lot of people in the background that I
never want to identify. If the tagger can identify those, group if there are multiples,
and allow me to easily ignore people, that would be good."*

This is the more valuable half, because it is the part Lightroom does worst, and P-F4
showed the detector finds **~23% more faces than the catalog names** — so most of what
the queue surfaces will be faces with no name at all.

- **Cluster the unnamed.** Every face that matches no enrolled person above threshold is
  grouped with the faces it *does* resemble. A cluster is then one decision — "that is
  cousin Dave, 47 photos" or "strangers at the zoo, ignore" — instead of 47.
- **Ignore is a cluster-level, persistent decision.** The whole point is that it does not
  come back. An ignored cluster keeps its centroid, so on later runs a new face that
  matches it is auto-assigned and stays silent. Without that, every sync re-asks about
  the same strangers and the feature is worthless.
- **Rank by prominence, not just count.** Background faces have a measurable signature:
  small relative to the frame, lower detector confidence, often profile or motion-blurred.
  Sorting clusters by prominence (median face area × detection score) puts the people
  Steve *might* name at the top and buries the crowd tail — so the common case is
  "confirm the top few, bulk-ignore everything below the fold" without inspecting it.
- **A size floor is the cheapest win.** A face occupying <1–2% of the frame is almost
  never someone worth naming; those can default to ignored and be surfaced only on
  request. Threshold to be set from the measured distribution once faces are indexed.
- **Never auto-name a cluster.** Clustering proposes grouping, not identity; a named
  cluster still becomes ordinary `human-confirmed` tags via Steve's click.
- **Groups must be splittable — ✅ BUILT (2026-07-27, prompted by Steve).** Clustering
  groups by *appearance*, which is not identity, so a mixed group is inevitable: two
  different dogs land together (D5). Whole-group decisions alone would force naming both
  as one animal or discarding both. `GET /face-clusters/{id}/faces` returns the full
  group and `POST /faces/assign` acts on a **selected subset**:
  - *name* → ordinary `photo_person` rows + the faces leave the group; later runs skip
    them anyway, since a face overlapping a confirmed region is no longer unidentified;
  - *ignore* → moved into a **new ignored cluster carrying their own centroid**, not
    merely detached, so the persistent-ignore promise above still holds for them.

  The source group's `n_faces` is corrected either way, so what remains is what is
  genuinely left to decide. Verified: tag 3 of 86 → 83 remain → undo → back to 86 with
  the tags removed.

### 14.8 Honest limits — record these before anyone is surprised
1. **Aging is the hard part.** A face embeds very differently at 5 and at 50, so
   cross-*decade* matching (a slide-era child → their digital-era adult self) is
   genuinely unreliable. Within an era it is strong. Expect **excellent on recent
   adults, shaky on big age gaps and young children** — which is precisely why §14.3's
   digital-era enrollment matters.
2. **Suggest, never auto-apply** (D4). A threshold plus human confirmation keeps
   mistakes out of a family archive that is meant to be trustworthy.
3. **Pets are out** (D5).
4. **Pets are detected but not separable** (D5, corrected). SCRFD finds dog faces and
   clusters them together — ArcFace maps anything out-of-domain into one corner, so all
   dogs look alike to it. A human separates them instantly, which is what per-face
   splitting (§14.7a) is for. Practical side-benefit, not the out-of-scope item D5
   originally assumed.
5. **A 29-person long tail** had only 1–2 catalog examples as of 2026-07-26 and will
   match poorly. That is fine — they are exactly the faces worth tagging by hand, and
   the matcher handles the volume instead.
5. **This is the largest single feature discussed for this project.** It is well-trodden
   and low-risk technically, but it is not an afternoon.

### 14.8a Where enrichment runs, and how it reaches prod (DECIDED 2026-07-27)
§5 said enrichment "writes to the same DB" — written before dev and prod had **separate
databases**. They do, so this needed settling before the schema was fixed.

**Steve's call: run the batch on dev (VM 201), export the results, import them on prod.**
Rejected alternatives: running on prod (642 MB and ~56 min of CPU on a 2 GB serving box,
which §5/§8 both forbid) and running it twice (the two would drift apart).

This is the same shape as everything else here — sidecar and seed CSVs already travel
out-of-band because `data/` is gitignored — and it has one **schema consequence that is
cheap now and expensive later**:

> **Face rows must key on a PORTABLE identity — the B2 object key / `source_file` — never
> a local `photo.id`.** Row ids are assigned per-database and do not agree between dev
> and prod, so an export keyed on them would silently attach faces to the wrong photos.
> Everything the importers already ship keys on `source_file` for exactly this reason.

Practically: `face`/`face_suggestion`/`face_cluster` carry `photo.id` internally for join
performance, but the **export/import format is keyed on `source_file`**, resolved on
arrival. Same rule as `faces_digital.csv` (§14.3), which already keys on `b2_key`.

**✅ Dev-side half BUILT (2026-07-27, `app/faces_io.py`).** `--export` / `--import` of the
face index as a compressed `.npz` — 14,245 faces + 6,598 scan markers in **26 MB**. This
exists because `scripts/load-prod-snapshot.sh` replaces `data/photos.db` wholesale, so a
dev refresh would otherwise discard ~82 minutes of detection every time.

*Verified by actually doing the destructive thing:* deleted all 14,245 faces and cleared
every scan marker, then restored — **300 randomly sampled embeddings came back
byte-identical**, all markers restored, and a second import is a clean no-op.

**Two performance bugs the test exposed**, both of which made the restore unusable
(>5 min, timed out) before the fix:
- `NpzFile` members are **lazy**. Indexing `z["embedding"][i]` inside a loop re-reads and
  re-decompresses the whole 28 MB array on *every iteration*. Materialise each array once.
- Restoring scan markers as one `UPDATE` per photo is 6,598 statements. Bulk-update by
  detector version in chunks instead.

After both: **2.5 seconds.**

*Still to come (slice 5):* the prod-facing export is a different, smaller artifact —
confirmed `photo_person` tags only, no embeddings, since prod never matches.

### 14.9 Probes to close first
- **P-F1 — catalog face regions — ✅ CLOSED, YES (2026-07-27).** The catalog holds
  **49,459 named, non-rejected face regions in the PhotoAlbum tree**, every one with a
  usable bounding box — against **1,784** in our DB. Join is
  `AgLibraryFace` → `AgLibraryKeywordFace` → `AgLibraryKeyword` (person name) →
  `Adobe_images` → the same path/`b2_key_for()` derivation `read_lrcat --digital`
  already uses, so RAW-vs-JPG naming is already handled (faces sit on the `.CR2`; our
  key is the `.JPG` twin).

  **Coordinates are normalized 0..1 corners** (`tl_x,tl_y,br_x,br_y`) plus a small
  `orientation` tilt in radians. Our `photo_person` stores normalized **centre + size**,
  so the conversion is `cx=(tl_x+br_x)/2, cy=(tl_y+br_y)/2, w=br_x-tl_x, h=br_y-tl_y`.

  **It fills exactly the gap §14.3 identified.** Digital-tree faces by decade:
  1990s 448 · 2000s 25,578 · **2010s 15,393 · 2020s 6,973**. Our DB has **zero** after
  2009. Top people: Kate 16,061, Ryan 10,381, Cori 4,128, Steve 3,833 — the same people
  whose enrollment currently stops when they were children.

  **Consequence: Steve does not need to tag more years.** He offered to; the references
  already exist in the catalog and just have not been extracted. That was the single
  biggest risk to §14 and it is now a data-plumbing task rather than months of manual work.
- **P-F2 — throughput and RAM — ✅ CLOSED (2026-07-27). Comfortable.** `buffalo_l`
  (SCRFD + ArcFace R100) on ONNX Runtime CPU, one session, `OMP_NUM_THREADS=4`, over 200
  real display derivatives: **peak RSS 642 MB**, model load 8.7 s, **1.98 photos/s** →
  a full 6,598-photo pass in **~56 min**. That is well under the 1.0–1.5 GB estimated in
  §14.5 — it would have fitted in the *old* 3.8 GB box, let alone the current 9.5 GB.
  **D1 resolved: run it here, as an offline batch.** No GPU, no second machine.
  Note the 00:15 vzdump on VM 201 is `snapshot` mode, so a long batch may span it safely.
- **P-F3 — accuracy — ✅ CLOSED (2026-07-27). 93.5% top-1; D4 threshold = 0.45.**
  1,707 faces embedded from 1,144 photos, 53 people, 80/20 split.

  **Closed-set (the face is someone enrolled): 93.5% top-1** (300/321). Mean cosine 0.714
  when right, 0.408 when wrong.

  **By decade — this inverted the §14.8 aging prediction:**
  1960s **100%** (n=24) · 1970s **100%** (n=19) · 1990s 95.7% · 2000s 94.0% ·
  2010s 94.4% · **2020s 70.8% (n=24)**. Old photos are *not* the weak spot — those people
  have dense same-era enrollment, so matching stays within-era. The soft spot is the
  **2020s**, where enrollment is thinnest (948 regions) and newest people have fewest
  examples. n=24 makes that ±9%, so treat it as "watch this", not a conclusion.

  **The closed-set threshold sweep was misleading and nearly cost us the right answer:**
  precision sat flat at 96–97% from 0.20 to 0.60, implying the threshold did nothing.
  That is an artefact of testing only faces of *enrolled* people.

  **The open-set test is what actually sets D4.** Holding out 15 whole *people* as
  strangers (631 faces the matcher has never enrolled — the §14.7a background-people
  case) gives clean separation: **mean cosine 0.746 for enrolled faces vs 0.263 for
  strangers.**

  | threshold | genuine matches kept | strangers wrongly claimed |
  |---|---|---|
  | 0.20 | 99.0% | **68.1%** |
  | 0.35 | 96.0% | 16.3% |
  | **0.45** | **93.6%** | **4.6%** |
  | 0.55 | 90.6% | 3.8% |
  | 0.70 | 76.7% | 0.8% |

  **Recommend 0.45**: keeps ~94% of real matches while rejecting ~95% of strangers.
  Above it, suggestions go to the by-person confirm queue where a wrong face is visually
  obvious; below it, faces fall through to unknown-clustering (§14.7a) where they are
  bulk-ignored. Note stranger p99 = 0.689 — a few strangers score high (look-alike
  relatives, mis-detections), so **no threshold removes the need for confirmation**,
  which is §14.8 #2 now backed by measurement rather than caution.
- **P-F4 — display-derivative resolution — ✅ CLOSED (2026-07-27). 100% recall.**
  Detection on the local 2560px derivative re-found **502 of 502** known catalog regions
  at IoU>0.3, sampled deliberately from the **60 most crowded photos** (the hardest case
  for small faces). It also found **617** faces against 502 labeled — roughly **23% more
  faces than Lightroom names**, which is extra matching material, not error.
  **So the pipeline never needs to re-fetch a master from B2**: derivatives are already
  local, already sized, and sufficient.

  This doubles as validation of the §14.3 coordinate conversion — LR's normalized corners
  → our centre+size — since a wrong conversion would have scored near zero, not 100%.

### 14.10 Build order (slices)
1. **P-F1–F4 probes** — close the enrollment source, the box it runs on, and the threshold.
2. **Migration + models — ✅ BUILT (2026-07-27, `d0e1f2a3b4c5`).** `face`,
   `face_suggestion`, `face_cluster` per §14.6/§14.7a. Additive; verified as a true no-op
   (health, gallery, digital scope, people, unresolved-locations all 200) and cleanly
   reversible — a downgrade/upgrade round-trip drops and recreates all three with the
   6,598 photos untouched, which is the "abandoning the ML layer is a DROP TABLE" claim
   made real rather than asserted.

   Two decisions baked in: face geometry uses the **same normalized centre+size
   convention as `photo_person.region_*`**, so confirming a suggestion copies straight
   across; and **`embedding` is nullable on purpose** — enrichment runs on dev and
   exports to prod (§14.8a), where the box is needed to crop a face for review but the
   512-float vector never is. That keeps ~2 KB/face off the wire and off the 2 GB box.
3. **Detection + embedding batch — ✅ BUILT (2026-07-27, `app/detect_faces.py`).**
   Reads the **local display derivatives** for every origin through one rule (slides,
   scans and B2 digital all resolve via `derivatives.cache_key`), writes one `face` row
   per detection with box, `det_score` and a 512-float embedding. No B2 fetch, no master
   read — justified by P-F4's 100% recall on exactly these files.

   **Resumability needed a second migration (`e1f2a3b4c5d6`, `photo.faces_scanned_version`)**
   and the reason is worth remembering: ~40% of photos contain **no face at all**, so
   keying resume state off "has `face` rows" silently re-scans every faceless photo on
   every pass. Measured: 49 of the first 80 photos were faceless. Resume now keys on
   *scanned*, not *has faces*.

   `detector_version` is stamped on every row so a future model upgrade can re-detect
   without mixing incompatible embeddings — cosine distance between different ArcFace
   variants is meaningless.

   **✅ FULL PASS RUN (2026-07-27): 6,598 photos, 14,245 faces, 0 errors, 81.7 min**
   (1.33 photos/s — slower than P-F2's 1.98 because digital photos are larger and far more
   crowded). By origin: digital 10,622 · slide 1,821 · scan 1,802.

   **The detector found 55% more faces than the catalog labels** (14,245 vs 9,177) —
   P-F4's 23% estimate was measured on group shots and understated the library-wide gap.

   **480 of those faces are on the 626 photos where nobody is currently identified**
   (366 across 550 slides, 114 across 76 scans). That is the population where matching
   changes what the archive can *do*, rather than re-confirming what Steve already knew.

   **Measured face-size distribution — corrects §14.7a's size-floor claim.** Width as a
   fraction of frame: p10 **2.6%** · p25 4.1% · p50 6.6% · p75 11.8% · p90 18.4%. Only
   **720 faces (5%)** fall under 2%. So a size floor is a *minor* filter, not the cheap
   win §14.7a implied — background faces are smaller than foreground ones but rarely
   tiny. **Prominence ranking and clustering do the real work**; keep the floor as a
   default-collapse hint, not a primary mechanism.
4. **Enrollment + matching — ✅ BUILT & RUN (2026-07-27, `app/match_faces.py`).**
   Links confirmed `photo_person` regions to detected faces by IoU>0.3 (the rule P-F4
   validated at 100% recall), builds a normalized centroid per person from ≥3 references,
   and scores every unidentified face. Pure numpy over embeddings already in the DB — no
   model load, no image decode, runs in seconds.

   **Results at threshold 0.45:** 14,245 faces → **8,689 already identified** (the
   reference set), 81 of 106 people enrolled with enough references, 5,556 unidentified →
   **1,400 suggestions** and 4,156 below threshold falling through to clustering.

   Suggestion scores sit well clear of the boundary — p50 **0.616**, p90 0.769, max 0.905
   — against P-F3's measured 0.714 mean for correct matches and 0.408 for wrong ones. So
   these are not marginal calls clustered at the cutoff.

   **Suggestions are split into two kinds, because they carry different risk:**
   - **genuinely new (1,007)** — the person is *not* yet tagged on that photo. This grows
     what the archive knows, and is the pile to read carefully.
   - **region backfill (393)** — the person is already tagged there but without geometry.
     Confirming adds a box, not a name, so it is near-zero risk.

   Idempotent in the way that matters: a re-run refreshes `pending` rows but **never
   reopens a suggestion already accepted or rejected**, so a human decision is permanent.

   **Corrected 2026-07-27 after testing the accept path:** 323 of the original 1,400
   (23%) were **no-ops** — the person already had a box on that photo, and `photo_person`
   holds one region per (photo, person), so accepting changed nothing. A quarter of the
   queue was clicks that yielded nothing, and only running an accept revealed it; the
   counts alone looked fine. Those are now filtered at match time. The data model cannot
   represent a second face of the same person in one frame, so nothing is lost by not
   asking. **Queue: 1,400 → 1,077** (1,007 genuinely new, 70 true region backfill).
5. **Bulk-confirm UI — ✅ BUILT (2026-07-27/28), in use.** `cluster_faces.py`, eight admin
   endpoints, `/api/face-crop/{id}` (crops the display derivative — the same file
   detection ran on, so boxes line up exactly), and the `FaceQueueAdmin` panel under
   **Manage ▾ → Review faces…**.

   **Clustering reality check:** 4,003 unidentified faces → 2,976 clusters, but **2,520
   are singletons**. A threshold sweep (0.40–0.60) showed singletons dominate at *every*
   setting — lowering it merely merges strangers into implausible blobs (largest cluster
   183 at 0.40 vs 86 at 0.55). So this is inherent, not mistuned: background people
   genuinely appear once. Singletons measured **1.6× less prominent** than multi-face
   clusters, confirming they are the background tail. **The fix was UI, not tuning:** show
   the 456 multi-face groups, make the 2,520 singletons one bulk action.

   **The interface, as it settled after live use.** Steve drove the design by using it;
   most of what follows came from his feedback rather than the original §14.7 sketch:
   - **Two tabs** — *Suggestions* ("is this Kate?", one person at a time, crops sorted
     most-confident first) and *Unknown faces* ("who is this, if anyone?").
   - **Hover preview**: a 480px crop **plus the whole photo, with the subject face
     outlined**. The outline matters more than the resolution — with two adjacent faces
     the crop contains both and there is no other way to tell which is being judged.
     Context (who else is in frame, where) often settles identity faster than pixels.
   - **Keyboard loop**, because a 1,000-item pass is otherwise all mouse travel:
     `↑↓` move · `S` select all · `C` clear · `A` accept · `R` reject · `Esc` clear-then-
     close. On Unknown faces: `↑↓` move · `N` name · `T`/`Enter` tag all · `I` ignore.
     Guarded so typing in a field never triggers a bulk write.
   - **Auto-advance** to the next person/group when the current one is finished, so the
     reviewer stays in the grid rather than back in the sidebar.
   - **Undo in the panel header**, showing what it will reverse. Undo otherwise lives in
     the header menu *which this panel covers*, so fixing a mis-click meant abandoning
     your place mid-pass.
   - **Type-ahead name box**, not a `<select>`: native selects only match from the *start*
     of an option, useless across 118 people — typing "mae" must find every Maegley.
   - **Create-a-person inline**, as a visibly distinct `＋ Create "<name>" & tag` action.
     Deliberately not a silent fallback — that is the shape that produced seven unreviewed
     people earlier the same day (§14.3).
   - **Per-face splitting** for mixed groups (§14.7a) — the Abby/Toby case.
   - **`DELETE /api/admin/people/{id}`**, offered only at zero photos, refusing (never
     cascading) when tags, kin links or a user account still point at the person. Added
     because inline creation had no way back from a fat-fingered name.

   **Two bugs worth remembering, both found by using it rather than testing it:**
   - **Bulk accept died on `UNIQUE constraint failed: photo_person`.** A batch can hold
     **two faces of one person in one photo** (mis-detection, reflection, photo-of-a-photo)
     and `db.get()` cannot see a row added earlier in the same transaction, so both
     inserts queued and the flush failed — taking the *whole* batch down. Exactly 3 such
     pairs existed in 1,003 suggestions, two of them Steve's, which is why it reproduced
     only for him. **Any bulk writer here must track what the request has queued, not just
     what the DB holds.**
   - **The failure was invisible**: `.error` had *no CSS at all*, so a 500 rendered as
     nothing. "Nothing happens" was literally true. Errors are now a red banner, and
     partial outcomes report honestly ("107 reviewed · 105 tagged · 2 already covered").

   **Live results (2026-07-28), which is the real validation:**
   **1,008 accepted / 44 rejected = 95.8% observed precision**, against P-F3's predicted
   93.5% — better because the queue only ever shows faces clearing 0.45, so the marginal
   cases were filtered before Steve saw them. 22 groups named, 34 ignored, 25 suggestions
   left. Enrollment has grown 9,177 → **10,241 regions** as a side-effect of confirming.

   *Steve's read on his own rejections:* mostly **reflections and pictures-of-pictures**.
   They measure 6× smaller in area than accepted faces (median 0.0017 vs 0.0097) with
   lower detection scores — worth rejecting not because the tag would be wrong but because
   such faces make poor references and would drag a person's centroid toward "small and
   blurry".

5b. **Audit tooling — ✅ BUILT (2026-07-28), added after live review found mis-IDs.**
   Steve worked the queue to completion (1,029 accepted / 48 rejected, 81 groups named,
   380 ignored) then found wrong people while browsing the People filters. Two distinct
   causes, and the second was the more important one:

   **(a) Bulk-accepting unseen faces.** Single accepts of **105, 105 and 102** happened
   against a grid showing ~3 rows, so most of each batch was committed without being
   looked at, and confidence falls toward the bottom of a sorted list. Fixed by stating
   the count ("Select all 105"), warning above 12 selected, showing "only 8 shown — 78
   hidden" on groups, and **disabling Tag all until a group is expanded**.

   **(b) Mis-tags that this app never created.** A crowd photo carried "Mary Emma Beck"
   and "Brendan Lefkowicz" on ~2%-wide boxes **straight from the Lightroom catalog** —
   no suggestion, no cluster naming. LR's own face data disagreed with its keyword list
   for the same photo. `import_faces` imported it faithfully.

   That made the first audit view structurally blind: scoring only covers tags *this app*
   accepted. **Face size is the origin-independent signal** — Steve's rejections measured
   **6× smaller** than his accepts (median area 0.0017 vs 0.0097).

   **Two audit lenses**, under *Check accepted*:
   - **By confidence** — accepted suggestions, lowest score first; `unaccept` removes the
     tag and returns the suggestion to pending.
   - **Tiny faces** — *every* boxed tag by ascending area regardless of provenance, with
     a **per-person sidebar** (79 people carry tiny tags; Steve 170, Kate 142, Karen 121).
     Reviewing one person at a time means holding one face in mind instead of forty.

   **`/api/tag-crop/{photo_id}/{person_id}` crops the tag's own region**, not a detected
   face. Resolving tags to `face` rows left **254 of 400 unrenderable** — a tag's box and
   a detector's box are independent, so LR-imported regions rarely coincide with a
   detection. The region is the thing being audited, so crop that.

   *Both removals are undoable and restore the box.* Some crops are legitimately near
   black: a few-pixel face on an underexposed slide really is unreadable, which is itself
   the answer about whether the tag is worth keeping.

5c. **Prod hand-off — ✅ BUILT (2026-07-28, `app/tags_io.py`).** The only path by which
   review work reaches the live site, and the thing that makes the review a one-time
   cost rather than something to repeat per environment.

   `--export` on dev writes **`tags_export.json.gz` (0.21 MB)** — every `photo_person`
   with its box, plus the people and aliases, keyed on `source_file` and `person.id` per
   §14.8a. `--import` on prod adds tags, fills in regions, and **creates people that only
   exist on dev** (12 of them: Veronica, Katie Kissinger, Mary Francis Hollenkamp…) —
   those are human decisions being applied, not auto-creation.

   **`--prune` carries removals**, which matters as much as additions: a mis-tagged face
   deleted during review has to disappear on prod too, or the cleanup never lands where
   the family actually looks. Gated and dry-run-first.

   **Bug found in testing, worth remembering:** the export first listed only photos that
   still *had* tags. A photo whose tags were **all** removed then fell outside prune's
   scope, so prod kept them — silently, with nothing reporting a difference. Scope is now
   every photo dev knows about (6,598), not just the 5,992 with surviving tags. It cost
   20 stale tags in a test and would have cost them permanently in production.

   *Verified against a real prod-shaped DB* (dev's pre-face-import snapshot): import
   added 1,315 tags, filled 7,185 regions, created 12 people, pruned 38 — ending at
   **exactly** dev's 10,682 tags / 10,280 regions / 126 people. A second run is a clean
   no-op.

5d. **Review UI, as it settled (2026-07-28).** Driven by Steve using it; recorded
   because the shape is not obvious from the original §14.7 sketch.

   **Five tabs**: *Suggestions* (by person, confidence-sorted) · *Unknown faces* (groups,
   splittable) · *Check accepted* (the audit) · *Missing thumbnails* · with the peek
   preview shared across all of them.

   **The audit became one view, not three.** "By confidence" and "Tiny faces" started as
   separate tabs and were merged on Steve's observation that they are the same list with
   different filters — separate lenses meant a bad tag could hide from whichever one you
   were using. Now: person sidebar (Everyone + per-person counts), sort by size or
   confidence, optional score ceiling, optional tiny-only. Filters compose; sidebar counts
   honour them, so the sidebar can never disagree with the grid.

   **Paged, never capped.** It first took 500 rows silently — with 10,275 tags there was
   no way to tell what was hidden. Now "300 of 988" with *Load more*. Paging rather than
   a bigger cap because the grid makes one image request per row.

   **Missing thumbnails**: 106 of 126 people had none. Every tagged person now has face
   boxes, so the app proposes each person's **largest** box (bigger crop = better 240px
   thumbnail) with alternatives to click. Nothing written until Set; one undoable batch.

   **Rotation now moves face boxes with the pixels** (`_rotate_regions`). `region_*` and
   `face.x/y/w/h` are normalized to the image *as stored*, so rotating pixels alone left
   every outline pointing elsewhere — silently. Zero rotations had happened, but 1,150
   local photos carry boxes, so the lightbox rotate button had become a landmine.
   **Digital photos refuse rotation**: B2 masters are read-only and rotating just the
   derivative would be reverted by the next prewarm.

   **Recurring root cause worth naming: code written before §13 assumes a local master.**
   `photo_file()` correctly refuses remote masters, so three separate image paths 404'd
   for digital photos before being switched to the display derivative — most recently
   `/api/faces/{person_id}`, which would have broken most of the new thumbnails. Anything
   reaching for pixels must go through `derivatives.cache_key`, not the master.

6. **Rerun cadence** — folds into the weekly `sync` script (§13.14) so newly imported
   photos get suggestions automatically.

**Out of scope for Phase 3:** open-world identification (strangers stay unnamed), scene
and activity hints (§5's other half), auto-apply without confirmation, pets, and any
cloud inference whatsoever.

---

## 15. Phase 4 feature request — Direct-to-prod ingest: inbox, outings, cull (2026-11-13)

> **Status: design agreed with Steve 2026-11-13; probes run and ops review merged the
> same day (§15.12, §15.17). Not built. Two questions open in §15.18.**
> Supersedes §13.14's catalog-driven selection and "weekly sync" for new photos, and
> reverses §14.8a ("enrichment runs on dev and exports to prod"). Everything else in
> §13 (B2 as master, derivatives cached locally, one B2 read per photo) and §14 (model,
> 0.45 match threshold, review UI) stands.

### 15.1 Problem
New photos reach B2 through Lightroom, mostly as periodic zip downloads from the family's
shared Google Photos album plus some DSLR imports. The app only learns about them through
a Lightroom-catalog step (§13.14) that selects photos **tagged with a family member in
Lightroom** — and Steve stopped tagging people in Lightroom on 2026-07-29. So the current
procedure selects nothing new. Three further gaps:

- **Face-less photos that belong to a trip are lost.** Example: the US National
  Whitewater Center trip (North Carolina) — most shots are too distant for faces but are
  the memory of the trip.
- **Phone batches carry junk** (package labels, receipts, everyday-life snaps) that
  Steve tries to delete before import and sometimes misses. The app has no cull tool.
- **Ingest depends on dev.** Detection runs on VM 201 and results are exported to prod
  through ops. Steve's call (2026-11-13): **dev is for software development only; photos
  go straight to prod to be evaluated, added or culled.**

Baseline on 2026-11-13: about 450 viewable photos (326 HEIC, 124 JPG) uploaded to
`Photo Album/2026/2026-07` … `2026-11` that day, none in the app. They are the first batch.

### 15.2 Decisions (Steve, 2026-11-13)
| # | Decision |
|---|---|
| 1 | **Prod ingests from B2 automatically every night.** No Lightroom catalog copy, no dev step, no ops round-trip per batch. |
| 2 | **Approve first.** New photos land in an admin-only inbox on prod; the family sees nothing until an admin publishes. |
| 3 | **Scope: new arrivals only.** The ~60k older digital photos never selected under §13.14 are not swept (§15.13). |
| 4 | **Selection = recognised face + its outing.** A photo is selected if it has a face matching **anyone known to the app** (family or friend), or it belongs to the same outing as such a photo. |
| 5 | **Outing = close in time and, where GPS exists, in place.** Not "same calendar day", not multi-day trip chaining. |
| 6 | **Unselected photos are not hidden from admins:** a "Not selected" tab, grouped by outing, with one-click rescue. |
| 7 | **Likely junk goes to its own tab**, pre-marked for culling, confirmed in one click. A photo with a recognised face is never classed as junk. |
| 8 | **Near-duplicates are stacked; the admin picks.** A suggested best is offered; nothing is auto-culled. |
| 9 | **Cull = reversible hide, on any photo** (digital, scan, slide; inbox or already published). Remembered so ingest never brings it back. Nothing is deleted from B2 or the library. |
| 10 | **Strong face matches are auto-tagged**; weaker ones stay suggestions. This reverses §14's "suggest, never auto-apply" for the strong band only. |
| 11 | **Events:** name the outing in the inbox (publishing tags the group), **and** read keywords embedded in the files when present. |
| 12 | **Permissions:** all admins can work the inbox and cull. |
| 13 | **Notification:** count badge in the app; Telegram only on failure (including "never ran"). |
| 14 | **File types:** JPG, JPEG, HEIC only — "this should just be a photo app". PNG, RAW-only shots and videos are skipped and logged. Video may come later as its own feature. |
| 15 | **Capacity:** grow LXC 209 (target about 6 GB RAM / 4 cores) and run ingest as a separate, memory-limited, low-priority container in the same Compose stack. |

Follow-up answers (Steve, 2026-11-13, second pass):

| # | Decision |
|---|---|
| 16 | **Deleted from B2 → culled automatically.** If a master disappears from the bucket (Steve deleted it in Lightroom), the app culls the photo and lists it in the run report. It stays restorable from the Culled view using its cached derivatives. |
| 17 | **Replaced in B2 → refreshed in place.** A changed ETag regenerates the derivatives and keeps tags, event and visibility; faces are re-detected. |
| 18 | **Inbox items never expire.** |
| 20 | **Moved or renamed in Lightroom → re-pointed, not culled** (gap found by ops, 2026-11-13). The sync turns a move into delete-old-key + upload-new-key. Before culling a vanished key, reconcile matches it to a new key by size + capture time (or ETag) and re-points `storage_path`, keeping tags, faces and visibility. |
| 19 | **Prod's faces are the gold copy; nothing face-related moves from dev.** All face review is finished on prod. The 378 suggestions pending on dev stay on dev and are not carried over. |
| 19a | **Decision 19 re-confirmed with the cost known (Steve, 2026-11-13) — no exception, no carry-over tool.** Of the 575 suggestions prod's first face pass produced, 353 are faces Steve had tagged on dev after the 5 August sync, 60 he had rejected there, 16 carry some other dev decision and 146 are new; the 355 August scans have 342 people tags on dev and 0 on prod (measured by ops, `OPS-2026-11-13-11`). He will re-review on prod. Do not propose transferring them. |

### 15.3 What Steve does, end to end
1. Import into Lightroom as today (Google Photos zip or DSLR card). Lightroom → NAS → B2
   sync is unchanged. Optional: add keywords in Lightroom.
2. Do nothing. Overnight, prod finds the new objects and analyses them.
3. Next visit to photos.maegley.org, the ⚙ Admin menu shows a badge ("37 new").
4. Open **Inbox**. Photos are grouped by outing. For each group: glance, cull strays, pick
   from stacks, optionally type an event name, press **Publish**.
5. Glance at **Likely junk** and confirm; skim **Not selected** for anything worth rescuing.
6. Weaker face suggestions for the published photos appear in Review faces as today.

### 15.4 Nightly pipeline (runs on prod)
Each stage is idempotent and resumable; an interrupted run costs only the photo it was on.

1. **Discover.** List `Photo Album/` in bucket `PhotoAlbum1`. A key is new if it is not
   already a photo row (any state) and its `LastModified` is on or after the cutover date
   (2026-07-27 — the last catalog sync; this is what keeps the 60k backlog out). Skip
   non-digital trees (`FastFoto/`, `PreProcess_Slides/`, `_gsdata_/`) and sync artefacts
   (`.bzEmpty`, `.log`, `._*`). Only `.jpg` / `.jpeg` / `.heic` are candidates. RAW+JPG pairs collapse to the JPG as in §13.6. Skipped
   types are logged per run.
2. **Fetch once.** One GET per new photo; from the in-memory bytes produce thumbnail +
   display derivative, read EXIF (capture time, GPS, orientation) and embedded keywords
   (XMP `dc:subject` / IPTC), and store the ETag as `file_version`. Master discarded (§13.7).
3. **Faces.** Detect + embed on the display derivative (§14.5 model, unchanged), then
   match against the enrolled index.
4. **Junk score.** Local zero-shot image classifier (no cloud inference, as §14).
5. **Near-duplicates.** Perceptual hash within a short time window → stacks, with a
   suggested best (sharpness; fewest closed eyes where faces exist).
6. **Outings.** Cluster by capture-time gap and GPS distance (§15.5).
7. **Verdict.** Assign each photo a triage class and write it as a `pending` row.
8. **Reconcile.** A digital row whose key is no longer in the listing is culled
   (decision 16), guarded: if a run would cull more than a small number at once it culls
   none and alerts instead, so a failed or partial listing cannot empty the gallery. A
   row whose ETag changed is refreshed in place (decision 17).
9. **Report.** Record the run (counts, skips, errors, duration); alert on failure.

Late arrivals: a photo that lands in an outing whose other photos were already published
arrives in the inbox attached to that outing, pre-filled with its event.

### 15.5 Selection and grouping rules
- **Outing:** consecutive photos (by capture time) with a gap under **2 hours**, split
  when GPS is present on both sides and the distance exceeds **5 km**. Both numbers are
  starting points to tune on the first real batch (P-I3). Photos with no usable capture
  time fall back to the date in their B2 folder (`…/2026-07/2026-07-25/`) and form a
  per-folder group.
- **Trigger:** a face matching any person in the app at or above the §14 threshold (0.45).
- **Triage class, first match wins:**
  1. `selected` — has a trigger face.
  2. `junk` — junk score over threshold **and no detected face at all** (known or
     unknown). Tightened after P-I2: every flagged photo that contained a face was a
     false positive.
  3. `related` — same outing as a `selected` photo.
  4. `unselected` — everything else.
- Inbox tab = `selected` + `related`. Likely junk tab = `junk`. Not selected tab =
  `unselected`. A junk-flagged photo inside a selected outing still goes to Likely junk,
  shown with its outing so a misjudged trip photo is easy to spot.
- Outings containing only **unknown** faces land in Not selected, flagged "has faces", so
  a new friend can be named in Review faces and the group rescued.

### 15.6 Data model (one additive migration)
- `photo.visibility`: `published` | `pending` | `culled`. Default and backfill `published`
  for all existing rows.
- `photo.triage`: `selected` | `related` | `junk` | `unselected` | null (null for anything
  not ingested by this pipeline). Records what the pipeline thought, kept after publish
  so its accuracy can be measured.
- `photo.outing_id`, `photo.stack_id`, `photo.phash`, `photo.junk_score`,
  `photo.culled_at` / `culled_by`.
- `outing`: id, start/end time, centroid lat/lon, `event_id` (set when named).
- `ingest_run`: started/finished, counts by class, skipped keys, errors.
- `photo_person.source` gains a distinct value **`auto-face`** with the match score.
  Lesson from §14: Lightroom-imported tags were written with the same source as
  hand-made ones and can never be told apart or bulk-reversed. Auto tags must be.
- The culled row **is** the "do not re-import" ledger — discovery skips any key that has
  a row in any state. No separate tombstone table.
- The `face` / `face_suggestion` / `face_cluster` tables already exist on prod (schema
  deployed 2026-07-28, empty); they become live there (§15.11).

### 15.7 Visibility enforcement — the part that must not leak
Today "in the database" means "visible to the family". After this, most new rows start
hidden, so every read path has to filter:

- Non-admins see `published` only — in the gallery, facet counts, map pins, timeline,
  Rolls, person thumbnails, search, **and** the image endpoints (a guessed URL for a
  pending or culled photo returns 404 to a non-admin).
- Admins see `published` in normal browsing too; `pending` and `culled` appear only in
  the Inbox and Culled views, so admin browsing matches what the family sees.
- Implement as one shared query predicate, not per-route conditions, with a test that
  walks every photo-returning and image-serving route as a viewer and asserts no
  non-published id is reachable.

### 15.8 Inbox UI (⚙ Admin → Inbox, badge = pending selected + related count)
- **Tabs:** Inbox · Likely junk · Not selected · Culled.
- **Outing groups:** header with date range, place (from GPS, if resolvable), photo
  count, and an **event field** (autocomplete over existing events; typing a new name
  creates it on publish). Embedded-keyword matches pre-fill it.
- **Grid** in the Rotation-sweep style: click toggles keep/cull; stacks show a count and
  expand to choose which to keep (suggested best pre-selected; unchosen ones are culled).
- **People chips** on each photo: auto-tagged names shown solid, suggestions outlined;
  either can be removed before publishing.
- **Actions:** Publish group · Cull group · Publish all selected · Confirm junk (culls
  the tab) · Rescue (Not selected / Likely junk → Inbox) · Restore (Culled → where it
  came from).
- Every action is undoable and recorded in the contribution log like other admin edits.

### 15.9 Cull on published photos
- **Cull** button in the lightbox (admin), and a multi-select mode in the gallery for
  bulk culling. Works for all three origins.
- Culled photos leave every family-facing view at once, keep their tags, faces and
  derivatives, and can be restored from the Culled tab.
- A culled photo's face tags stop counting toward person photo counts and are excluded
  from the match index while culled.

### 15.10 People tagging
- **Strong band → auto-tag** with `source='auto-face'` at ingest time; the tag becomes
  visible when the photo is published. Threshold is **not** chosen yet: set it from the
  existing review history (1,029 accepted / 48 rejected suggestions, with scores) so that
  auto-tagging would have been wrong well under 1% of the time (P-I1). §14 measured that
  about 4.6% of strangers clear 0.45, so the strong band must sit clearly above it.
- **Between 0.45 and the strong threshold → suggestion**, reviewed as today. Still
  enough to *select* the photo.
- **Pets** remain unseparable by the model (§14.8); never auto-tagged.
- An "Auto-tagged" filter in Review faces → Check accepted lets Steve audit and bulk-undo.
- Auto tags are excluded from enrolment until a human confirms them, so a wrong auto tag
  cannot teach the index to repeat itself.

### 15.11 Events
- The event name on an inbox group is applied to photos **as they are published** and to
  nothing else (revised 2026-11-14, was: tags every published photo in the outing). Photos
  already published keep their event when the name is changed or cleared, so one outing
  can go out in parts — some as "Birthday", some with no event. A typo found after
  publishing is fixed in Manage events. Reason: Steve published two cake photos and the
  two dog photos of the same outing went out as "Birthday" with them (`OPS-2026-11-14-07`).
- The per-group buttons are **Publish event / Cull event / Rescue event** and act only on
  the checked photos of that group, like the toolbar buttons; with none checked they are
  disabled. "Keep best of stacks" still acts on the whole group.
- Embedded keywords are matched against the event vocabulary (existing union-add rules,
  never auto-create). Unmatched keywords are shown on the outing header as one-click
  "use as event name" suggestions instead of going to a CSV report.
- Whether keywords actually reach B2 inside the files is unverified (P-I5): Lightroom
  only writes them if "write metadata to files" is used, HEIC support is uncertain, and
  XMP sidecars may not sync. If the probe fails, decision 11 reduces to outing naming.

### 15.12 Infrastructure (ops-owned; to be agreed with ops before build)
- **LXC 209 resize** from its actual 4 GB / 2 cores (not 2 GB as older notes say) to
  **6 GB / 4 cores**; ops can go to 8 GB without further discussion. Online `pct set`,
  no downtime. **Needed before slice 2** (the one-time detection pass), not slice 8.
- **`ingest` service** — a one-shot Compose service built as a **separate image target
  on top of `api`**, so the site image and its rollback tags stay small. `mem_limit` =
  `memswap_limit` (clean OOM, never thrashes the swap shared with the site) set from
  measured peak + 30% — **2.6 GB** on the P-I4 figures; `cpus: 2`, low `cpu_shares`.
  Writes to the same SQLite DB in short transactions.
- **Host-side `photo-ingest.service` + `.timer`** (tracked in `infra/`), running
  `docker compose run --rm ingest`, with `ExecStartPre=infra/db-snapshot.sh` (a restore
  point before every run; snapshot `KEEP` rises 14 → 28) and `TimeoutStartSec=4h` so a
  hung run can never reach the next vzdump.
- **Schedule: `OnCalendar=*-*-* 07:30:00 America/Denver`.** ⚠ Time zones: the Proxmox
  host is America/Denver, **LXC 209 runs UTC**. The vzdump is 02:00 Mountain; the
  "03:30" DB snapshot is 03:30 **UTC** (20:30 Mountain the evening before). The NAS → B2
  sync starts at 00:00 Mountain, lands `Photo Album/` in the first hour, and finishes
  05:00–07:00. Every timer is written with an explicit zone. A very large upload can
  outlast 07:30, so a batch may split across two nights — the late-arrivals rule
  (§15.4) covers it and must be tested.
- **Model weights are installed once at deploy** into a host directory mounted
  read-only (`/opt/photo-project/models`); nothing is downloaded at run time. ONNX
  only, no torch.
- **Image build:** the model libraries enlarge the image and prod builds without
  BuildKit on a small box; the resize eases the known build-OOM risk (STATUS #5).
- **Alerting.** No alert path exists on LXC 209 today (backup failures are silent too).
  An `ExecStopPost=` wrapper publishes a retained MQTT message to the Home Assistant
  broker on `photo-album/ingest/status` —
  `{"state":"ok|failed","finished_at":"<ISO8601>","new":N,"errors":N}` — driven by
  `$SERVICE_RESULT`, so OOM kills and timeouts are reported as well as app errors. Ops
  builds the HA side: Telegram on `failed`, and a dead-man alert at 09:00 Mountain if
  `finished_at` is over 26 h old. Dev supplies the wrapper and this payload contract.
- **B2:** prod already holds the read-only key. Egress is one GET per new photo
  (hundreds per batch), far below the cap. Discovery **must** list with
  `Prefix="Photo Album/"` (109k objects, 110 calls); the bucket as a whole is 240k
  because `Lightroom/` syncs into it too.
- **Derivatives for junk and unselected photos** are generated too (the tabs need
  thumbnails). Culled photos' display derivatives may be dropped after a retention
  period to reclaim space; thumbnails kept.
- **Backups:** the DB now also carries triage and cull decisions; existing snapshot +
  B2 off-site cover it. The face index (~26 MB of embeddings) becomes prod data and is
  covered by the same snapshots.

### 15.13 Cutover and what is retired
1. **Build the match index on prod, from prod's own data (decision 19).** Prod holds
   the confirmed people tags and face boxes but, as far as dev's records show, no
   embeddings (the `face` table was deployed empty — **verify with ops first**). So the
   one-time step is a full detection pass *on prod* over the existing library (about an
   hour at dev's measured speed; needs the LXC resize first), enrolled against prod's
   confirmed tags. Nothing is imported from dev: not faces, not suggestions, not clusters.
2. **Review faces becomes a prod feature.** Any dev-only gating is removed.
3. **Dev refresh simplifies:** a prod snapshot now contains the faces, so the
   `faces_io` preserve/restore ritual and the `tags_io` dev → prod export cycle are no
   longer part of normal operation. **`tags_io --import` must never be run on prod
   again** — dev's face state is now strictly a development copy. Kept in the repo as tools, removed from the runbooks.
4. **Retired for new photos:** `read_lrcat --digital`, `digital_sidecar.csv`,
   `import_digital`, and **`--prune` in particular** — with no sidecar, a prune would
   read "everything is unselected". The 4,679 existing digital rows stay `published`
   and are never pruned; removal is by cull only.
5. **First run** covers the ~450 photos from July–November 2026.
6. STATUS.md, CLAUDE.md and `infra/DEPLOY.md` updated to say dev is code-only.

**Out of scope:** backfilling the ~60k older digital photos (can later reuse this
pipeline by moving the cutover date back a year at a time); video; RAW-only decoding;
multi-day trip chaining; auto-culling of any kind; telling pets apart; any cloud
inference; a "check now" button (a manual run is an ops command until proven needed).

### 15.14 Probes to close before building
- **P-I1 auto-tag threshold** — from the accepted/rejected suggestion scores already in
  the DB. Output: a threshold and the measured error rate at it.
- **P-I2 junk classifier** — pick a CPU-sized zero-shot model; label the ~450-photo
  batch by hand once (keep / junk) and measure precision and recall. Target: almost no
  real photos flagged; missed junk is acceptable because the inbox catches it.
- **P-I3 outing parameters** — run 2 h / 5 km over the batch and check the groups
  against what Steve considers one outing (the Whitewater Center trip is the test case).
- **P-I4 footprint on prod** — peak memory and wall time for a 450-photo run inside the
  limited container; sets the LXC size and memory limit.
- **P-I5 embedded keywords** — do Lightroom keywords exist inside the B2 objects, for
  JPG and for HEIC?
- **P-I6 capture time on Google Photos downloads** — confirm EXIF `DateTimeOriginal`
  and GPS survive the zip download, and how many files have neither.
- **P-I7 near-duplicate method** — hash distance + time window that stacks bursts
  without stacking distinct shots of the same scene.
- **P-I8 selection yield** — on the batch: how many photos have a recognised face, how
  many more the outing rule adds, and how many keepers end up in Not selected.

All eight can run on dev against the real batch without touching prod.

### 15.15 Build order (slices)
1. **Visibility + cull** — migration, shared predicate, leak test, Cull button, bulk
   cull, Culled view. Useful on its own and ships first.
2. **Faces to prod** — LXC resize (prerequisite), one-time detection pass on prod run
   by ops in daytime after a snapshot, Review faces enabled on prod, dev-refresh
   runbook simplified.
3. **Ingest core** — discover, fetch, derivatives, EXIF, faces, match; photos arrive as
   `pending`; minimal Inbox (flat grid, publish / cull).
4. **Outings + selection** — grouping, triage classes, Inbox / Not selected tabs,
   rescue, event naming.
5. **Junk tab** — classifier, Likely junk tab, confirm-all.
6. **Stacks** — near-duplicate grouping and pick-from-stack UI.
7. **Auto-tag** — strong-band tagging, people chips in the inbox, audit filter.
8. **Automation** — ingest container, timer, alerting, dead-man check, badge.
   Until this slice, runs are started by hand.

Slices 3–7 are developed on dev against a prod snapshot and a dev copy of the batch;
dev remains a place to *build* ingest, not to run it for real.

**Slice 1 — ✅ BUILT AND DEPLOYED TO PROD (2026-11-13, `b4b5b9b`).** Steve tried it on dev
first; ops ran the leak check on prod after the deploy and it passed. Migration `a3b4c5d6e7f8`
(`photo.visibility` default `published`, `culled_from`, `culled_at`, `culled_by`; purely
additive, every existing row stays published). The rule lives in `queries.visible()` /
`queries.can_see()`: applied unconditionally in `_apply` (gallery, ids, all facet
counts), in `/photos/meta`, the people/event/place counts, person face thumbnails, and
every image route (hidden → 404 for non-admins; served to admins with
`Cache-Control: private, no-store`). Admins browsing normally see what the family sees.
`POST /api/admin/photos/cull|restore` + `GET /api/admin/culled`, admin-only, logged and
undoable (`photo_visibility` inverse restores each photo's exact prior state). UI: Cull
in the admin selection bar and the lightbox toolbar; Manage ▾ → Culled photos.

*Verified:* `backend/tests/check_visibility.py` runs the real app on a throwaway DB
copy, culls a slide, a scan, a digital photo, a person's representative photo and a
scan with a back, then walks the API as a viewer — listings, filtered ids, exact
people/event/place count deltas, detail, every image URL form, and a sweep of all
parameterless GETs — and checks cull → undo → restore → undo round-trips to identical
state. All pass. Also smoke-tested against the live dev server.

*Not done in slice 1, by design:* `magazine.slide_count` is a stored number and does
not drop when a slide is culled; admin tools (rotation sweep, face review) still list
culled photos; culled photos are not yet excluded from the face match index (slice 2,
when the index moves to prod). The Rolls-view lightbox has no Cull button yet. The UI
has been built and the API exercised, but **not yet clicked through in a browser**.

**Slice 2 — built, pushed (`db5cbc7`), with ops (2026-11-13).** `Dockerfile` has an
`ingest` stage on top of `api`; compose pins `api` to its stage and adds a profiled,
limited `ingest` service. 788 MB built without BuildKit; `detect_faces` measured at
~2 s/photo under the limits (so the one-time prod pass is 3–4 h, not "about an hour").
`queries.not_culled()` keeps culled photos out of matching, clustering and every admin
review tool, while leaving pending photos in. Runbook: `infra/DEPLOY.md`.

**Slice 3 — ✅ LIVE ON PROD (2026-11-13, `d133297`, `OPS-2026-11-13-13`).** `app/ingest.py` + migration
`b4c5d6e7f8a9`; `GET /api/admin/inbox`, `inbox/summary`, `POST photos/publish`; Inbox
screen (grouped by day until outings land in slice 4) and a count on the Manage menu.
EXIF orientation is recorded as the existing `photo.rotation` override rather than
baked into derivatives, so prewarm and serving agree. Dev test, first 60 candidates:
59 staged, 1 error (the known truncated 2004 master), 144 s including detection and
matching. Lesson kept in the code: the first run reported "ok, 1 new, 59 errors"
because the HEIC decoder was not registered — a batch where more than a quarter of
files fail now fails the run. Not yet done: reconcile of deleted/moved/replaced
objects (decisions 16, 17, 20) — scheduled with slice 4.

*First real ingest on prod (by hand, ops):* dry run 451 candidates in 26 s (109,142
objects listed); 20-photo run then the remaining 431 — both `ok`, 450 staged, 1 error
(the truncated 2004 master, which stays a candidate every night until Steve replaces
it). Full run 17 min wall: detection 431 photos / 1,142 faces in 9.6 min at 0.75 ph/s;
pending suggestions 591 → 926. Write probe 33/33, 0 lock errors, leak check passed with
a real inbox. Steve published 77 from the Inbox *while the run was going* and it worked
cleanly (373 pending + 77 published = 450). New derivatives 454 MB; library mount 58 %.
Peak memory not captured (ops will read `MemoryPeak` in slice 8). Follow-up from ops,
done in `app/ort_threads.py`: onnxruntime sessions get explicit thread counts (2 intra,
1 inter) so they neither pin to CPUs outside the LXC cpuset nor size for the host.

**Slice 4 — ✅ LIVE ON PROD (2026-11-14, `0cf7e86`, `OPS-2026-11-14-01`).** On prod: 80 outings / 26 singletons as on dev; triage 161 selected · 179 related · 110 unselected; reconcile report all zeros over 5,129 B2 photos; no affinity warnings after the thread fix; the untracked compose override is retired (`e6cd9cc`). Migration `c5d6e7f8a9b0`: table
`outing`; `photo.taken_at`, `triage`, `outing_id`, `file_size`, `master_missing`.

- **Outings + triage: `app/outings.py`** (runs at the end of every ingest; no ML, so it
  also runs in the `api` image). 2 h / 5 km as probed; the distance test is against the
  last GPS fix in the outing, so a photo without GPS does not hide a move. On the real
  batch it reproduces P-I3 exactly: 80 outings, 26 singletons, the Whitewater Center
  visit as one outing of 95. Outing ids are stable across runs, so a typed event name
  survives late arrivals. Only *pending* photos are re-triaged; a published or culled
  photo keeps the class it had.
- **Refinements to §15.5/§15.6 made while building:**
  - A fifth class, **`rescued`** — an admin moving a photo from Not selected to the
    Inbox. The pipeline never assigns or changes it, and it anchors its outing the way
    a selected photo does (outing-mates become `related`).
  - `outing.event_id` as well as the typed `event_name`. The event row is created only
    when a photo from the outing is first published (a typo fixed before publishing
    leaves nothing behind); after that the id is followed, so renaming or merging the
    event in Manage events carries over to photos that join the outing later.
  - `photo.master_missing` — see reconcile below.
  - A pending photo with no class yet (ingested before this slice, or before
    `app.outings` has run) shows in the Inbox tab, grouped by day: nothing pending is
    ever out of sight.
- **Inbox screen:** tabs **Inbox** (selected + related + rescued) and **Not selected**,
  each with a count; groups are outings with time range, place, "N already published"
  and, in Not selected, "has faces". Event field per outing (autocomplete over existing
  events; embedded keywords appear as one-click chips, ★ when they match an existing
  event). Per outing: Mark all · Publish · Cull · Rescue. The menu badge counts the
  Inbox tab only.
- **API:** `GET /api/admin/inbox?tab=inbox|unselected` (grouped), `POST
  /api/admin/photos/rescue`, `PUT /api/admin/outings/{id}/event`; publish tags photos
  from a named outing with its event. All logged and undoable, including the event
  tags a publish added.
- **Reconcile: `app/reconcile.py`** (decisions 16, 17, 20), driven by the same bucket
  listing as discovery.
  - *Moved/renamed:* the old key is gone and exactly one new key has the same ETag —
    or, for the ~100 multipart uploads whose ETag is not a content hash, the same size
    and the same file name or folder. Unique in both directions or it is not a match.
    The row is re-pointed before new keys are staged, and its cached derivatives are
    renamed, not re-fetched. Verified on the bucket: 109,038 of 109,142 ETags are plain
    MD5s and the two byte-identical 2004 files share one. (Decision 20 said "size +
    capture time"; capture time would need a download of every candidate, and size +
    name/folder is as discriminating for a Lightroom move or rename.)
  - *Deleted:* culled with `culled_by = ingest:deleted-from-b2`, restorable. The cull
    fires only when `master_missing` turns true, so a photo an admin restores is not
    culled again the next night.
    If the master later comes back (a mistaken delete, fixed in Lightroom) a photo
    the ingest culled returns to where it was by itself; one an admin culled stays
    culled. (Steve, 2026-11-13.)
  - *Missing from B2 tab:* the Inbox screen gains a third tab, shown only when the
    last run found missing masters, listing those photos and their current state in
    either mode — so the report is visible to Steve, not just in the run log.
  - *Replaced:* derivatives rebuilt from one GET, tags kept, faces re-detected.
  - *Guards:* more than 25 vanished (or 200 replaced) in one run → nothing is culled
    (or refreshed), the rest of the run completes, and the run ends `failed` so the
    alert fires.
  - **`INGEST_RECONCILE=report` by default:** the run prints and records what it
    *would* do and holds moved keys back from staging. Switch to `apply` in prod's
    `.env` after reading a few nights' reports. On dev's 4,967 B2 photos today's
    listing plans nothing: no key missing, no ETag changed.
- *Verified:* `backend/tests/check_inbox.py` (throwaway DB copy, temp library, fake
  listing): triage invariants, stable ids, tab coverage, viewer lock-out, rescue and
  its undo, event naming through typo/rename/clear/undo, and every reconcile case
  including the ambiguous match, the restore-then-rerun case and the guard.
  `check_write_contention` now includes `app.outings`.
- *Not done:* the junk class (slice 5) — until then junk-looking photos sit in
  whichever tab their faces put them. People chips are still read-only names (slice 7).

**Slice 5 — ✅ LIVE ON PROD (2026-11-14, `d90bcd5`, `OPS-2026-11-14-03`).** On prod: 450 scored in 62 s, 25 over the threshold, 14 in Likely junk (same as dev), peak 519 MiB, 0 lock errors. Migration `d6e7f8a9b0c1`
(`photo.junk_score`).

- **`app/junk.py`**: CLIP ViT-B/32 zero-shot, same prompts and preprocessing as P-I2,
  run on the display derivative; score = share of probability on the junk prompts.
  Runs in `app.ingest` after matching, before outings; one short write per photo.
- **Only the vision model ships** (`<models>/clip/vision_model.onnx`, 352 MB, sha256
  `fd6e1402…7d40`, mounted read-only with the face models). The text embeddings of the
  39 prompts are precomputed into `backend/app/junk_prompts.npz` (76 KB, in git) by
  `backend/tools/build_junk_prompts.py`, so no tokenizer, text model or new Python
  package is needed anywhere. If the model file is absent the step warns and skips —
  nothing is classed as junk and the run stays `ok`.
- **Triage** gains `junk`: score ≥ 0.5 **and no face of any kind**, checked after
  `selected`. A junk photo does not anchor its outing. Only pending photos are classed.
- **Likely junk tab** between Inbox and Not selected: score under each photo, **Cull
  all** (the "confirm" of §15.8), Rescue per photo or group. Nothing is culled until an
  admin presses the button. A rescued junk photo becomes `rescued` like any other.
- On the dev batch: 25 of 450 score ≥ 0.5; 11 of those have a face and stay where
  they were; **14 land in Likely junk** (the probe's 20 minus photos already published
  or culled on dev, which keep their class). 68 s for 450 photos on dev natively.
  With the face models loaded in the same process inside the ingest image: 781 MB
  after loading both and scoring one photo — well inside the 2.6 GB limit, though the
  full-run peak is still to be measured on prod.
- *Verified:* `check_inbox` (tab = class, no faced or under-threshold photo is junk,
  pipeline never culls, rescue + undo), `check_write_contention` with `app.junk`,
  `check_api_image` in the api image.
- *Not measured:* recall. The first batch was pre-cleaned; whether real junk gets
  caught will show on Steve's next unfiltered import.

**Slice 6 — ✅ LIVE ON PROD (2026-11-14, `ec419c3`, `OPS-2026-11-14-05`).** On prod: 450 measured in 32 s, 116 pending photos in 49 stacks (largest 6), peak 79 MiB, 0 lock errors; `check_inbox` passes on prod's data. Migration `e7f8a9b0c1d2`
(`photo.phash`, `sharpness`, `stack_id`).

- **`app/stacks.py`** (after `app.outings` in every ingest; no ML, runs in the `api`
  image too): difference hash + Laplacian sharpness from the display derivative, then
  a stack = a run of *pending* photos in one outing, each within **30 s and 12 of 64
  bits** of the one before. Stack id = its lowest photo id; singletons get none.
- **Thresholds set by eye** on a contact sheet of the 118 closest pairs in the batch:
  every pair at ≤ 10 bits was a retake of the same frame, 11–12 still were, and at
  14–16 different poses and subjects appear. P-I7 proposed 10; 12 is used. Dev batch:
  44 stacks over 102 of 342 pending photos, largest 5.
- **Nothing is culled by stacking or by publishing** (decision 8). In the inbox a stack
  is one cell showing its sharpest photo with "▸ N similar". Clicking the cell marks
  the whole stack; the chip opens it to mark photos one by one. "★ keep only this" on
  the sharpest, and "Keep best of stacks (cull N)" on the outing header, are the
  one-click picks — both are ordinary, undoable culls.
- The "fewest closed eyes" part of §15.4 step 5 is not built: sharpness alone picks
  the suggestion. A stack whose members have been culled down to one stops showing as
  a stack at once in the UI and loses its id at the next run.
- *Verified:* `check_inbox` (stacking changes no visibility, no stack of one, never
  across outings, neighbour limits, idempotent, cull + undo), `check_write_contention`
  with `app.stacks`, `check_api_image`, and headless screenshots of a collapsed and an
  opened stack.

**Slice 7 — ✅ LIVE ON PROD (2026-11-14, `932340a`, `OPS-2026-11-14-06`).** On prod: Arya marked as a pet first; 176 auto tags across 10 people, 2 pet matches skipped, 3 left for review. No migration.

- **`app/autotag.py`**, in `app.ingest` right after `match_faces`: a *pending*
  suggestion with score ≥ 0.65 becomes a `photo_person` row with
  **`source='auto-face'`** and the face's box; the suggestion is marked `accepted` with
  `decided_by='auto-face'`, so it is never re-offered and its score stays on record.
- **Scope, narrower than §15.10's wording and deliberately so:** only photos that came
  through ingest and are **still pending**. A photo the family can already see is never
  auto-tagged; its strong matches stay suggestions. So every auto tag is shown to an
  admin in the inbox (name in bold) before it can be published. The ~190 strong pending
  suggestions on older, already-published photos are untouched.
- **Never pets:** a person with `notes == 'pet'` is skipped. **Arya was not marked** —
  the four older pets were, from the August import. Manage people gains a
  **mark pet / unmark pet** action and a "pet" badge (`is_pet` on `PATCH
  /api/admin/people/{id}` and in `/api/people`). The dry run prints per-person counts
  so an unmarked pet is visible before anything is written. Arya is marked on dev;
  **on prod she must be marked before the first `app.autotag` run.**
- **Auto tags are not references:** `match_faces` excludes `auto-face` rows when
  building each person's model. Confirming one makes it `human-confirmed`, and a reference.
- **Audit:** Review faces → Check accepted → **auto-tagged only**, with ✓ Confirm and
  the existing ✕ Remove tag. Removing an auto tag marks its suggestion `rejected`, so
  the guess is neither offered nor applied again. Both are undoable.
- **Inbox:** tagged names in bold, suggestions as "Name?".
- One tag per (photo, person): a second strong face of the same person in one photo is
  left for a human.
- Dev batch: 156 strong pending suggestions on pending photos → **149 tagged** across
  10 people, 4 pet (Arya) skipped, 3 left for review.
- *Observation, not acted on:* 90 of the 149 are on faces under 0.3 % of the frame and
  27 under 0.1 % (distant group shots). In the review history at score ≥ 0.65, humans
  rejected 1 of 7 at under 0.1 %, 3 of 77 between 0.1 % and 0.3 %, and 14 of 645 above
  — small samples that include pets. No size floor was added; the audit sorts smallest
  first, which is where to look.
- *Not built:* removing a chip directly in the inbox (§15.8). Wrong auto tags are
  removed in the audit or the lightbox.
- *Verified:* `check_inbox` (source, scope, pets, thresholds, references unchanged,
  idempotent, confirm / remove / undo, no existing tag changed),
  `check_write_contention` with `app.autotag`, `check_visibility`, `check_api_image`.

**Slice 8 — ✅ LIVE ON PROD (2026-11-15 UTC, `e852989`, `OPS-2026-11-15-01`).** Timer enabled (first unattended run 2026-11-15 07:30 MST); manual ingest run `ok` in 32 s, container peak 756 MiB; both status topics publishing; a forced failure produced exactly one Telegram. Ops' half is live
(`OPS-2026-11-14-10`): Mosquitto on LXC 206, login in `/etc/photo-album/mqtt.env` on
209, HA package with the failed + dead-man alerts, tested end to end. DEV's half:
`infra/photo-ingest.service` + `.timer` (07:30 America/Denver, `Persistent=false`,
snapshot first, 4 h cap), `infra/job-status.sh ingest|backup` as `ExecStopPost=` on the
ingest and backup units, snapshot `KEEP` 14 → 28 in both. Beyond §15.12: a second topic
`photo-album/backup/status` (the backup job was silent on success until now) and a
`result` field carrying `$SERVICE_RESULT`. Payload logic tested on dev with stand-in
inputs; no real publish and no run under systemd until ops installs it.

### 15.16 Acceptance
- A photo synced to B2 appears in the prod inbox by the next morning with no human step.
- A signed-in viewer can reach no pending or culled photo by any route or image URL.
- The Whitewater Center photos arrive as one outing, face-less shots included, and
  publish with one click and one event name.
- A package-label photo lands in Likely junk; culling it survives later ingests.
- A culled published photo disappears for the family immediately and restores intact.
- Auto-tagged names are listable and reversible as a set.
- A failed or missed nightly run produces a Telegram alert.
- The website stays responsive while ingest runs.

### 15.17 Probe results (dev, 2026-11-13, on the real batch)
Batch: every `.jpg/.jpeg/.heic` under `Photo Album/` uploaded since 2026-07-27, outside
the scan/slide trees — **451 objects, 450 usable** (324 HEIC, 126 JPEG; mostly iPhone 15
Pro and two Pixels, 6 Sony). Working copies in `/mnt/photos/ingest-probe/` (not backed
up, disposable). Nothing was written to any database.

- **P-I1 auto-tag threshold — "well under 1%" is not reachable.** Re-scoring the 1,998
  decided suggestions with each face held out of its own reference set: score ≥ 0.65,
  pets excluded → **1.0% wrong, covers 44%** of accepted matches; ≥ 0.70 → 0.9% / 31%;
  ≥ 0.60 → 1.3% / 58%. Requiring a margin over the runner-up person does not help.
  **Proposed: 0.65, never pets — needs Steve's OK on a ~1-in-100 error rate.**
- **P-I2 junk classifier — usable only as a pre-sort.** CLIP ViT-B/32 (ONNX, 84 s for
  450 photos, 670 MB) zero-shot, 21 "keep" vs 18 "junk" prompts. At score ≥ 0.5 it
  flagged 20 photos: a serial-number plate, a product in hand, hotel rooms, a pool
  skimmer — and a dog asleep in a cardboard box, three times. Before the any-face
  exemption it also flagged conference panels and a child's costume. This batch was
  pre-cleaned and has little true junk, so **recall is unmeasured**; needs a hand-labelled
  set. Ship the tab, never auto-cull, exempt any photo with a face.
- **P-I3 outings — 2 h / 5 km works.** 80 outings (26 singletons). The US National
  Whitewater Center visit is **one outing: 95 photos, 2026-07-30 10:52–12:21, 9 with a
  recognised face, 86 pulled in as related** — the motivating case, handled.
- **P-I4 footprint.** Fetch + decode + detect peaked at **1.53 GB** (full-size HEIC
  decode, more than double the 650 MB measured on the old library), ~1–2 s per photo
  on 4 cores including download; the classifier adds ~0.5 GB if loaded in the same
  process → **~2.0 GB peak, 2.6 GB limit**. Batch download: 1.5 GB.
- **P-I5 embedded keywords — none.** 440 of 450 files carry XMP, **0 carry keywords**,
  and there are no `.xmp` sidecars in the bucket. Decision 11's "also read embedded
  keywords" has nothing to read today; events come from outing naming. Keep the reader
  cheap and dormant, or drop it.
- **P-I6 capture time — good.** 439/450 have `DateTimeOriginal`, 427 have GPS, and the
  folder date agreed with EXIF on every dated photo. The 11 without a date are saved or
  received images (collages, `1995.jpg`), all in one import folder: they fall back to
  the **import** date and form one no-GPS group.
- **P-I7 near-duplicates.** Difference-hash ≤ 10 bits within 30 s: 51 stacks covering
  116 photos (max 5). Counts only — the stacks have not been checked by eye; tune in
  slice 6.
- **P-I8 yield.** 158 selected · 177 related · 20 likely junk · 95 not selected.
  1,186 faces detected, 345 matched to 15 known people, 841 unknown. Not selected is
  **not** mostly junk: it holds two group dinners full of unrecognised faces, a child
  with a fish, the dog, sunsets and aerial shots. The "has faces" flag and outing
  rescue in that tab are doing real work, and dog-only photos never trigger selection.
- **Also found:** `Photo Album/2004/2004-12/2004-12-12/2004-12-12-006.JPG` is in the
  bucket and truncated — the corrupt file removed in August is back under a new path.
  Ingest must record an undecodable master in the run report and skip it, not fail.
  Ops confirmed (2026-11-13) the original `Photo Album/2004/December/…` key was never
  deleted either — two byte-identical truncated copies exist. A known-bad key counts
  under `errors` with run `state: ok`; only a run-level fault is `failed`, or the
  alert would fire every night.
- **Cutover filter verified on prod by ops:** 3,912 candidates since 2026-07-27, of
  which 3,461 are `FastFoto/` + `PreProcess_Slides/` re-uploads; after the tree
  exclusions exactly the same 451 remain. The exclusions are a hard filter.

### 15.18 Open questions — resolved (Steve, 2026-11-13)
1. **Auto-tagging at score ≥ 0.65, never pets — accepted** (~1 wrong in 100).
2. **The embedded-keyword reader stays.** Steve has not keyworded the new photos in
   Lightroom, so P-I5's "none" proves nothing about them. A follow-up sample of 25
   older masters that carry event keywords in the catalog found **3 with IPTC keyword
   records in the file** (all in `2004/December`) and none with XMP `dc:subject` — so
   some files do carry keywords, most do not. Read IPTC as well as XMP.

---

## 16. Phase 5 design — Phone experience (2026-12-26)

> **Status: BUILT on dev 2026-12-26 (branch `phone-experience`), Steve's phone pass done
> the same day; not yet deployed — see §16.15 for what was built and where it differs
> from the design below.** Design approved by Steve 2026-12-26. Mockups of the five
> screens: `.superpowers/brainstorm/222798-1798314099/content/phone-flow.html`
> (local to dev, not in git).

### 16.1 Why
The app was designed for a desk. Most of the family opens it on a phone — Steve's
daughter and mother never use a computer for it — and on a phone today they get the
desktop layout squeezed: a side filter rail, a date slider and a map band above the
photos, and a viewer driven by keyboard and mouse. There is no phone layout anywhere
in the frontend.

**What a phone visitor is there to do (Steve, 2026-12-26):** see the latest photos,
and everything added since the last visit. Filtering is mostly Steve's own use: people
first, then year or year range. Download and share are the important actions on a
photo.

### 16.2 Goals, non-goals, anti-goals
**Goals**
- Opening the site on a phone shows photos immediately, newest first, in a grid that
  scrolls like a phone photo app.
- A visitor can see what was added since their last visit in one tap.
- Filters are quick to add and then leave the screen; the photos get the space.
- A photo opens full screen, swipes to the next, and can be shared or saved to the
  phone in one tap. Details sit behind an "i".

**Non-goals (first version)**
- Any editing or admin on the phone: tagging, places, events, captions, rotation,
  cull, Inbox, Review faces. Steve uses the desktop app for those.
- The map. It is secondary; it comes in a later slice if wanted (§16.11).
- The Slide / Scanned / Digital view tabs and the Rolls view with index cards.
- A tablet layout. Tablets keep the desktop app.
- An installable app, offline use, notifications.

**Anti-goals — it has failed if any of these happen**
- The desktop app changes in look or behaviour.
- A pending or culled photo becomes reachable by a viewer through anything added here.
- A phone downloads the admin code or the map library just to browse.

### 16.3 Decisions (Steve, 2026-12-26)
| # | Decision |
|---|---|
| 1 | The phone experience is its own interface. It does not replace or reshape the desktop one. |
| 2 | Admin stays on desktop. |
| 3 | Grid of thumbnails, tap to open (not a one-photo-per-row feed). |
| 4 | Default order is newest first. The visitor can flip to oldest first, e.g. to walk an event or a date range in order. |
| 5 | Oldest first is the order desktop uses today (§12.5), so a slide roll reads in Wendel's card order. Newest first is its exact reverse. |
| 6 | Photos with no date stay at the end in both directions. |
| 7 | "New since your last visit" means everything published since then, whatever its date — a newly released old scan counts. |
| 8 | On a photo: share and download matter most. Editing place / people / event on the phone is wanted only if it causes no UI trouble; it is left out of the first version. |
| 9 | Filters: people first, by name; no face pictures needed. Then dates. |
| 10 | Dates filter by year; a range is a first and a last year. |
| 11 | Built as a separate phone interface inside the same app and address (§16.4, approach A). |

### 16.4 Approaches considered
- **A. Separate phone interface inside the same app — chosen.** Same address, same
  Cloudflare login. At load the app looks at the device and mounts either the new
  phone interface or today's desktop app. They share `api.js` and nothing else. Each is
  a separate lazy-loaded bundle.
- **B. Make the existing components responsive.** Rejected: `App.jsx` and its
  components carry all the admin state, so reshaping them risks the tool Steve uses
  daily, and it pulls toward one compromised layout — against decision 1.
- **C. A second site on its own hostname.** Rejected: a new Cloudflare hostname and
  Access policy, a second build and deploy, and the family would need to know which
  link to use. A gives the same separation without any of it.

### 16.5 The screens
Flow agreed from the mockups. Layout and behaviour are fixed here; colour, type and
spacing are the builder's, within the app's existing light/dark themes.

**1. Grid (opening screen)**
- One slim top bar: title and photo count on the left; a sort toggle ("Newest" /
  "Oldest") and a **Filter** button on the right; a small menu (⋯) holding "Desktop
  version" and "Sign out".
- Three square thumbnails across, 2 px gaps, edge to edge. Headings between groups
  follow how precisely the photo is dated *(DEV's call)*: a day- or month-dated photo
  sits under its month ("November 2026"); a year- or season-dated one under its year
  ("1985"); a decade-dated one — all 1,125 scans today — under its decade ("1980s"),
  never "January 1980". A slide roll stays together under its roll's start month, as
  it sorts (§12.5). Undated photos come last under "Undated". `PhotoOut` gains
  `sort_date` and `date_precision` for this.
- Infinite scroll. Closing a photo returns to the same scroll position.
- When there are new photos, a single line under the top bar: "23 new since your last
  visit · Show". Tapping it filters the grid to those photos; it then reads
  "Showing 23 new · Show all".
- Empty result: a plain message and a "Clear filters" button.

**2. Filter sheet** — slides up from the bottom over a dimmed grid; drag down or tap
outside to close. Three tabs:
- **People:** a search box and a list of names with live counts, most photos first.
  Tap to select; several may be selected and combine exactly as on desktop: **any of**
  the selected people (`queries._apply`), while people, dates, events and places
  narrow each other. No server change. Names with no photos under the current filters
  are greyed out. No face pictures, no family grouping. *(DEV's call — an "all of
  them" mode would be new server work and is not in this version.)*
- **Dates:** year chips, newest decade first, each decade a labelled row. One tap picks
  a year; a second tap on another year makes a range between them; tapping a selected
  end clears it. Years before 1990 are offered as decade chips (the range still applies
  by year underneath). Bounds come from `/api/photos/meta`.
  Matching is desktop's overlap rule (§3.8): a photo appears if its date range touches
  the chosen years. So picking 1995 includes every scan dated only "1990s", and a
  slide filtered in by its own date may sit under its roll's earlier month heading.
  **Confirmed by Steve — §16.14.**
- **More:** Events and Places as two name lists with live counts, same behaviour as
  People.
- A fixed button at the bottom: "Show N photos", with N live. It closes the sheet.
  Selections apply as they are made, so closing the sheet any other way keeps them.

**3. Grid with filters applied** — the sheet is gone. Under the top bar is one line of
chips, one per filter ("Kate ✕", "2015–2018 ✕") plus "Clear"; it scrolls sideways if
long. The Filter button shows the number of active filters. The top bar count is the
result count.

**4. Photo viewer** — black, full screen, the 2560 px display derivative.
- Swipe left/right for next/previous (loading further pages as needed); pinch and
  double-tap to zoom, drag to pan when zoomed; swipe down or the back arrow to close.
- Top: back arrow, "2 of 412", an **i** button. Bottom: one **Share / Save** button.
  A single tap on the photo hides and shows these controls.
- The phone's own back button/gesture closes the viewer (and the filter or info sheet
  if one is open) rather than leaving the site.

**5. Info sheet ("i")** — slides up over the lower part of the photo. Read-only:
date (as desktop words it, honouring precision), people, place, events, caption;
for slides, Wendel's notes and "Mag N · Slide M"; for scans with a back, a "Show back"
button that swaps the image. Tapping a person, place or event closes the viewer and
applies that as the only filter.

### 16.6 Share and save
- **One button.** Where the browser can share files (`navigator.canShare({files})`),
  the button opens the phone's share sheet with the image file itself — never a link,
  since the site is behind the family login. On an iPhone that sheet contains "Save
  Image", which is how a photo reaches the camera roll; a plain download link would put
  it in Files. Where file sharing is not available, the button is a normal download
  link.
- **What is shared:** the display derivative (≤ 2560 px JPEG) for every origin — the
  bytes already on screen. File name follows the desktop download rule
  (`Lightbox.jsx` `buildDownloadName`); move that function somewhere both interfaces
  import it rather than copying it.
- **Browser rule to respect:** the share call must happen directly in the tap. Fetch
  the image as a blob when the photo is shown (it is already in the browser cache), so
  the tap does no waiting first.
- Log both as a `download` usage event, as desktop does, so the existing admin usage
  panel counts phone shares without being edited *(DEV's call)*.
- **Can only be tested on prod.** Browsers allow the share sheet on https only, and dev
  is plain http. On dev, verify the fallback and the blob preparation; the share sheet
  itself is checked by Steve on his own phone after deploy.

### 16.7 "New since your last visit"
- **A publish date per photo.** New column `photo.published_at`. Set to now whenever a
  photo goes from `pending` to `published` (Inbox publish, `admin.py`), and on insert
  by any importer that creates a photo already published (`import_photos`). Restoring a
  culled photo does not change it. The migration backfills existing rows with
  `imported_at` (slides have none and stay null — never "new").
- **A visit record per user.** New columns `user.visit_at` and `user.prev_visit_at`.
  The phone calls `POST /api/visit` on page load, and again when the tab comes back
  to the foreground more than 4 hours after the last call — phone browsers keep a tab
  alive for days without reloading. On such a return the phone starts fresh: viewer and
  sheets closed, filters cleared, grid reloaded from the top *(DEV's call)*. The rule:
  - no `visit_at` yet → set `visit_at = now`; nothing is new (first-time visitors see
    no line);
  - `visit_at` more than 4 hours old → `prev_visit_at = visit_at`, `visit_at = now`;
  - otherwise unchanged (still the same visit).
  It returns `new_since = prev_visit_at` and the count of visible photos with
  `published_at > new_since`.
- "New" is therefore measured from the **start** of the previous visit. A photo
  published while she was last browsing may show as new again; that is preferred to
  missing one.
- The "Show" tap adds `published_after=new_since` to the photo query; it combines with
  the other filters and the counts follow it.
- Desktop does not call `/api/visit` and shows no "new" line. *(Builder's call when the
  desktop work is next touched; not part of this.)*
- This is a write on a browse path. It is one short single-row update at most once per
  page load, on its own session, never from an image route (§10.16).

### 16.8 Server changes
One additive migration (down_revision `e7f8a9b0c1d2`): `photo.published_at` (indexed),
`user.visit_at`, `user.prev_visit_at`, with the backfill above.

- `GET /api/photos` and `/api/photos/ids`: new `sort=asc|desc` (default `asc`, today's
  behaviour, so desktop is untouched) and `published_after=<datetime>`.
  `desc` reverses every key of the §12.5 ordering **except** the null-date flag, which
  stays last. Facet counts honour `published_after` like any other filter.
- `POST /api/visit` as in §16.7.
- `PhotoOut` gains `sort_date` and `date_precision` (additive).
- Everything stays behind `queries.visible()`. `tests/check_visibility.py` is extended
  to walk the new parameters and `/api/visit` (its count must not include hidden
  photos) and must pass.

### 16.9 Frontend structure
- `frontend/src/phone/` holds the whole phone interface (`PhoneApp.jsx`, grid, filter
  sheet, viewer, info sheet, `phone.css`). It imports `api.js` and the shared
  download-name helper, and nothing from `components/`.
- `main.jsx` chooses once at load and lazy-imports the chosen side, so a phone never
  downloads the desktop/admin bundle or MapLibre, and vice versa. `App.jsx` and
  `components/` are not edited except for the entry change and the helper move.
- **Which device is a phone:** a touch-first device whose shorter screen side is under
  about 500 CSS px (so a phone held sideways is still a phone, and tablets are not).
  A stored choice overrides it: "Desktop version" in the phone menu sets it, and the
  desktop header then shows a "Phone version" link to go back. The exact test is the
  builder's.
- No router is added. The viewer and sheets push browser history entries so the back
  button closes them. Filters and sort live in memory for the visit; the sort choice
  is remembered on the device.
- No new runtime dependency unless hand-written pinch-zoom proves unreliable on iOS
  Safari; if one is added, say so in the build log.
- Thumbnails are 400 px on the long edge (`THUMB_MAX`), enough for three across at
  phone densities; no new derivative size.
- Theme follows the user's existing setting (light / dark / system).

### 16.10 Constraints
- iOS Safari and Android Chrome, current versions. Tap targets at least 44 px. Honour
  the phone's safe areas (notch, home bar) and reduced-motion setting.
- Scrolling stays smooth after a few thousand photos have loaded; if plain lazy images
  are not enough the builder adds windowing.
- Dev is missing image files for roughly half the photos added on prod since
  2026-11-14 (rows came with the snapshot, files did not). The grid must show a quiet
  placeholder for a missing image, as desktop does; it is also what a failed load on a
  weak connection looks like.

### 16.11 Build order (slices)
1. **Server:** migration, `sort`, `published_after`, `/api/visit`, visibility check
   extended.
2. **Phone shell + grid:** device choice in `main.jsx`, lazy split, top bar, grid with
   month headings, infinite scroll, sort toggle, menu.
3. **Viewer:** swipe, zoom, close gestures, history, info sheet.
4. **Share / save** and usage logging.
5. **Filter sheet + chips:** People, Dates, More.
6. **New since last visit** line.
7. **Polish and release:** real-phone pass by Steve on dev over the LAN
   (`http://10.0.1.121:5173/`), deploy request to ops, share sheet checked on prod;
   STATUS.md, CLAUDE.md and README updated.

Later, only if wanted: the map inside "More"; light editing in the info sheet
(decision 8); the "new" line on desktop.

### 16.12 Acceptance
- On a phone, the site opens to a newest-first grid with no desktop chrome; on a
  laptop it is exactly today's app.
- Flipping the sort on a single roll shows it in Wendel's card order.
- Selecting a person and a year range takes a handful of taps, and afterwards nothing
  but one chip line stands between the top bar and the photos.
- A photo published today shows under "new since your last visit" for someone who last
  visited yesterday, even if it was taken in 1975, and not for a first-time visitor.
- From an open photo, one tap brings up the phone's share sheet with the image, and
  "Save Image" puts it in the camera roll (checked on prod).
- The phone's back button closes a photo or a sheet instead of leaving the site.
- `check_visibility` passes; no pending or culled photo appears in the grid, the
  counts, or the "new" count.
- The phone bundle contains no admin components and no MapLibre.

### 16.13 Left to the builder
Visual design within the existing themes; gesture implementation; the exact phone
test; page size; whether windowing is needed; component breakdown inside
`src/phone/`; wording of empty and error states.

### 16.14 Year filter and decade-dated scans — resolved (Steve, 2026-12-26)
**Keep desktop's overlap rule.** Every scan is dated by decade only, so choosing "1995"
returns all 1990s scans alongside the photos actually dated 1995. That is accepted: a
scan "from the 1990s" may well be from 1995, and hiding it is the worse error. No
strict date-match mode is built.

### 16.15 Build log (2026-12-26)
Built in one day on branch `phone-experience` from plan
`docs/superpowers/plans/2026-12-26-phone-experience.md`: one builder and one reviewer
per slice, then a whole-branch review and a single fix round. Steve tried it on his
phone on dev the same day. **Not verified until deployed:** the real share sheet (it
needs https), and the "new since your last visit" line with real publishes.

**What exists**
- Migration `f8a9b0c1d2e3` (after `e7f8a9b0c1d2`): `photo.published_at` (indexed),
  `user.visit_at`, `user.prev_visit_at`. Backfill: `published_at = imported_at` for
  every photo that is not pending. Stamped from then on by the Inbox publish route and
  by `import_photos`. Downgrade and re-upgrade were run on a copy of the dev database
  with no row change.
- `GET /api/photos`: `sort=asc|desc` and `published_after`. `POST /api/visit`
  (`VISIT_GAP` = 4 hours) returns `{new_since, new_count}`. `PhotoOut` gained
  `sort_date` and `date_precision`.
- `frontend/src/main.jsx` picks the app at load (`shared/device.js`; the choice can be
  forced and is kept in `localStorage["ui"]`) and lazy-loads either `App.jsx` or
  `phone/PhoneApp.jsx`. `scripts/check-bundles.mjs` runs as part of `npm run build` and
  fails the build if the phone bundle pulls in a desktop component, MapLibre or
  `styles.css`, or the desktop bundle pulls in anything from `src/phone/`. It follows
  static imports only.
- Phone app: windowed grid (page size 120) with month headings and a sort flip kept in
  `localStorage["phoneSort"]`; viewer with swipe, pinch and an "i" sheet; Share / Save;
  filter sheet (people, years, events, places) with chips; the "new" line.
- Checks: `backend/tests/check_phone.py` (new), `check_visibility.py` extended for
  `sort`, `published_after` and `/api/visit`; Vitest for the phone's pure logic
  (`npm test`, 95 tests).

**Where the build differs from §16.1–§16.14**
- **`/api/photos/ids` did not get `sort`** (§16.8 says it would). The route returns an
  unordered set of ids, so a sort has nothing to act on. It did get `published_after`.
- **Several people in the filter mean any of them**, as on desktop. An early draft of
  §16 said "all of them".
- **Dates in the "i" sheet:** slides and scans show the date exactly as written
  (`date_raw`), which keeps "(approx)" and "(Thanksgiving)"; digital photos are worded
  from the stored date.
- **With "Show back" on, the button still shares the front.** Backs of scans cannot be
  shared from the phone (Steve, 2026-12-26: accepted).
- **`viewport-fit=cover` is set at runtime by the phone app**, not in `index.html`, so
  the desktop page is byte-identical to before.
- **`import_digital` does not stamp `published_at`.** It is retired for new photos
  (§15.13); a photo it inserted would never count as new.
- **Resume after four hours (§16.7):** the reset to a fresh start happens at once and
  the "new" line updates when the server answers. If that call fails while the phone is
  online, the page reloads itself, because an expired Cloudflare Access session can
  only be renewed by a full page load. Offline, nothing is reset and the next return
  tries again. "Try again" after a failed first page also reloads.
- **The four hours are counted from the last check-in, not from when the tab was
  hidden** (Steve, 2026-12-26: keep as is).
- **While "new only" is on, the line shows the number of photos in the grid**, so it
  cannot disagree with the title when another filter is also on.
- **Added beyond the design:** a search box on the filter sheet's More tab; a "Phone
  version" button on desktop, shown only on a phone-sized screen; a reload screen if
  the app's code fails to load (shared by desktop and phone).

**Known and left**
- Android Back with the ⋯ menu open leaves the site instead of closing the menu.
- A phone that wakes with no working connection yet may reload onto the browser's
  offline page.
- If an iOS version never finishes a share, further Share taps do nothing until the
  page is reloaded.
- For a moment after a fresh start, the previous visit's "N new" line can still be
  tapped and filters by the older time.
- `useBackClose` (the back-button layering) has no committed test; it was exercised by
  headless-browser scripts during the build.
