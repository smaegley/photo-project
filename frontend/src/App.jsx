import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import Header from "./components/Header";
import DateSlider from "./components/DateSlider";
import FilterRail from "./components/FilterRail";
import Gallery from "./components/Gallery";
import Lightbox from "./components/Lightbox";
// maplibre is heavy (~1MB) and only needed when the map opens — load it on demand.
const MapBand = lazy(() => import("./components/MapBand"));
import RollsView from "./components/RollsView";
import AdminBar from "./components/AdminBar";
import EventsAdmin from "./components/EventsAdmin";
import PeopleAdmin from "./components/PeopleAdmin";
import PlacesAdmin from "./components/PlacesAdmin";
import UnplacedAdmin from "./components/UnplacedAdmin";
import FaceQueueAdmin from "./components/FaceQueueAdmin";
import RotationSweep from "./components/RotationSweep";
import CulledAdmin from "./components/CulledAdmin";
import InboxAdmin from "./components/InboxAdmin";
import UsersAdmin from "./components/UsersAdmin";
import UsageAdmin from "./components/UsageAdmin";

// Fallback timeline bounds (frozen slide range) until /api/photos/meta resolves the
// live library extent, which grows as scans/digital arrive (SPEC §12.8).
export const YEAR_MIN = 1962;
export const YEAR_MAX = 1976;

const EMPTY = { people: [], events: [], places: [], bbox: null, magazineId: null };

// Views (SPEC §12.8, §13.10): All Photos (mixed gallery), Slide Photos (Rolls),
// Scanned Photos, Digital Photos. Each non-mixed view is a hard `origin` scope; the
// mechanic generalizes with no new state beyond this map.
const GALLERY_VIEWS = new Set(["gallery", "scans", "digital"]);  // full chrome; "rolls" is the exception
const VIEW_ORIGIN = { scans: "scan", digital: "digital" };

