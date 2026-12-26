// The photo list behind the grid: one page at a time, reset whenever the filters
// change (SPEC §16.5).
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

const PAGE_SIZE = 120;
const NOTHING = { photos: [], total: 0, counts: null };

// Pages shift if photos are published while someone scrolls, so the next page can
// repeat photos already on screen.
export function appendPage(photos, next) {
  const seen = new Set(photos.map((p) => p.id));
  return photos.concat(next.filter((p) => !seen.has(p.id)));
}

// `filters` must keep its identity between renders; a new object refetches.
// `counts` is { people, events, places } for the whole result, each [{ key, count }], or
// null while unknown. `stale` is true while the photos on hand still belong to the previous filters.
export function usePhotos(filters) {
  const [result, setResult] = useState({ ...NOTHING, filters: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const seqRef = useRef(0);      // bumped per page-1 fetch; older responses are dropped
  const pageRef = useRef(0);     // last page loaded; 0 = none
  const totalRef = useRef(0);
  const busyRef = useRef(false);

  const fetchPage = useCallback(async (page) => {
    if (page === 1) {
      seqRef.current += 1;
      pageRef.current = 0;
    }
    const seq = seqRef.current;
    busyRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const r = await api.photos(filters, page, PAGE_SIZE);
      if (seq !== seqRef.current) return;
      pageRef.current = page;
      totalRef.current = r.total;
      setResult((prev) => ({
        filters,
        photos: page === 1 ? r.photos : appendPage(prev.photos, r.photos),
        total: r.total,
        // Only page 1 carries the counts.
        counts: page === 1
          ? { people: r.people_counts, events: r.event_counts, places: r.place_counts }
          : prev.counts,
      }));
    } catch (e) {
      if (seq !== seqRef.current) return;
      setError(e);
      // Don't leave the previous filters' photos under the new filters' label.
      if (page === 1) setResult({ ...NOTHING, filters });
    }
    busyRef.current = false;
    setLoading(false);
  }, [filters]);

  useEffect(() => {
    fetchPage(1);
    return () => { seqRef.current += 1; };
  }, [fetchPage]);

  // Also the retry after an error: it asks for whichever page is still missing.
  const loadMore = useCallback(() => {
    const done = pageRef.current > 0 && pageRef.current * PAGE_SIZE >= totalRef.current;
    if (!busyRef.current && !done) fetchPage(pageRef.current + 1);
  }, [fetchPage]);

  const reload = useCallback(() => fetchPage(1), [fetchPage]);

  const { photos, total, counts } = result;
  return { photos, total, counts, loading, error, stale: result.filters !== filters, loadMore, reload };
}
