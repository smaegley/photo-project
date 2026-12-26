// The phone interface. Imports only from ../api, ../shared/ and this folder, so
// the desktop components and maplibre stay out of its bundle
// (scripts/check-bundles.mjs enforces it).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import Grid, { revealTile } from "./Grid";
import TopBar from "./TopBar";
import { useBackClose } from "./useBackClose";
import { usePhotos } from "./usePhotos";
import Viewer from "./Viewer";
import "./phone.css";

const SORT_KEY = "phoneSort"; // localStorage: "asc" | "desc"
const NO_FILTERS = {
  people: [], events: [], places: [], dateStart: null, dateEnd: null, publishedAfter: null,
};

const countActive = (f) =>
  f.people.length + f.events.length + f.places.length + (f.dateStart || f.dateEnd ? 1 : 0);

export default function PhoneApp() {
  const [filters, setFilters] = useState(() => ({
    ...NO_FILTERS,
    sort: localStorage.getItem(SORT_KEY) === "asc" ? "asc" : "desc",
  }));
  const [openIndex, setOpenIndex] = useState(null); // the photo open in the viewer
  const { photos, total, loading, error, stale, loadMore } = usePhotos(filters);
  const topRef = useRef(null);

  useTheme();
  useFullScreenViewport();

  const toggleSort = () => {
    const sort = filters.sort === "desc" ? "asc" : "desc";
    localStorage.setItem(SORT_KEY, sort);
    setFilters({ ...filters, sort });
  };
  const clearFilters = () => setFilters({ ...NO_FILTERS, sort: filters.sort });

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
  const filterOnly = ({ kind, id }) => {
    setFilters({ ...NO_FILTERS, sort: filters.sort, [kind]: [id] });
    setOpenIndex(null);
  };

  const totalKnown = photos.length > 0 || (!loading && !error);
  return (
    <>
      <header className="phone-top" ref={topRef}>
        <TopBar total={totalKnown ? total : null} sort={filters.sort}
                onToggleSort={toggleSort} activeFilters={countActive(filters)} />
      </header>
      <main>
        <Grid photos={photos} total={total} loading={loading} error={error} stale={stale}
              onOpen={onOpen} onLoadMore={loadMore} onClearFilters={clearFilters} />
      </main>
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