export default function App() {
  const [years, setYears] = useState([YEAR_MIN, YEAR_MAX]);
  const [bounds, setBounds] = useState({ min: YEAR_MIN, max: YEAR_MAX });
  const datesTouched = useRef(false);
  const [sel, setSel] = useState(EMPTY); // people/events/places/bbox selections
  const [view, setView] = useState("gallery");
  const isGalleryView = GALLERY_VIEWS.has(view);

  // reference data (loaded once)
  const [people, setPeople] = useState([]);
  const [allPeople, setAllPeople] = useState([]);  // incl. zero-photo people, for admin pickers
  const [events, setEvents] = useState([]);         // photos-only, for the filter rail
  const [allEvents, setAllEvents] = useState([]);   // incl. empty events, for admin
  const [places, setPlaces] = useState([]);         // mappable-only, for the map
  const [allPlaces, setAllPlaces] = useState([]);   // all places, for admin/assign
  const [magazines, setMagazines] = useState([]);
  // Roll-detail selection lifted out of RollsView so the header count can reflect it
  // (Slide Photos has no filters, so the count is grid=all-slides / detail=this roll).
  const [rollDetail, setRollDetail] = useState(null);

  // gallery result
  const [result, setResult] = useState({ total: 0, photos: [], people_counts: [], event_counts: [], place_counts: [] });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  const [lightboxIdx, setLightboxIdx] = useState(null);
  const [galleryScrollTo, setGalleryScrollTo] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapPinned, setMapPinned] = useState(false);

  // current viewer (SPEC §6.3, §10.5) — gates the editing UI
  const [me, setMe] = useState(null);
  const [devUsers, setDevUsers] = useState([]);
  const role = me?.role ?? "viewer";
  const canEdit = role === "admin" || role === "contributor";
  const isAdmin = role === "admin";

  // theme (per-user setting, SPEC §7): raw pref light|dark|system + resolved bool
  const [theme, setTheme] = useState("system");
  const [dark, setDark] = useState(false);

  // admin / bulk-editing (SPEC §3.5)
  const [admin, setAdmin] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [showPlaces, setShowPlaces] = useState(false);
  const [showUnplaced, setShowUnplaced] = useState(false);
  const [showFaces, setShowFaces] = useState(false);
  const [showRotation, setShowRotation] = useState(false);
  const [showCulled, setShowCulled] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  const [inboxCount, setInboxCount] = useState(0);
  // Badge for photos the nightly ingest staged (admins only; SPEC §15.8).
  const refreshInbox = useCallback(() => {
    if (isAdmin) api.inboxSummary().then((s) => setInboxCount(s.pending)).catch(() => {});
  }, [isAdmin]);
  useEffect(() => { refreshInbox(); }, [refreshInbox]);
  const [showUsers, setShowUsers] = useState(false);
  const [showUsage, setShowUsage] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [undoInfo, setUndoInfo] = useState({ available: false });

  // Light-table selection anchor + a fetch-sequence token: seqRef is bumped per
  // filter change so stale in-flight responses (loadMore/refresh) are dropped.
  const anchorRef = useRef(null);
  const seqRef = useRef(0);

  const filters = useMemo(() => {
    const full = years[0] === bounds.min && years[1] === bounds.max;
    return {
      ...sel,
      origin: VIEW_ORIGIN[view] ?? null,  // Scanned/Digital Photos = hard origin scope
      dateStart: full ? null : `${years[0]}-01-01`,
      dateEnd: full ? null : `${years[1]}-12-31`,
    };
  }, [sel, years, bounds, view]);

  const hasFilters =
    sel.people.length || sel.events.length || sel.places.length || sel.bbox || sel.magazineId ||
    years[0] !== bounds.min || years[1] !== bounds.max;

  const activeRoll = sel.magazineId ? magazines.find((m) => m.id === sel.magazineId) : null;

  // Header count (SPEC §12.8): All Photos / Scanned Photos = query total; Slide Photos
  // is slide-only and unfiltered, so show all slides in the grid, this roll in a detail.
  const totalSlides = magazines.reduce((sum, m) => sum + (m.slide_count || 0), 0);
  const headerCount = view === "rolls"
    ? (rollDetail ? rollDetail.slide_count : totalSlides)
    : result.total;
  const personName = useMemo(
    () => me?.person_id ? (people.find((p) => p.id === me.person_id)?.name ?? null) : null,
    [me, people]
  );

  // Map pins restricted to places represented in the current filtered result.
  // place_counts uses places-excluded facet logic so selected pins stay visible.
  const activePlaceIds = useMemo(
    () => new Set(result.place_counts.map((c) => c.key)),
    [result.place_counts]
  );
  const filteredPlaces = useMemo(
    () => places.filter((pl) => activePlaceIds.has(pl.id)),
    [places, activePlaceIds]
  );

  useEffect(() => {
    api.me().then((m) => {
      setMe(m);
      setTheme(m.theme || "system");
      if (m.is_dev) api.devUsers().then(setDevUsers).catch(() => {});
    }).catch(() => setMe({ role: "viewer", email: "", person_id: null, display_name: null, theme: "system", is_dev: false }));
    api.people().then(setPeople).catch(() => {});
    api.people(false).then(setAllPeople).catch(() => {});
    api.events().then(setEvents).catch(() => {});
    api.events(false).then(setAllEvents).catch(() => {});
    api.places(true).then(setPlaces).catch(() => {});
    api.places(false).then(setAllPlaces).catch(() => {});
    api.magazines().then(setMagazines).catch(() => {});
    // Dynamic timeline bounds (SPEC §12.8). If the user hasn't touched the slider,
    // widen it to the live extent so scans/digital years become reachable.
    api.photosMeta().then((mt) => {
      if (mt.year_min == null || mt.year_max == null) return;
      const b = { min: mt.year_min, max: mt.year_max };
      setBounds(b);
      if (!datesTouched.current) setYears([b.min, b.max]);
    }).catch(() => {});
  }, []);

  const changeYears = useCallback((y) => { datesTouched.current = true; setYears(y); }, []);

  // keep the undo button in sync when admin mode turns on (undo is admin-only)
  useEffect(() => {
    if (admin && isAdmin) api.undoPeek().then(setUndoInfo);
  }, [admin, isAdmin]);

  // apply theme to <html data-theme>; resolve "system" via the OS preference
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const d = theme === "system" ? mq.matches : theme === "dark";
      setDark(d);
      document.documentElement.dataset.theme = d ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next = dark ? "light" : "dark";
    setTheme(next);
    api.updateMe({ theme: next }).catch(() => {});
  }, [dark]);

  // usage beacon: log a "search" once filters settle (debounced; SPEC hybrid tracking)
  useEffect(() => {
    if (!hasFilters) return;
    const t = setTimeout(() => {
      const parts = [];
      if (sel.people.length) parts.push(`people:${sel.people.length}`);
      if (sel.events.length) parts.push(`events:${sel.events.length}`);
      if (sel.places.length) parts.push(`places:${sel.places.length}`);
      if (sel.bbox) parts.push("map");
      if (sel.magazineId) parts.push(`roll:${sel.magazineId}`);
      if (years[0] !== bounds.min || years[1] !== bounds.max) parts.push(`${years[0]}-${years[1]}`);
      api.logUsage("search", parts.join(" "));
    }, 1500);
    return () => clearTimeout(t);
  }, [filters, hasFilters]); // eslint-disable-line

  // refetch page 1 whenever filters change
  useEffect(() => {
    const seq = ++seqRef.current;
    setLoading(true);
    setPage(1);
    setSelectedIds(new Set()); // selection is tied to the current filter view
    anchorRef.current = null;
    api.photos(filters, 1)
      .then((r) => { if (seq === seqRef.current) setResult(r); })
      .catch(() => {}) // keep the previous view; loading reset below re-enables retry-by-scroll
      .finally(() => { if (seq === seqRef.current) setLoading(false); });
  }, [filters]);

  // after an admin edit: reload reference lists (counts change) and re-fetch the
  // pages currently loaded, so the gallery keeps its scroll extent instead of
  // snapping back to page 1 — only the edited photos change.
  const refresh = useCallback(async () => {
    const seq = seqRef.current;
    try {
      const [ev, aev, pl, apl, pe, ape] = await Promise.all([
        api.events(), api.events(false), api.places(true), api.places(false),
        api.people(), api.people(false)]);
      if (seq !== seqRef.current) return;
      setEvents(ev); setAllEvents(aev); setPlaces(pl); setAllPlaces(apl);
      setPeople(pe); setAllPeople(ape);
      if (isAdmin) api.undoPeek().then(setUndoInfo).catch(() => {});
      const pages = await Promise.all(
        Array.from({ length: page }, (_, i) => api.photos(filters, i + 1))
      );
      if (seq !== seqRef.current) return;
      setResult({ ...pages[0], photos: pages.flatMap((r) => r.photos) });
      setSelectedIds(new Set());
    } catch { /* an admin edit already landed server-side; keep the current view */ }
  }, [filters, page, isAdmin]);

  const onUndo = useCallback(async () => {
    await api.undo();
    await refresh();
  }, [refresh]);

  const selectAll = useCallback(async () => {
    const ids = await api.photoIds(filters);
    setSelectedIds(new Set(ids));
  }, [filters]);

  // Light-table selection: plain checkbox / ⌘/Ctrl-click toggles one; Shift-click
  // selects the contiguous range from the last-clicked tile (the anchor).
  const onSelect = useCallback((i, e) => {
    const photos = result.photos;
    if (e?.shiftKey && anchorRef.current != null) {
      const [a, b] = anchorRef.current <= i ? [anchorRef.current, i] : [i, anchorRef.current];
      setSelectedIds((s) => {
        const n = new Set(s);
        for (let k = a; k <= b; k++) if (photos[k]) n.add(photos[k].id);
        return n;
      });
    } else {
      const p = photos[i];
      if (p) setSelectedIds((s) => {
        const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n;
      });
      anchorRef.current = i;
    }
  }, [result.photos]);

  const loadMore = useCallback(() => {
    if (loading || result.photos.length >= result.total) return;
    const seq = seqRef.current;
    const next = page + 1;
    setLoading(true);
    api.photos(filters, next)
      .then((r) => {
        if (seq !== seqRef.current) return; // filters changed mid-flight; drop it
        // page>1 responses omit facet counts — keep page 1's.
        setResult((prev) => ({ ...r, photos: [...prev.photos, ...r.photos],
          people_counts: prev.people_counts, event_counts: prev.event_counts,
          place_counts: prev.place_counts }));
        setPage(next);
      })
      .catch(() => {})
      .finally(() => { if (seq === seqRef.current) setLoading(false); });
  }, [filters, page, loading, result.photos.length, result.total]);

  const toggle = (key, id) =>
    setSel((s) => ({
      ...s,
      [key]: s[key].includes(id) ? s[key].filter((x) => x !== id) : [...s[key], id],
    }));

  const reset = () => { setSel(EMPTY); datesTouched.current = false; setYears([bounds.min, bounds.max]); };
  const setBbox = (bbox) => setSel((s) => ({ ...s, bbox }));

  // Switching views: leaving the mixed gallery drops any roll filter (scans/rolls
  // have no magazine context), so the view starts clean.
  const changeView = useCallback((v) => {
    setView(v);
    setRollDetail(null);  // any tab switch returns Slide Photos to its magazine grid
    if (v !== "gallery") setSel((s) => (s.magazineId ? { ...s, magazineId: null } : s));
  }, []);

  return (
    <div className="app">
      <Header
        view={view}
        total={headerCount}
        hasFilters={hasFilters}
        onView={changeView}
        onReset={reset}
        mapOpen={mapOpen}
        onToggleMap={() => setMapOpen((o) => !o)}
        admin={admin}
        canEdit={canEdit}
        isAdmin={isAdmin}
        onToggleAdmin={() => { setAdmin((a) => !a); setSelectedIds(new Set()); }}
        onManageEvents={() => setShowEvents(true)}
        onManagePeople={() => setShowPeople(true)}
        onManagePlaces={() => setShowPlaces(true)}
        onNameLocations={() => setShowUnplaced(true)}
        onReviewFaces={() => setShowFaces(true)}
        onRotationSweep={() => setShowRotation(true)}
        onCulled={() => setShowCulled(true)}
        onInbox={() => setShowInbox(true)}
        inboxCount={inboxCount}
        onManageUsers={() => setShowUsers(true)}
        onShowUsage={() => setShowUsage(true)}
        undoInfo={undoInfo}
        onUndo={onUndo}
        dark={dark}
        onToggleTheme={toggleTheme}
        userEmail={me?.email ?? null}
        personName={personName}
        isDev={me?.is_dev ?? false}
        devUsers={devUsers}
      />

      {isGalleryView && <DateSlider years={years} onChange={changeYears} min={bounds.min} max={bounds.max} />}

      {mapOpen && isGalleryView && (
        <Suspense fallback={<div className="mapband" />}>
          <MapBand
            places={filteredPlaces}
            selectedPlaces={sel.places}
            bbox={sel.bbox}
            pinned={mapPinned}
            onTogglePin={() => setMapPinned((p) => !p)}
            onClose={() => setMapOpen(false)}
            onSelectPlace={(id) => toggle("places", id)}
            onBbox={setBbox}
          />
        </Suspense>
      )}

      <div className={`body ${isGalleryView ? "" : "no-rail"}`}>
        {/* The filter rail applies to the mixed gallery + Scanned Photos, not Rolls */}
        {isGalleryView && (
          <FilterRail
            people={people}
            events={events}
            places={allPlaces}
            peopleCounts={result.people_counts}
            eventCounts={result.event_counts}
            placeCounts={result.place_counts}
            sel={sel}
            onToggle={toggle}
            onReset={reset}
            hasFilters={hasFilters}
          />
        )}
        <main className="gallery-pane">
          {isGalleryView ? (
            <>
              {activeRoll && (
                <div className="roll-banner">
                  <span>📼 <b>Roll {activeRoll.id}</b> — {activeRoll.title}</span>
                  <button onClick={() => setSel((s) => ({ ...s, magazineId: null }))}>✕ Clear roll</button>
                </div>
              )}
              {admin && (
                <AdminBar
                  selectedIds={[...selectedIds]}
                  total={result.total}
                  filterEventId={sel.events.length === 1 ? sel.events[0] : null}
                  isAdmin={isAdmin}
                  events={allEvents}
                  people={allPeople}
                  places={allPlaces}
                  onSelectAll={selectAll}
                  onClear={() => { setSelectedIds(new Set()); anchorRef.current = null; }}
                  onApplied={refresh}
                />
              )}
              <Gallery
                photos={result.photos}
                total={result.total}
                loading={loading}
                onOpen={(i) => { setGalleryScrollTo(null); setLightboxIdx(i); const p = result.photos[i]; if (p) api.logUsage("view", p.source_file); }}
                onLoadMore={loadMore}
                selectable={admin}
                selectedIds={selectedIds}
                onSelect={onSelect}
                scrollToIdx={galleryScrollTo}
              />
            </>
          ) : (
            <RollsView
              magazines={magazines}
              roll={rollDetail}
              onSelectRoll={setRollDetail}
              onViewInGallery={(id) => { setSel({ ...EMPTY, magazineId: id }); setView("gallery"); }}
              admin={admin}
              isAdmin={isAdmin}
              events={allEvents}
              people={allPeople}
              places={allPlaces}
              onChanged={refresh}
            />
          )}
        </main>
      </div>

      {lightboxIdx !== null && (
        <Lightbox
          photos={result.photos}
          index={lightboxIdx}
          onClose={() => { setGalleryScrollTo(lightboxIdx); setLightboxIdx(null); }}
          onNav={(i) => setLightboxIdx(i)}
          onLoadMore={loadMore}
          admin={admin}
          isAdmin={isAdmin}
          events={allEvents}
          people={allPeople}
          places={allPlaces}
          magazines={magazines}
          onChanged={refresh}
        />
      )}

      {showEvents && (
        <EventsAdmin
          events={allEvents}
          onClose={() => setShowEvents(false)}
          onChanged={refresh}
        />
      )}

      {showPeople && (
        <PeopleAdmin
          onClose={() => setShowPeople(false)}
          onChanged={refresh}
        />
      )}

      {showPlaces && (
        <PlacesAdmin
          places={allPlaces}
          onClose={() => setShowPlaces(false)}
          onChanged={refresh}
        />
      )}

      {showUnplaced && (
        <UnplacedAdmin
          onClose={() => setShowUnplaced(false)}
          onChanged={refresh}
        />
      )}

      {showFaces && (
        <FaceQueueAdmin
          people={allPeople}
          onClose={() => setShowFaces(false)}
          onChanged={refresh}
        />
      )}

      {showRotation && (
        <RotationSweep
          onClose={() => setShowRotation(false)}
          onChanged={refresh}
        />
      )}

      {showInbox && (
        <InboxAdmin
          onClose={() => { setShowInbox(false); refreshInbox(); }}
          onChanged={() => { refreshInbox(); return refresh(); }}
        />
      )}

      {showCulled && (
        <CulledAdmin
          onClose={() => setShowCulled(false)}
          onChanged={refresh}
        />
      )}

      {showUsers && (
        <UsersAdmin onClose={() => setShowUsers(false)} />
      )}

      {showUsage && (
        <UsageAdmin onClose={() => setShowUsage(false)} />
      )}
    </div>
  );
}
