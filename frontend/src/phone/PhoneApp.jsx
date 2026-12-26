// The phone interface. Imports only from ../api, ../shared/ and this folder. What
// scripts/check-bundles.mjs enforces, on every build, is narrower: no desktop component,
// desktop stylesheet or maplibre in the chunks this file loads up front (not in anything
// it might lazy-load), and nothing from this folder in the desktop app's.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import Chips from "./Chips";
import FilterSheet from "./FilterSheet";
import Grid, { revealTile } from "./Grid";
import NewLine from "./NewLine";
import TopBar from "./TopBar";
import { useBackClose } from "./useBackClose";
import { usePhotos } from "./usePhotos";
import { useVisit } from "./useVisit";
import Viewer from "./Viewer";
import { toDates } from "./years";
import "./phone.css";

const SORT_KEY = "phoneSort"; // localStorage: "asc" | "desc"
const NO_FILTERS = {
  people: [], events: [], places: [], dateStart: null, dateEnd: null, publishedAfter: null,
};

const nameKey = (kind, id) => `${kind}:${id}`;
const countActive = (f) =>
  f.people.length + f.events.length + f.places.length + (f.dateStart || f.dateEnd ? 1 : 0);

export default function PhoneApp() {
  const [filters, setFilters] = useState(() => ({
    ...NO_FILTERS,
    sort: localStorage.getItem(SORT_KEY) === "asc" ? "asc" : "desc",
  }));
  const [openIndex, setOpenIndex] = useState(null); // the photo open in the viewer
  const [filtering, setFiltering] = useState(false); // the filter sheet is open
  const [names, setNames] = useState({}); // of everything filtered by so far, by nameKey
  const { photos, total, counts, loading, error, stale, loadMore } = usePhotos(filters);
  const topRef = useRef(null);

  useTheme();
  useFullScreenViewport();

  const toggleSort = () => {
    const sort = filters.sort === "desc" ? "asc" : "desc";
    localStorage.setItem(SORT_KEY, sort);
    setFilters({ ...filters, sort });
  };
  const clearFilters = () => setFilters({ ...NO_FILTERS, sort: filters.sort });
  // The chips' "Clear" leaves "new only" alone: it has its own line, not a chip.
  const clearChips = () =>
    setFilters({ ...NO_FILTERS, sort: filters.sort, publishedAfter: filters.publishedAfter });

  const rememberName = (kind, id, name) => setNames((prev) => ({ ...prev, [nameKey(kind, id)]: name }));
  // `name` is needed only when adding.
  const toggleFilter = (kind, id, name) => {
    if (name) rememberName(kind, id, name);
    setFilters((prev) => ({
      ...prev,
      [kind]: prev[kind].includes(id) ? prev[kind].filter((x) => x !== id) : [...prev[kind], id],
    }));
  };
  const setYears = (years) => setFilters((prev) => ({ ...prev, ...toDates(years) }));
  const closeFilter = useCallback(() => setFiltering(false), []);

  // Back after hours away: as if just opened, keeping the sort. The new filters object
  // refetches even if nothing was filtered, and its result starts at the top (below).
  const { newSince, newCount } = useVisit(() => {
    setOpenIndex(null);
    setFiltering(false);
    setFilters((prev) => ({ ...NO_FILTERS, sort: prev.sort }));
  });
  const toggleNewOnly = () =>
    setFilters((prev) => ({ ...prev, publishedAfter: prev.publishedAfter ? null : newSince }));

  // A new result starts at its top, once it has replaced the old one.
  useLayoutEffect(() => {
    if (!stale) window.scrollTo(0, 0);
  }, [stale]);

  // When the viewer closes on a photo that is off-screen, bring its tile into view.
  const lastOpenRef = useRef(null);
  useLayoutEffect(() => {
    const index = lastOpenRef.current;
    lastOpenRef.current = openIndex;
    if (openIndex !== null || index === null) return;
    revealTile(index, topRef.current.getBoundingClientRect().bottom);
  }, [openIndex]);

  // onOpen reads the list from a ref to keep its identity: tiles are memoized on it.
  const listRef = useRef(null);
  useLayoutEffect(() => { listRef.current = { photos, stale }; });
  const onOpen = useCallback((index) => {
    // While `stale` the tiles are the old list's; an index would soon mean another photo.
    if (listRef.current.stale) return;
    setOpenIndex(index);
    api.logUsage("view", listRef.current.photos[index].source_file); // once, as desktop does
  }, []);
  const closeViewer = useCallback(() => setOpenIndex(null), []);
  useBackClose(openIndex !== null, closeViewer);

  // A name tapped in the info sheet becomes the only filter.
  const filterOnly = ({ kind, id, label }) => {
    rememberName(kind, id, label);
    setFilters({ ...NO_FILTERS, sort: filters.sort, [kind]: [id] });
    setOpenIndex(null);
  };

  const activeFilters = countActive(filters);
  const totalKnown = photos.length > 0 || (!loading && !error);
  return (
    <>
      <header className="phone-top" ref={topRef}>
        <TopBar total={totalKnown ? total : null} sort={filters.sort}
                onToggleSort={toggleSort} activeFilters={activeFilters} onFilter={() => setFiltering(true)} />
        {/* While stale, `total` still belongs to the previous filters. */}
        <NewLine count={newCount} total={totalKnown && !stale ? total : newCount}
                 showing={!!filters.publishedAfter} onToggle={toggleNewOnly} />
        {activeFilters > 0 && (
          <Chips filters={filters} nameOf={(kind, id) => names[nameKey(kind, id)]}
                 onToggle={toggleFilter} onYears={setYears} onClear={clearChips} />
        )}
      </header>
      <main>
        <Grid photos={photos} total={total} loading={loading} error={error} stale={stale}
              onOpen={onOpen} onLoadMore={loadMore} onClearFilters={clearFilters} />
      </main>
      <FilterSheet open={filtering} onClose={closeFilter} filters={filters}
                   counts={counts} total={counts && total} busy={stale}
                   onToggle={toggleFilter} onYears={setYears} />
      {openIndex !== null && photos[openIndex] && (
        <Viewer photos={photos} total={total} index={openIndex} onIndex={setOpenIndex}
                onClose={closeViewer} onLoadMore={loadMore} onFilter={filterOnly} />
      )}
    </>
  );
}

// Lets the page reach under the notch and home bar; the env(safe-area-inset-*) paddings
// in phone.css depend on it. Not in index.html, which the desktop app shares.
function useFullScreenViewport() {
  useLayoutEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta.content.includes("viewport-fit")) meta.content += ", viewport-fit=cover";
  }, []);
}

// Applies the user's saved theme to <html data-theme>, following the phone's own
// setting for "system" (and until the saved one is known).
function useTheme() {
  const [theme, setTheme] = useState("system");

  useEffect(() => {
    api.me().then((me) => setTheme(me.theme || "system")).catch(() => {});
  }, []);

  useLayoutEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "system" ? mq.matches : theme === "dark";
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
}
