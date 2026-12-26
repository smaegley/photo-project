// What is new since the last visit, and when a tab left in the background has been
// away long enough to count as a new visit (SPEC §16.7).
import { useEffect, useRef, useState } from "react";
import { api } from "../api";

export const VISIT_GAP_MS = 4 * 60 * 60 * 1000; // the server's VISIT_GAP
const NOTHING_NEW = { newSince: null, newCount: 0 };

export const isVisitDue = (lastCall, now) => now - lastCall > VISIT_GAP_MS;

// Decides what opening the page and coming back to it do. Everything it touches is
// passed in, so it runs without a browser.
export function visitTracker({ now, isOnline, callVisit, onVisit, onFreshVisit, reloadPage }) {
  let lastCall = null; // ms

  return {
    // A failure here just means nothing is new. It must never reload: that would loop.
    open() {
      if (lastCall !== null) return; // StrictMode runs effects twice
      lastCall = now();
      return callVisit().then(onVisit, () => {});
    },

    // The tab is visible again.
    comeBack() {
      // Offline, a fresh start would only empty the grid. The next return tries again.
      if (!isVisitDue(lastCall, now()) || !isOnline()) return;
      const previousCall = lastCall;
      lastCall = now();
      onFreshVisit(); // at once: the answer may be slow, and by then a photo may be open
      return callVisit().then(onVisit, () => {
        // Online, the likely cause is an expired login, which only a page load renews.
        if (isOnline()) reloadPage();
        else lastCall = previousCall;
      });
    },
  };
}

// Records the visit on mount, and again when the tab returns after the gap, then also
// calling `onFreshVisit`.
export function useVisit(onFreshVisit) {
  const [visit, setVisit] = useState(NOTHING_NEW);
  const onFreshRef = useRef(onFreshVisit);
  useEffect(() => { onFreshRef.current = onFreshVisit; });

  const [tracker] = useState(() => visitTracker({
    now: Date.now,
    isOnline: () => navigator.onLine,
    callVisit: api.visit,
    onVisit: (r) => setVisit({ newSince: r.new_since, newCount: r.new_count }),
    onFreshVisit: () => onFreshRef.current(),
    reloadPage: () => window.location.reload(),
  }));

  useEffect(() => {
    tracker.open();
    const onVisibility = () => {
      if (document.visibilityState === "visible") tracker.comeBack();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [tracker]);

  return visit;
}
